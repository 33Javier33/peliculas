package cl.carlospnauto.app

import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.pow

/**
 * Ecualizador hecho por Android (no por la página). Antes la música pasaba por el sistema de
 * audio de la web (Web Audio) dentro del WebView: en Android ese camino se queda sin datos cada
 * tanto y se oía un chisporroteo, como una radio que pierde la señal. Ahora la web suena directo
 * y el procesador de audio del teléfono aplica las bandas, el nivelador y un limitador.
 *
 * Android 9+: DynamicsProcessing (10 bandas suaves interpoladas de las 5 de la app, nivelador
 * y limitador). Android 8: Equalizer del sistema (solo bandas).
 * Se activa solo mientras la app reproduce, para no tocar el sonido de otras apps.
 */
object NativeEq {
    // Las 5 bandas de la app (Hz), en el mismo orden que la web
    private val APP_FREQS = doubleArrayOf(60.0, 230.0, 910.0, 3600.0, 14000.0)
    private const val BANDS = 10
    private const val PRIORITY = 1000
    // Lo máximo que sube una banda del ecualizador liviano (dB)
    private const val MAX_BOOST = 3.0

    private var dp: DynamicsProcessing? = null
    private var eq: Equalizer? = null

    /**
     * Cuánto se sube el volumen para compensar el ecualizador (dB). En el reproductor del teléfono
     * las bandas solo bajan (nunca satura) y esto lo devuelve con el realce de volumen del
     * reproductor, que ya trae su propio limitador. Antes un segundo procesador pesado
     * (DynamicsProcessing: limitador y compresor) quedaba siempre puesto: al volver a la app o al
     * desbloquear, con el teléfono ocupado un instante, ese procesador se atrasaba y la música se
     * cortaba. Ahora solo se usa si se pide el nivelador
     */
    @Volatile var makeupDb = 0f
        private set
    private fun setMakeup(db: Float) {
        if (kotlin.math.abs(db - makeupDb) < 0.05f) return
        makeupDb = db
        NativePlayer.refreshGain()
    }

    /**
     * Sobre qué sonido trabaja: 0 = el sonido general del teléfono (página o reproductor antiguo),
     * o la sesión de audio del reproductor del teléfono nuevo. En la sesión propia solo toca la
     * música de la app: queda puesto también en pausa (no se suelta ni se vuelve a enchufar al dar
     * play, que en muchos teléfonos se oía como una pausa cortita apenas empezaba a sonar)
     */
    @Volatile private var session = 0

    /** El reproductor del teléfono nuevo existe (id de su sesión) o se fue (0) */
    @Synchronized
    fun useSession(id: Int, c: Context?) {
        if (id == session) return
        val was = lastKey
        release()
        session = id
        setMakeup(0f)
        loadWanted(c)
        main.removeCallbacks(idleOff)
        // En la sesión propia se deja puesto ya (antes de que suene nada)
        val w = wanted
        if (id != 0 && w != null) applyInternal(w)
        else if (id == 0 && was.startsWith("true|") && w != null) applyInternal(w)
    }
    // Si falla (p. ej. al cambiar a audífonos Bluetooth) se vuelve a intentar al rato: antes quedaba
    // apagado hasta reiniciar la app
    private var failedAt = 0L
    private var lastKey = ""
    private var lastResult = ""

    // Lo que el usuario eligió (aunque ahora esté apagado por estar en pausa). Al dar play desde la
    // notificación, los audífonos o el widget con la app en segundo plano, la página está dormida y
    // tardaba en volver a prender el ecualizador: la música partía sin él y al entrar a la app
    // cambiaba el sonido. Ahora el teléfono lo prende él mismo justo antes de que suene.
    private const val PREFS = "cpn-eq"
    private var wanted: String? = null
    private var wantedLoaded = false
    private val main = Handler(Looper.getMainLooper())
    private val idleOff = Runnable { idleRelease() }

    private fun loadWanted(c: Context?) {
        if (wantedLoaded || c == null) return
        wantedLoaded = true
        wanted = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("wanted", null)
    }

    private fun saveWanted(c: Context?, json: String?) {
        if (wanted == json) return
        wanted = json
        c?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.apply { if (json == null) remove("wanted") else putString("wanted", json) }?.apply()
    }

    /** Va a empezar a sonar música de la app: el ecualizador elegido se prende ANTES del sonido */
    @Synchronized
    fun playStarting(c: Context?) {
        main.removeCallbacks(idleOff)
        loadWanted(c)
        val w = wanted ?: return
        // Ya está prendido con eso (el mismo ajuste no se vuelve a aplicar: sonaría un chasquido)
        if (lastKey.startsWith("true|") && lastResult == "ok") return
        applyInternal(w)
    }

    /** La música del teléfono quedó en pausa: a los 30 s se suelta (no toca el sonido de otras apps) */
    fun playPaused() {
        main.removeCallbacks(idleOff)
        main.postDelayed(idleOff, 30_000)
    }

    @Synchronized
    private fun idleRelease() {
        // (en la sesión propia no molesta a nadie: queda puesto)
        if (session != 0) return
        if (lastKey.startsWith("true|")) release()
    }

    /** Ganancia (dB) en una frecuencia, interpolando las 5 bandas en escala logarítmica */
    private fun gainAt(hz: Double, gains: DoubleArray): Double {
        if (hz <= APP_FREQS.first()) return gains.first()
        if (hz >= APP_FREQS.last()) return gains.last()
        for (i in 0 until APP_FREQS.size - 1) {
            val a = APP_FREQS[i]
            val b = APP_FREQS[i + 1]
            if (hz <= b) {
                val t = (ln(hz) - ln(a)) / (ln(b) - ln(a))
                return gains[i] + (gains[i + 1] - gains[i]) * t
            }
        }
        return 0.0
    }

    /** Frecuencias de corte (límite superior) de las 10 bandas: de 20 Hz a 20 kHz */
    private val CUTOFFS = DoubleArray(BANDS) { 20.0 * 1000.0.pow((it + 1).toDouble() / BANDS) }

    /**
     * Desde la página: {"on":bool, "gains":[5 dB], "leveler":bool, "want":bool} → "ok" |
     * "unsupported" | "busy" (otra app de ecualizador tiene el control). "want": lo elegido por el
     * usuario; "on": si se aplica ahora (en pausa larga va false aunque want sea true).
     */
    @Synchronized
    fun apply(json: String, c: Context? = null): String {
        val o = runCatching { JSONObject(json) }.getOrNull() ?: return "unsupported"
        loadWanted(c)
        if (o.has("want")) {
            if (o.optBoolean("want")) saveWanted(c, JSONObject().put("on", true).put("gains", o.optJSONArray("gains")).put("leveler", o.optBoolean("leveler")).toString())
            else saveWanted(c, null)
        }
        if (o.optBoolean("on")) main.removeCallbacks(idleOff)
        return applyInternal(json)
    }

    private fun applyInternal(json: String): String {
        val o = runCatching { JSONObject(json) }.getOrNull() ?: return "unsupported"
        // En la sesión propia, en pausa sigue puesto lo elegido (apagarlo y prenderlo cortaba)
        val on = o.optBoolean("on") || (session != 0 && o.optBoolean("want", false))
        val arr = o.optJSONArray("gains")
        val gains = DoubleArray(APP_FREQS.size) { (arr?.optDouble(it, 0.0) ?: 0.0).coerceIn(-12.0, 12.0) }
        val leveler = o.optBoolean("leveler")
        if (failedAt > 0 && System.currentTimeMillis() - failedAt < 15_000) return "unsupported"
        // Lo mismo que ya está puesto: no se toca nada (cada reconfiguración se oía como un chasquido)
        val key = "$on|${gains.joinToString(",")}|$leveler"
        if (key == lastKey && lastResult == "ok") return "ok"
        // Apagado: se sueltan del todo los procesadores del teléfono. Aunque estén «desactivados»,
        // en algunos teléfonos seguir enganchados al sonido general lo ensucia (chicharreo)
        if (!on) {
            release()
            setMakeup(0f)
            lastKey = key
            lastResult = "ok"
            return "ok"
        }
        val wasOn = lastKey.startsWith("true|")
        return try {
            val r = applySoft(on, gains, leveler)
            val now = android.os.SystemClock.elapsedRealtime()
            if (wasOn && now - tunedAt > 10_000) {
                tunedAt = now
                NativePlayer.ev("ecualizador ajustado")
            }
            lastKey = key
            lastResult = r
            failedAt = 0L
            // Otra app tiene el control: se suelta para volver a pedirlo la próxima vez
            if (r == "busy") {
                release()
                setMakeup(0f)
            }
            r
        } catch (e: Throwable) {
            failedAt = System.currentTimeMillis()
            release()
            setMakeup(0f)
            "unsupported"
        }
    }

    /**
     * Ecualizador liviano (sin chisporroteo ni saturación): el Equalizer clásico del teléfono
     * (filtros simples, casi sin uso del procesador) con las bandas solo bajando: la más alta queda
     * en 0 dB y las demás bajan lo mismo. La forma del sonido es igual, pero la señal nunca pasa
     * del máximo, así que no satura. El nivelador (si está activado) lo hace un compresor aparte
     * del teléfono, sin ecualizador por frecuencias (lo pesado que cortaba el sonido).
     * Si el teléfono no tiene el Equalizer clásico, se usa el procesador anterior.
     */
    private fun applySoft(on: Boolean, gains: DoubleArray, leveler: Boolean): String {
        val r = try {
            applyEq(on, gains)
        } catch (e: Throwable) {
            runCatching { eq?.release() }
            eq = null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return applyDp(on, gains, leveler, withEq = true) else throw e
        }
        // Android 9+: limitador final (y el nivelador si está activado), sin ecualizador por
        // frecuencias (eso era lo pesado): las bandas que suben nunca pasan del máximo.
        // Reproductor del teléfono: el procesador pesado solo con el nivelador (el limitador lo hace
        // el realce de volumen del reproductor; ver makeupDb)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val needDp = on && (session == 0 || leveler)
            if (needDp) runCatching { applyDp(true, gains, leveler, withEq = false) }.onFailure { runCatching { dp?.release() }; dp = null }
            else dp?.setEnabled(false)
        }
        return r
    }

    private fun applyDp(on: Boolean, gains: DoubleArray, leveler: Boolean, withEq: Boolean = true): String {
        if (!on) {
            dp?.setEnabled(false)
            return "ok"
        }
        val d = dp ?: DynamicsProcessing(
            PRIORITY, session,
            DynamicsProcessing.Config.Builder(
                DynamicsProcessing.VARIANT_FAVOR_TIME_RESOLUTION, 2,
                withEq, if (withEq) BANDS else 0, // ecualizador (solo si no hay Equalizer clásico)
                true, 1, // nivelador (compresor de una banda)
                false, 0,
                true, // limitador
            ).build()
        ).also { dp = it; NativePlayer.ev("nivelador puesto") }

        // Margen: se baja la entrada lo que sube la banda más alta (nunca pasa del máximo)
        val bandGains = FloatArray(BANDS) { i ->
            val lo = if (i == 0) 20.0 else CUTOFFS[i - 1]
            gainAt(kotlin.math.sqrt(lo * CUTOFFS[i]), gains).toFloat()
        }
        if (withEq) {
            val peak = max(0f, bandGains.maxOrNull() ?: 0f)
            d.setInputGainAllChannelsTo(-peak)
            val preEq = DynamicsProcessing.Eq(true, true, BANDS)
            for (i in 0 until BANDS) preEq.setBand(i, DynamicsProcessing.EqBand(true, CUTOFFS[i].toFloat(), bandGains[i]))
            d.setPreEqAllChannelsTo(preEq)
        } else d.setInputGainAllChannelsTo(0f)

        // Nivelador suave: baja lo fuerte y sube el conjunto (+2,3 dB, como en la web)
        val mbc = DynamicsProcessing.Mbc(true, true, 1)
        mbc.setBand(
            0,
            DynamicsProcessing.MbcBand(
                true, 20000f,
                10f, 250f, // ataque y relajación (ms)
                if (leveler) 4f else 1f, // proporción
                -28f, 12f, // umbral (dB) y rodilla
                -90f, 1f, // sin compuerta de ruido
                0f, if (leveler) 2.3f else 0f,
            )
        )
        d.setMbcAllChannelsTo(mbc)

        // Limitador final con ataque suave (uno muy rápido distorsiona)
        d.setLimiterAllChannelsTo(DynamicsProcessing.Limiter(true, true, 0, 5f, 120f, 10f, -1f, 0f))
        d.setEnabled(true)
        return if (d.hasControl()) "ok" else "busy"
    }

    private fun applyEq(on: Boolean, gains: DoubleArray): String {
        if (!on) {
            eq?.setEnabled(false)
            return "ok"
        }
        val e = eq ?: Equalizer(PRIORITY, session).also { eq = it; NativePlayer.ev("ecualizador puesto") }
        val range = e.bandLevelRange
        val n = e.numberOfBands.toInt()
        val levels = DoubleArray(n) { b -> gainAt(e.getCenterFreq(b.toShort()) / 1000.0, gains) }
        // Mismo volumen que sin ecualizador: la curva se centra (lo que sube y lo que baja se
        // compensan) y lo más alto queda en +3 dB como máximo. Antes solo bajaba (la banda más alta
        // en 0 y el resto hasta -7 dB): todo sonaba más bajo y el cambio casi no se notaba. Lo que
        // pase del máximo lo controla el limitador (applySoft), así no satura.
        val mean = levels.average()
        val top = levels.maxOrNull() ?: 0.0
        // Reproductor del teléfono: la banda más alta en 0 dB (nunca satura, sin limitador aparte) y
        // el volumen perdido se devuelve con el realce del reproductor (hasta +4 dB)
        val light = session != 0
        val shift = if (light) -top else if (top - mean > MAX_BOOST) MAX_BOOST - top else -mean
        if (light) setMakeup(((top - mean) * 0.9).coerceIn(0.0, 4.0).toFloat())
        for (b in 0 until n) {
            val mb = ((levels[b] + shift) * 100).toInt().coerceIn(range[0].toInt(), range[1].toInt())
            e.setBandLevel(b.toShort(), mb.toShort())
        }
        e.setEnabled(true)
        return if (e.hasControl()) "ok" else "busy"
    }

    /**
     * Ecualizador de la sesión propia hecho de nuevo (mismo ajuste). Tras grabar un audio en otra
     * app o una llamada, en algunos teléfonos el efecto queda trabado y deja la música muda
     */
    @Synchronized
    fun rebind(c: Context?) {
        if (session == 0) return
        // (sin ecualizador puesto no hay nada que rehacer)
        if (dp == null && eq == null) return
        release()
        loadWanted(c)
        wanted?.let { applyInternal(it) }
    }

    /**
     * Se cerró la pantalla de la app (Android la cierra en segundo plano para ahorrar memoria, o se
     * quitó de recientes) con la música siguiendo en el reproductor del teléfono: el ecualizador va
     * pegado a esa música y se queda. Antes se soltaba aquí y se volvía a poner al recargarse la
     * página: cada uno se oía como un corte (rehace la salida de sonido) en plena canción
     */
    @Synchronized
    fun activityGone() {
        if (session == 0) release()
    }

    /** Para el registro de cortes: qué procesadores del teléfono están puestos ahora */
    fun describe(): String {
        val e = runCatching { eq?.enabled == true }.getOrDefault(false)
        val d = runCatching { dp?.enabled == true }.getOrDefault(false)
        val base = when {
            e && d -> "sí + nivelador"
            e -> "sí"
            d -> "nivelador"
            else -> "no"
        }
        return if (makeupDb > 0.05f) "$base (+%.1f dB)".format(java.util.Locale.US, makeupDb) else base
    }

    // (ajustes del ecualizador con música sonando: al registro, uno cada 10 s como mucho)
    private var tunedAt = 0L

    @Synchronized
    fun release() {
        if (dp != null || eq != null) NativePlayer.ev("ecualizador soltado")
        runCatching { dp?.release() }
        runCatching { eq?.release() }
        dp = null
        eq = null
        lastKey = ""
        lastResult = ""
    }
}
