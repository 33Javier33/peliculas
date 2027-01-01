package cl.carlospnauto.app

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.media.audiofx.LoudnessEnhancer
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.ExoPlayer
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.pow

/**
 * Reproductor del teléfono para TODA la música (como NewPipe), no solo cuando la página duerme.
 *
 * La página ya no suena: su elemento de audio pasa a ser un control remoto de este reproductor
 * (ver lib/native-player.ts). Así no hay traspasos página ↔ teléfono al bloquear o al volver a la
 * app (de ahí venían cortes y cambios de ecualizador), la siguiente canción queda cargada y empieza
 * sin silencio, y cada canción suena a un volumen parejo.
 *
 * Si la página se duerme, este reproductor sigue solo con la lista que ella le dejó; al despertar,
 * la página se pone al día con lo que suena aquí.
 */
object NativePlayer {
    private const val TAG = "NativePlayer"
    private val main = Handler(Looper.getMainLooper())
    private var app: Context? = null
    private var exo: ExoPlayer? = null
    private var enhancer: LoudnessEnhancer? = null

    /** La página lo está usando (opción activada y APK nueva) */
    @Volatile var inUse = false
        private set

    // ===== Lo que pidió la página =====
    private var pageVolume = 1f
    private var volLoaded = false
    private var normalize = true
    private var repeatOne = false
    /** Lo que sigue (lo manda la página): {id, src, title, artist, album, artwork, duration, liked} */
    private var upcoming = ArrayList<JSONObject>()
    private val history = ArrayList<JSONObject>()
    /** Datos de la que suena (título, carátula…) */
    private var cur: JSONObject? = null
    private var gainDb = 0f

    // ===== Estado para la página (se lee desde otro hilo) =====
    @Volatile private var sSrc = ""
    @Volatile private var sId = ""
    @Volatile private var sPos = 0L
    @Volatile private var sAt = 0L
    @Volatile private var sDur = -1L
    @Volatile private var sBuf = 0L
    @Volatile private var sPlayWhen = false
    @Volatile private var sPlaying = false
    @Volatile private var sState = Player.STATE_IDLE
    @Volatile private var sSpeed = 1f
    @Volatile private var sSeeking = false
    @Volatile private var itemGen = 0
    @Volatile private var itemReason = ""
    @Volatile private var pauseGen = 0
    @Volatile private var pauseReason = ""
    @Volatile private var playGen = 0
    @Volatile private var errGen = 0
    @Volatile private var err = ""
    @Volatile private var endGen = 0
    /** Motivo de la próxima pausa / cambio de canción pedido por un comando */
    private var cmdPause: String? = null
    private var cmdItem: String? = null

    // ===== Uso desde la página =====

    private const val PREFS = "cpn-native-player"

    /**
     * ¿La página usa este reproductor? (se recuerda aunque la app esté cerrada: así el play del
     * widget, la notificación o los audífonos arranca ESTE, nunca el reproductor antiguo; tener
     * los dos a la vez dejaba «siguiente» y «anterior» sin efecto en lo que sonaba)
     */
    fun enabled(c: Context): Boolean =
        runCatching { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("on", false) }.getOrDefault(false)

    private fun setEnabled(c: Context, on: Boolean) {
        runCatching { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", on).apply() }
    }

    fun attach(c: Context) {
        // (para el registro: la página se armó de nuevo; si el teléfono ya tenía música, la adopta.
        // Esto corre en el hilo de la página: al reproductor no se le pregunta nada desde aquí, solo
        // se mira lo último que informó. Preguntarle fallaba y dejaba la música sin sonar)
        if (sSrc.isNotEmpty()) ev("la página se armó de nuevo")
        app = c.applicationContext
        inUse = true
        setEnabled(c, true)
        main.post { ensure() }
    }

    fun detach() {
        inUse = false
        app?.let { setEnabled(it, false) }
        main.post {
            release()
            cur = null
            upcoming.clear()
            history.clear()
            sSrc = ""; sId = ""; sState = Player.STATE_IDLE; sPlayWhen = false; sPlaying = false
        }
    }

    fun hasItem(): Boolean = inUse && sSrc.isNotEmpty()
    fun currentId(): String = sId

    // ===== Registro de lo que le pasó al reproductor (los últimos sucesos) =====
    // Si al volver a la app hay un corte, la página lo informa con este registro: así se ve la causa
    // exacta en el panel (errores de la app) en vez de adivinarla
    private val evs = ArrayDeque<Pair<Long, String>>()
    fun ev(what: String) {
        synchronized(evs) {
            evs.addLast(SystemClock.elapsedRealtime() to what)
            while (evs.size > 18) evs.removeFirst()
        }
    }
    /** Los últimos sucesos, con cuántos segundos antes de ahora pasó cada uno */
    fun events(): String {
        val now = SystemClock.elapsedRealtime()
        return synchronized(evs) { evs.joinToString("; ") { (t, w) -> "-%.1f %s".format(java.util.Locale.US, (now - t) / 1000.0, w) } }
    }

    private fun ensure(): ExoPlayer {
        exo?.let { return it }
        val c = app ?: throw IllegalStateException("sin contexto")
        val p = ExoPlayer.Builder(c)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            // Audífonos desconectados: pausa (como Spotify)
            .setHandleAudioBecomingNoisy(true)
            // No se duerme la CPU ni el Wi-Fi mientras suena con la pantalla apagada
            .setWakeMode(C.WAKE_MODE_NETWORK)
            // Arranca apenas hay 0,5 s (el audio viene del propio teléfono) y guarda hasta 2 min
            .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(20_000, 120_000, 500, 1_500).build())
            // El audio viene del propio teléfono, que puede tardar en conseguir el resto de la canción
            // en YouTube (señal débil): se le espera 30 s. Con la espera normal (8 s) el reproductor
            // daba error a mitad de canción y quedaba mudo con la barra detenida
            // Una conexión que se corta antes de entregar todo es un error que se retoma desde el mismo
            // byte (hasta 6 veces), no el final de la canción
            .setMediaSourceFactory(
                DefaultMediaSourceFactory(
                    DefaultDataSource.Factory(c, WholeOrError.Factory(
                        DefaultHttpDataSource.Factory()
                            .setConnectTimeoutMs(15_000)
                            .setReadTimeoutMs(30_000)
                            .setAllowCrossProtocolRedirects(true)
                    ))
                ).setLoadErrorHandlingPolicy(object : DefaultLoadErrorHandlingPolicy(6) {
                    override fun getRetryDelayMsFor(loadErrorInfo: androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy.LoadErrorInfo): Long {
                        val cause = loadErrorInfo.exception
                        // 410 de AudioServer: el archivo cambió o fue bloqueado; no reintentar bytes del archivo viejo
                        if (cause is androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException && cause.responseCode == 410) {
                            return C.TIME_UNSET
                        }
                        return super.getRetryDelayMsFor(loadErrorInfo)
                    }
                })
            )
            .build()
        p.addListener(listener)
        // (para el registro de cortes: el parlante se quedó sin audio, o la salida de sonido falló)
        runCatching { p.addAnalyticsListener(sinkWatch) }
        exo = p
        if (!volLoaded) {
            volLoaded = true
            runCatching { pageVolume = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getFloat("vol", pageVolume) }
            p.volume = pageVolume
        }
        runCatching {
            enhancer = LoudnessEnhancer(p.audioSessionId).apply { setEnabled(false) }
        }.onFailure { Log.w(TAG, "Sin LoudnessEnhancer: ${it.message}") }
        // El ecualizador va pegado a la música de este reproductor (no al sonido general): queda
        // puesto en pausa y no se vuelve a enchufar al dar play (eso se oía como una pausa cortita)
        runCatching { NativeEq.useSession(p.audioSessionId, c) }
        runCatching { watchDevices(c) }
        main.removeCallbacks(ticker)
        main.post(ticker)
        return p
    }

    private fun release() {
        main.removeCallbacks(ticker)
        runCatching { enhancer?.release() }
        enhancer = null
        if (exo != null) runCatching { NativeEq.useSession(0, app) }
        exo?.let { p ->
            p.removeListener(listener)
            runCatching { p.release() }
        }
        exo = null
    }

    /** Reintentos ya hechos a la canción actual (itemGen) tras un error a mitad */
    private var retriedGen = -1
    private var retries = 0

    private fun item(src: String, id: String): MediaItem = MediaItem.Builder().setUri(fixPort(src)).setMediaId(id).build()
    private fun uriAt(p: ExoPlayer, i: Int): String = runCatching { p.getMediaItemAt(i).localConfiguration?.uri?.toString() }.getOrNull().orEmpty()

    /** La página cambió de canción (o la misma con otra dirección) */
    fun setSrc(src: String, id: String, meta: String?) = main.post {
        if (!inUse) return@post
        val p = ensure()
        val m = meta?.let { runCatching { JSONObject(it) }.getOrNull() }
        if (src.isEmpty()) {
            p.stop()
            p.clearMediaItems()
            cur = null
            snap()
            return@post
        }
        val idx = p.currentMediaItemIndex
        // (misma dirección aunque cambie lo que va tras «?»: recargarla era un corte al despertar la página)
        if (p.mediaItemCount > 0 && canon(uriAt(p, idx)) == canon(fixPort(src))) {
            // Ya es la que suena (p. ej. pasó sola a ella sin silencio): solo se actualizan sus datos
            if (m != null) cur = m
            if (p.playbackState != Player.STATE_IDLE && p.playerError == null) return@post
            // La misma canción con un error de red de por medio: se vuelve a cargar DESDE SU SEGUNDO
            // (antes partía de 0: la canción volvía al principio al abrir la app)
            val at = p.currentPosition
            ev("la página recarga la misma canción (tenía error)")
            p.setMediaItem(item(src, id.ifEmpty { p.currentMediaItem?.mediaId.orEmpty() }), at)
            p.prepare()
            ensureNext()
            snap()
            return@post
        }
        if (idx + 1 < p.mediaItemCount && canon(uriAt(p, idx + 1)) == canon(fixPort(src))) {
            // Ya estaba cargada a continuación: empieza al instante
            if (m != null) pendingMeta = m
            cmdItem = "page"
            p.seekToNextMediaItem()
            return@post
        }
        ev("la página carga otra canción")
        cur = m ?: JSONObject().put("id", id)
        p.setMediaItem(item(src, id), 0L)
        p.prepare()
        itemGen++
        itemReason = "page"
        onNewItem()
    }

    private var pendingMeta: JSONObject? = null

    private val ytIdRe = Regex("^[A-Za-z0-9_-]{11}$")

    /** Dirección en el teléfono de una canción guardada (la suya, o la de su video de YouTube) */
    private fun srcOf(t: JSONObject): String? {
        t.optString("src").takeIf { it.startsWith("http://127.0.0.1:") }?.let { return fixPort(it) }
        val yt = t.optString("yt").takeIf { ytIdRe.matches(it) } ?: t.optString("id").removePrefix("yta-").takeIf { ytIdRe.matches(it) } ?: return null
        if (AudioServer.port <= 0) return null
        return "http://127.0.0.1:${AudioServer.port}/yt/$yt"
    }

    /**
     * El servidor de audio del teléfono cambia de puerto cada vez que Android reinicia la app: una
     * dirección guardada antes (play desde el auto, el widget o la notificación tras horas en
     * pausa) apuntaba a un puerto muerto y no sonaba nada. Se pasa al puerto de ahora.
     */
    private val portRe = Regex("^http://127\\.0\\.0\\.1:\\d+/")
    fun fixPort(src: String): String {
        val port = AudioServer.port
        if (port <= 0 || !portRe.containsMatchIn(src)) return src
        return src.replaceFirst(portRe, "http://127.0.0.1:$port/")
    }
    private fun noQuery(u: String) = u.substringBefore('?')
    /** La misma canción aunque una dirección sea /p/… (pendiente, ya buscada) y la otra /yt/ID */
    private fun canon(u: String): String = noQuery(AudioServer.resolvedSrc(u) ?: u)

    /**
     * Play (o siguiente, con [skip]) desde el widget, la notificación o los audífonos con la página
     * dormida o la app cerrada y nada cargado aquí: lo que sonaba, desde su segundo, con la lista
     * que seguía. Al abrir la app, la página adopta esto tal cual (sin traspaso ni corte)
     */
    fun startSaved(c: Context, skip: Boolean = false): Boolean {
        if (!enabled(c)) return false
        val s = NativeResume.savedState(c) ?: return false
        val up = s.optJSONArray("upcoming") ?: JSONArray()
        val list = ArrayList<JSONObject>()
        for (i in 0 until up.length()) up.optJSONObject(i)?.let { o -> srcOf(o)?.let { list.add(JSONObject(o.toString()).put("src", it)) } }
        val track: JSONObject
        var fromMs = 0L
        if (skip) {
            track = list.firstOrNull() ?: return false
            list.removeAt(0)
        } else {
            track = JSONObject(s.toString()).apply { remove("upcoming") }
            val src = srcOf(track) ?: return false
            track.put("src", src)
            var pos = s.optDouble("position", 0.0)
            if (s.optBoolean("playing")) {
                val gone = (System.currentTimeMillis() - s.optLong("at")) / 1000.0
                if (gone in 0.0..600.0) pos += gone
            }
            val dur = s.optDouble("duration", 0.0)
            if (dur > 0 && pos >= dur - 2) pos = 0.0
            fromMs = (pos * 1000).toLong()
            // Radio en vivo: desde el vivo (no tiene segundos)
            if (src.contains("/r/")) fromMs = 0L
        }
        app = c.applicationContext
        inUse = true
        main.post {
            val p = ensure()
            if (skip) {
                history.add(JSONObject(s.toString()).apply { remove("upcoming") })
                if (history.size > 50) history.removeAt(0)
            }
            upcoming = list
            cur = track
            p.setMediaItem(item(track.optString("src"), track.optString("id")), fromMs)
            p.prepare()
            playGen++
            phonePlayAt = SystemClock.elapsedRealtime()
            NativeEq.playStarting(app)
            p.playWhenReady = true
            itemGen++
            itemReason = "phone"
            onNewItem()
        }
        return true
    }

    /** Cuándo se dio play desde el teléfono (widget, notificación, auto, audífonos) */
    @Volatile private var phonePlayAt = 0L

    fun play(reason: String = "page") = main.post {
        if (!inUse) return@post
        if (reason != "page") phonePlayAt = SystemClock.elapsedRealtime()
        val p = exo ?: return@post
        if (p.mediaItemCount == 0) return@post
        if (p.playbackState == Player.STATE_ENDED) p.seekTo(0L)
        if (!p.playWhenReady) ev("play ($reason" + (if (reason == "page") touchNote() else "") + ")")
        if (!p.playWhenReady && byPerson(reason) && userPauseAt > 0L && SystemClock.elapsedRealtime() - userPauseAt < 8000) {
            userPauseAt = 0L
            askGen++
            ev("pausa y play seguidos (${soundInfo()})")
            pokePage(true)
        }
        // Quedó con error (p. ej. la dirección de un puerto viejo): se vuelve a cargar desde su segundo
        if (p.playerError != null && p.mediaItemCount > 0) {
            val at = p.currentPosition
            val mi = p.currentMediaItem
            val u = uriAt(p, p.currentMediaItemIndex)
            if (mi != null && u.isNotEmpty()) {
                p.setMediaItem(item(u, mi.mediaId), at)
                ensureNext()
            }
        }
        if (p.playbackState == Player.STATE_IDLE) p.prepare()
        if (!p.playWhenReady) {
            // Hace poco otra app usó el sonido o el micrófono: al dar play la salida se rehace
            // (antes a veces había que cerrar la app para que volviera el sonido)
            if (SystemClock.elapsedRealtime() < suspectUntil) refreshOutput("play tras otra app")
            playGen++
            NativeEq.playStarting(app)
            p.playWhenReady = true
        }
        if (reason != "page") report()
        snap()
    }

    /**
     * La app recién se abrió (6 s) y la persona no ha tocado la pantalla: lo que pida la página
     * (pausar, saltar a otro segundo) viene de órdenes viejas que tenía pendientes mientras estaba
     * dormida. El teléfono, que es el que suena, no se corta ni se mueve.
     */
    private fun justOpened(p: ExoPlayer): Boolean {
        val now = SystemClock.elapsedRealtime()
        if (now - MainActivity.shownAt > 6000) return false
        if (now - MainActivity.touchAt < 1500) return false
        return p.playWhenReady && p.playbackState == Player.STATE_READY
    }

    /** ¿La persona tocó la pantalla justo antes? (para el registro de cortes) */
    private fun touchNote(): String {
        val ago = SystemClock.elapsedRealtime() - MainActivity.touchAt
        return if (ago < 2000) ", con toque" else ", sin toque"
    }

    // Pausa y play seguidos por la persona tras sonar un rato: a veces es porque no se oía nada
    // (se prueba pausar y seguir). Se anota con el estado del sonido para poder ver la causa
    @Volatile private var askGen = 0
    private var userPauseAt = 0L
    private var playingSince = 0L
    private fun byPerson(reason: String) = reason != "page" && reason != "sola" || SystemClock.elapsedRealtime() - MainActivity.touchAt < 2000

    fun pause(reason: String = "page") = main.post {
        val p = exo ?: return@post
        if (p.playWhenReady && byPerson(reason)) {
            val now = SystemClock.elapsedRealtime()
            userPauseAt = if (playingSince > 0L && now - playingSince > 15_000) now else 0L
        }
        if (reason == "page" && justOpened(p)) {
            Log.i(TAG, "Pausa de la página al abrir la app (vieja): se ignora")
            playGen++
            snap()
            return@post
        }
        // La página dormida, al despertar justo después de un play del teléfono, mandaba una pausa
        // vieja (de antes del play) y en seguida el play: se oía un corte cortito. Se ignora y la
        // página se entera de que suena
        if (reason == "page" && p.playWhenReady && SystemClock.elapsedRealtime() - phonePlayAt < 2000) {
            playGen++
            snap()
            return@post
        }
        if (p.playWhenReady) {
            ev("pausa ($reason" + (if (reason == "page") touchNote() else "") + ")")
            cmdPause = reason
            p.playWhenReady = false
        }
        if (reason != "page") report()
        snap()
    }

    fun seek(ms: Long) = main.post {
        val p = exo ?: return@post
        // Casi el mismo segundo en que va: no se mueve (cada salto vacía lo cargado y se oía un corte)
        if (p.playbackState == Player.STATE_READY && kotlin.math.abs(ms - p.currentPosition) < 300) {
            report()
            return@post
        }
        // Al abrir la app, sin que nadie toque: el segundo lo lleva el teléfono (la página lo tenía viejo
        // o quería empezar desde 0). Sí: repetir la canción que terminó
        if (justOpened(p) && kotlin.math.abs(ms - p.currentPosition) >= 1000) {
            val d = p.duration
            val repeat = ms < 1000 && d != C.TIME_UNSET && p.currentPosition > d - 3000
            if (!repeat) {
                Log.i(TAG, "Salto de la página al abrir la app (${ms} ms, iba en ${p.currentPosition}): se ignora")
                report()
                return@post
            }
        }
        ev("salto de la página a ${ms / 1000}s (iba en ${p.currentPosition / 1000}s)")
        sSeeking = true
        p.seekTo(ms.coerceAtLeast(0L))
        sPos = ms
        sAt = SystemClock.elapsedRealtime()
        report()
    }

    fun setVolume(v: Float) = main.post {
        val nv = v.coerceIn(0f, 1f)
        // Se recuerda: tras reiniciarse la app, el play del widget o del auto suena al mismo volumen
        // (antes partía al 100 % y bajaba al despertar la página)
        if (nv > 0f && nv != pageVolume) runCatching { app?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.putFloat("vol", nv)?.apply() }
        // (la página dejó la música en silencio mientras sonaba: también es un corte)
        val playingNow = exo?.playWhenReady == true
        if (nv <= 0f && pageVolume > 0f && playingNow) {
            mutedAt = SystemClock.elapsedRealtime()
            ev("la página puso el volumen en 0")
        } else if (nv > 0f && pageVolume <= 0f && mutedAt > 0L) {
            val ms = SystemClock.elapsedRealtime() - mutedAt
            mutedAt = 0L
            ev("la página devolvió el volumen (${ms} ms en silencio)")
            if (ms >= 500 && playingNow) cut()
        }
        pageVolume = nv
        applyVolume()
    }

    fun setSpeed(r: Float) = main.post {
        val p = exo ?: return@post
        val s = r.coerceIn(0.5f, 2f)
        if (s != sSpeed) p.setPlaybackSpeed(s)
        sSpeed = s
    }

    /** Lista que sigue (la página la manda cada vez que cambia) */
    fun setUpcoming(json: String) = main.post {
        val o = runCatching { JSONObject(json) }.getOrNull() ?: return@post
        val arr = o.optJSONArray("items") ?: JSONArray()
        upcoming = ArrayList((0 until arr.length()).mapNotNull { arr.optJSONObject(it) }.filter { it.optString("src").isNotEmpty() })
        repeatOne = o.optBoolean("repeatOne", false)
        val norm = o.optBoolean("normalize", true)
        if (norm != normalize) {
            normalize = norm
            applyGain(ramp = true)
        }
        ensureNext()
    }

    // ===== Botones del teléfono con la página dormida =====

    /** Siguiente desde aquí mismo. false: no hay */
    fun next(): Boolean {
        val p = exo ?: return false
        if (!inUse) return false
        val idx = p.currentMediaItemIndex
        if (idx + 1 < p.mediaItemCount) {
            main.post {
                cmdItem = "next"
                p.seekToNextMediaItem()
                p.playWhenReady = true
            }
            return true
        }
        val n = upcoming.firstOrNull() ?: return false
        main.post {
            cur?.let { history.add(it) }
            upcoming.removeAt(0)
            cur = n
            p.setMediaItem(item(n.optString("src"), n.optString("id")), 0L)
            p.prepare()
            p.playWhenReady = true
            itemGen++
            itemReason = "next"
            onNewItem()
        }
        return true
    }

    /** ¿Puede ir atrás él solo? (reiniciar la canción o volver a una que tocó él) */
    fun canPrev(): Boolean = inUse && exo != null && (sPos > 3000 || history.isNotEmpty())

    fun prev() = main.post {
        val p = exo ?: return@post
        if (p.currentPosition > 3000 || history.isEmpty()) {
            p.seekTo(0L)
            snap()
            return@post
        }
        val back = history.removeAt(history.size - 1)
        cur?.let { upcoming.add(0, it) }
        cur = back
        p.setMediaItem(item(back.optString("src"), back.optString("id")), 0L)
        p.prepare()
        p.playWhenReady = true
        itemGen++
        itemReason = "prev"
        onNewItem()
    }

    // ===== Internos =====

    /** La siguiente de la lista queda cargada detrás de la actual (empieza sin silencio) */
    private fun ensureNext() {
        val p = exo ?: return
        if (p.mediaItemCount == 0) return
        val idx = p.currentMediaItemIndex
        val want = if (repeatOne) null else upcoming.firstOrNull()
        val after = p.mediaItemCount - idx - 1
        if (want == null) {
            if (after > 0) p.removeMediaItems(idx + 1, p.mediaItemCount)
            return
        }
        val src = want.optString("src")
        if (after >= 1 && (uriAt(p, idx + 1) == src || canon(uriAt(p, idx + 1)) == canon(src))) {
            if (after > 1) p.removeMediaItems(idx + 2, p.mediaItemCount)
        } else {
            if (after > 0) p.removeMediaItems(idx + 1, p.mediaItemCount)
            p.addMediaItem(item(src, want.optString("id")))
        }
        // Se mide su volumen antes de que empiece
        val c = app ?: return
        if (normalize) Loudness.request(c, keyOf(want.optString("id")), src) { }
    }

    private fun keyOf(id: String) = id.removePrefix("yta-")

    private fun onNewItem() {
        val p = exo
        sSrc = p?.let { uriAt(it, it.currentMediaItemIndex) }.orEmpty()
        sId = p?.currentMediaItem?.mediaId.orEmpty()
        err = ""
        applyGain(ramp = false)
        ensureNext()
        snap()
        report()
    }

    private val listener = object : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val p = exo ?: return
            // Los cambios hechos con setMediaItem ya se cuentan en setSrc / next / prev
            if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) return
            if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && reason != Player.MEDIA_ITEM_TRANSITION_REASON_SEEK) return
            val src = mediaItem?.localConfiguration?.uri?.toString().orEmpty()
            // Pasó a la siguiente: la anterior queda en el historial y se carga la que viene
            cur?.let { history.add(it); if (history.size > 50) history.removeAt(0) }
            val fromList = upcoming.firstOrNull()?.takeIf { it.optString("src") == src || canon(it.optString("src")) == canon(src) }
            if (fromList != null) upcoming.removeAt(0)
            cur = pendingMeta ?: fromList ?: JSONObject().put("id", mediaItem?.mediaId.orEmpty())
            pendingMeta = null
            val idx = p.currentMediaItemIndex
            if (idx > 0) p.removeMediaItems(0, idx)
            itemGen++
            itemReason = cmdItem ?: if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) "auto" else "next"
            cmdItem = null
            onNewItem()
            pokePage(true)
        }

        override fun onPlaybackStateChanged(state: Int) {
            val name = when (state) {
                Player.STATE_BUFFERING -> "cargando"
                Player.STATE_READY -> "listo"
                Player.STATE_ENDED -> "fin"
                else -> "sin nada"
            }
            ev("estado $name" + (if (exo?.playWhenReady == true) "" else " (pausa)") +
                (if (state == Player.STATE_ENDED && upcoming.isEmpty()) " sin siguiente en la lista" else ""))
            if (state == Player.STATE_READY) sSeeking = false
            if (state == Player.STATE_ENDED) endGen++
            snap()
            if (state == Player.STATE_ENDED) pokePage(true)
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            // (el teléfono recuperando el sonido por su cuenta: no es una pausa)
            if (quiet) return
            if (!playWhenReady) {
                pauseGen++
                val byCmd = cmdPause != null
                pauseReason = cmdPause ?: when (reason) {
                    Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS -> "focus"
                    Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY -> "noisy"
                    Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM -> "end"
                    else -> "other"
                }
                cmdPause = null
                // Las pausas que hace Android solo (antes no quedaban en el registro de cortes)
                if (!byCmd) ev(when (pauseReason) {
                    "focus" -> "pausa: otra app tomó el sonido" + otherSoundNote()
                    "noisy" -> "pausa: se desconectaron los audífonos o el parlante"
                    "end" -> "pausa: terminó la canción"
                    else -> if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) "pausa: botón de audífonos, reloj o auto"
                    else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE) "pausa: desde otro aparato" else "pausa de Android ($reason)"
                })
                resume.paused(pauseReason, byCmd, headsetOut(), SystemClock.elapsedRealtime())
                NativeEq.playPaused()
                report()
                snap()
                pokePage(true)
            }
            if (playWhenReady) resume.played()
            snap()
        }

        override fun onPlaybackSuppressionReasonChanged(reason: Int) {
            ev(if (reason == Player.PLAYBACK_SUPPRESSION_REASON_NONE) "vuelve el foco de audio" else "otra app tomó el audio ($reason)")
            val now = SystemClock.elapsedRealtime()
            if (reason == Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS) {
                if (suppressedAt == 0L) suppressedAt = now
                suspectUntil = now + SUSPECT_MS
            } else if (reason == Player.PLAYBACK_SUPPRESSION_REASON_NONE && suppressedAt > 0L) {
                // Otra app tuvo el sonido (grabar o escuchar un audio, una notificación larga):
                // al volver, la salida se rehace antes de que suene (en algunos teléfonos quedaba
                // muda con la barra avanzando)
                val gone = now - suppressedAt
                val long = gone > 1000
                suppressedAt = 0L
                if (long) exo?.let { if (it.playWhenReady) refreshOutput("vuelve el sonido", effects = gone > 3000) }
            }
            snap()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) MainActivity.lastSoundAt = System.currentTimeMillis()
            if (isPlaying && playingSince == 0L) playingSince = SystemClock.elapsedRealtime()
            if (!isPlaying) playingSince = 0L
            // (al arrancar o seguir tras una pausa la salida de sonido tarda ~1 s: no es un corte)
            if (isPlaying) silGraceUntil = SystemClock.elapsedRealtime() + 2000
            snap()
        }

        override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
            silGraceUntil = SystemClock.elapsedRealtime() + 2000
            snap()
        }

        override fun onPlayerError(error: PlaybackException) {
            Log.w(TAG, "Error: ${error.errorCodeName} ${error.message}")
            ev("error ${error.errorCodeName}")
            // Se cortó la conexión con el audio de una canción: el teléfono la recarga solo desde el
            // mismo segundo, sin esperar a la página (lee el archivo desde el principio: sirve también
            // si YouTube cambió de versión el audio a mitad). Antes quedaba muda con la barra detenida
            // y había que tocar play dos veces
            val p = exo
            if (retriedGen != itemGen) {
                retriedGen = itemGen
                retries = 0
            }
            // (hasta 2 veces por canción; después decide la página: reintentos, otra fuente)
            if (p != null && retries < 2 && p.mediaItemCount > 0) {
                val u = uriAt(p, p.currentMediaItemIndex)
                if (u.contains("/yt/")) {
                    retries++
                    val at = p.currentPosition
                    val mid = p.currentMediaItem?.mediaId.orEmpty()
                    main.postDelayed({
                        val q = exo ?: return@postDelayed
                        if (q.playerError == null || uriAt(q, q.currentMediaItemIndex) != u) return@postDelayed
                        ev("recarga tras error")
                        q.setMediaItem(item(u, mid), at)
                        q.prepare()
                        // (la siguiente vuelve a quedar lista a continuación: paso sin silencio)
                        ensureNext()
                        snap()
                    }, if (retries == 1) 400L else 1500L)
                    snap()
                    return
                }
            }
            err = error.errorCodeName
            errGen++
            errAt = SystemClock.elapsedRealtime()
            errItem = itemGen
            snap()
            pokePage(true)
        }
    }

    private fun snap() {
        val p = exo ?: return
        sState = p.playbackState
        sPlayWhen = p.playWhenReady
        sPlaying = p.isPlaying
        sPos = p.currentPosition
        sAt = SystemClock.elapsedRealtime()
        val d = p.duration
        sDur = if (d == C.TIME_UNSET) -1L else d
        sBuf = p.bufferedPosition
        if (sSrc.isEmpty() && p.mediaItemCount > 0) {
            sSrc = uriAt(p, p.currentMediaItemIndex)
            sId = p.currentMediaItem?.mediaId.orEmpty()
        }
    }

    // ===== Con la app en segundo plano =====
    // Android frena los relojes de la página cuando la app no se ve (tras unos minutos, una vez por
    // minuto): lo que la página vigila (pasar de canción, una canción que falló o se trabó, la lista
    // que sigue) quedaba atrasado y la música se congelaba hasta volver a la app. Ahora el teléfono
    // despierta a la página en cada cambio y cada segundo, y si aun así no reacciona, se arregla solo.

    private var pokeAt = 0L
    private var errAt = 0L
    private var errItem = -1
    private var stallSince = 0L
    private var stallPos = -1L
    private var stallBuf = -1L
    private var stallItem = -1
    private var stallTries = 0
    private var hiddenSince = 0L

    /** La página revisa YA lo que pasó en el teléfono (sin esperar a su reloj frenado) */
    private fun pokePage(now: Boolean) {
        if (!inUse || MainActivity.isShown()) return
        val t = SystemClock.elapsedRealtime()
        if (!now && t - pokeAt < 1000) return
        pokeAt = t
        runCatching { MainActivity.evalOnPage("window.__cpnNpTick&&window.__cpnNpTick();0") { } }
    }

    private fun online(): Boolean = runCatching {
        val cm = app?.getSystemService(android.net.ConnectivityManager::class.java) ?: return true
        cm.getNetworkCapabilities(cm.activeNetwork)?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }.getOrDefault(true)

    private fun guardBackground(p: ExoPlayer) {
        val now = SystemClock.elapsedRealtime()
        if (!inUse || MainActivity.isShown()) {
            hiddenSince = 0L
            stallSince = 0L
            return
        }
        if (hiddenSince == 0L) hiddenSince = now
        // (sonando bien no hace falta: la página queda tranquila como siempre)
        val needs = p.playbackState == Player.STATE_ENDED || p.playerError != null || (p.playWhenReady && !p.isPlaying)
        if (needs) pokePage(false)
        if (isRadio() || p.mediaItemCount == 0) return

        // Falló y la página (dormida) no hizo nada en 6 s: pasa a la siguiente él mismo
        if (p.playerError != null && errItem == itemGen && now - errAt > 6000 && upcoming.isNotEmpty() && online()) {
            Log.w(TAG, "Falló y la página no reaccionó: siguiente desde el teléfono")
            errItem = -1
            next()
            // (tras un error queda detenido: se vuelve a preparar con la siguiente)
            main.post { exo?.let { if (it.playbackState == Player.STATE_IDLE) it.prepare() } }
            return
        }

        // Trabada cargando: quiere sonar, no avanza y no llega nada (ni un byte más) con la página
        // dormida. La notificación sigue corriendo (cuenta sola), pero no suena. Se hace lo mismo que
        // arreglaba tocar la barra: pedirla de nuevo desde el mismo segundo (a los 8 s, y otra vez
        // cada 10 s, hasta 3 veces); si así tampoco, pasa a la siguiente
        val pos = p.currentPosition
        val buf = p.bufferedPosition
        if (p.playWhenReady && p.playbackState == Player.STATE_BUFFERING && p.playerError == null) {
            if (stallSince == 0L || pos != stallPos || buf > stallBuf + 200) {
                stallSince = now
                stallPos = pos
                stallBuf = buf
                if (stallItem != itemGen) {
                    stallItem = itemGen
                    stallTries = 0
                }
            } else if (now - stallSince > (if (stallTries == 0) 8000L else 10000L) && online()) {
                if (stallTries < 3) {
                    stallTries++
                    Log.w(TAG, "Trabada cargando en segundo plano: se pide de nuevo desde $pos ms (intento $stallTries)")
                    ev("trabada: se pide de nuevo")
                    stallSince = now
                    p.seekTo(pos)
                    snap()
                } else if (upcoming.isNotEmpty() || p.mediaItemCount > p.currentMediaItemIndex + 1) {
                    Log.w(TAG, "Sigue trabada: siguiente desde el teléfono")
                    stallSince = 0L
                    next()
                }
            }
        } else {
            stallSince = 0L
            if (p.isPlaying) stallTries = 0
        }

        // Volumen en cero que dejó la página al irse (un traspaso que no terminó): con la app fuera
        // de la vista más de 20 s y sonando, vuelve el volumen de siempre
        if (pageVolume <= 0f && p.playWhenReady && now - hiddenSince > 20000 && !NativeResume.active) {
            val v = runCatching { app?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.getFloat("vol", 1f) }.getOrNull() ?: 1f
            Log.w(TAG, "Volumen en 0 con la app fuera de la vista: vuelve a $v")
            ev("volumen en 0 con la app escondida: vuelve a %.2f".format(java.util.Locale.US, if (v > 0f) v else 1f))
            pageVolume = if (v > 0f) v else 1f
            applyVolume()
        }
    }

    // ===== Faltas de audio en la salida de sonido (para el registro) =====
    private var underrunAt = 0L
    private val sinkWatch = object : androidx.media3.exoplayer.analytics.AnalyticsListener {
        override fun onAudioUnderrun(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, bufferSize: Int, bufferSizeMs: Long, elapsedSinceLastFeedMs: Long) {
            // El parlante se quedó sin audio que tocar (un corte que se oye): el reproductor no le
            // pasó datos a tiempo. Una vez cada 5 s como mucho en el registro
            val now = SystemClock.elapsedRealtime()
            if (now - underrunAt < 5000) return
            underrunAt = now
            ev("faltó audio al parlante (${elapsedSinceLastFeedMs} ms sin datos" + (if (MainActivity.isShown()) "" else ", app escondida") + ")")
            cut()
        }

        override fun onAudioTrackInitialized(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, audioTrackConfig: androidx.media3.exoplayer.audio.AudioSink.AudioTrackConfig) {
            // (una salida de sonido nueva en plena música puede oírse como un corte cortito)
            ev("salida de sonido nueva (${audioTrackConfig.sampleRate} Hz" + (if (audioTrackConfig.offload) ", offload" else "") + ")")
        }

        override fun onAudioSinkError(eventTime: androidx.media3.exoplayer.analytics.AnalyticsListener.EventTime, audioSinkError: Exception) {
            ev("falla de la salida de sonido: ${audioSinkError.javaClass.simpleName} ${audioSinkError.message.orEmpty().take(60)}")
        }
    }

    /** Cómo está el sonido ahora (para el registro): volumen, realce, ecualizador y por dónde sale */
    fun soundInfo(): String {
        val p = exo ?: return ""
        val a = app?.getSystemService(AudioManager::class.java)
        val tel = runCatching { "${a!!.getStreamVolume(AudioManager.STREAM_MUSIC)}/${a.getStreamMaxVolume(AudioManager.STREAM_MUSIC)}" }.getOrDefault("?")
        val e = enhancer
        val boost = runCatching { if (e != null && e.enabled) "+%.1f dB".format(java.util.Locale.US, e.targetGain / 100f) else "no" }.getOrDefault("?")
        return "vol %.2f, página %.2f, teléfono %s, realce %s, ecualizador %s, sale por %s".format(
            java.util.Locale.US, p.volume, pageVolume, tel, boost, NativeEq.describe(), runCatching { outputName(a!!) }.getOrDefault("?"),
        )
    }

    private fun outputName(a: AudioManager): String {
        val types = if (android.os.Build.VERSION.SDK_INT >= 33) {
            val at = android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC).build()
            a.getAudioDevicesForAttributes(at).map { it.type }
        } else a.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { it.type }
        return when {
            types.any { it == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || (android.os.Build.VERSION.SDK_INT >= 31 && it == android.media.AudioDeviceInfo.TYPE_BLE_HEADSET) } -> "Bluetooth"
            types.any { it == android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET || it == android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES || it == android.media.AudioDeviceInfo.TYPE_USB_HEADSET } -> "audífonos con cable"
            types.any { it == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER } -> "parlante"
            types.any { it == android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE } -> "auricular de llamada"
            types.isEmpty() -> "ninguna salida"
            else -> "otra (${types.first()})"
        }
    }

    // ===== Silencio sin pausa (para el registro) =====
    // Un corte que no pasa por «cargando»: suena, pero la posición no avanza (la salida de sonido se
    // detuvo un momento) o el volumen quedó en 0. Se cuenta en cutGen y la página lo informa
    @Volatile private var cutGen = 0
    /** Un corte para el registro (con la app escondida, la página lo informa ya) */
    private fun cut() {
        cutGen++
        pokePage(true)
    }
    private var silPrevAt = 0L
    private var silPrevPos = -1L
    private var silPrevItem = -1
    private var silMs = 0L
    @Volatile private var silGraceUntil = 0L
    private var silFixed = false
    private val silFixes = ArrayDeque<Long>()
    private var mutedAt = 0L
    private fun watchSilence(p: ExoPlayer) {
        val now = SystemClock.elapsedRealtime()
        val pos = p.currentPosition
        val wall = now - silPrevAt
        val playing = p.isPlaying && !isRadio()
        // (los primeros 1,5 s de cada canción, y los 2 s tras un play o un salto, no cuentan: ahí la
        // salida de sonido recién arranca)
        if (playing && silPrevPos >= 1500 && silPrevItem == itemGen && wall in 1..3000 && now >= silGraceUntil) {
            val got = pos - silPrevPos
            if (got < 0 || got > wall * 3) silMs = 0L // (un salto)
            else if (got < wall / 4) {
                silMs += wall
                // Quiere sonar pero no avanza hace 2,5 s (la salida de sonido quedó trabada): se rehace
                // ya, en vez de esperar a que vuelva sola (a veces no volvía y había que entrar a la app)
                if (silMs >= 2500 && !silFixed) {
                    silFixed = true
                    // (hasta 3 veces cada 2 min: si no se arregla así, no se insiste)
                    while (silFixes.isNotEmpty() && now - silFixes.first() > 120_000L) silFixes.removeFirst()
                    if (silFixes.size < 3) {
                        silFixes.addLast(now)
                        ev("sonaba sin avanzar ${silMs} ms: se rehace la salida (${soundInfo()})")
                        refreshOutput("sin avanzar")
                    } else ev("sigue sin avanzar (${soundInfo()})")
                    cut()
                }
            } else if (got >= wall / 2) {
                if (silMs >= 500) {
                    cut()
                    ev("sonaba sin avanzar ${silMs} ms")
                }
                silMs = 0L
                silFixed = false
            }
        } else {
            silMs = 0L
            silFixed = false
        }
        silPrevAt = now
        silPrevPos = pos
        silPrevItem = itemGen
    }

    // Mientras suena: posición al día y aviso de que hay sonido (así nada lo trae adelante)
    private val ticker = object : Runnable {
        override fun run() {
            val p = exo ?: return
            snap()
            if (p.isPlaying) MainActivity.lastSoundAt = System.currentTimeMillis()
            checkRadio(p)
            runCatching { watchSound(p) }
            runCatching { guardBackground(p) }
            runCatching { watchSilence(p) }
            main.postDelayed(this, if (p.isPlaying) 250L else 1000L)
        }
    }

    /** Estado para la página (JSON). La posición se calcula al momento */
    fun state(): String {
        val now = SystemClock.elapsedRealtime()
        var pos = sPos
        if (sPlaying && !sSeeking) pos += ((now - sAt) * sSpeed).toLong()
        if (sDur > 0) pos = pos.coerceAtMost(sDur)
        return JSONObject()
            // (una pendiente ya buscada se informa con su /yt/ID: la página la reconoce así)
            .put("src", AudioServer.resolvedSrc(sSrc) ?: sSrc).put("id", sId)
            .put("pos", pos).put("dur", sDur).put("buf", sBuf)
            .put("pw", sPlayWhen).put("playing", sPlaying).put("state", sState).put("seeking", sSeeking)
            .put("itemGen", itemGen).put("itemReason", itemReason)
            .put("pauseGen", pauseGen).put("pauseReason", pauseReason).put("playGen", playGen)
            .put("errGen", errGen).put("err", err).put("endGen", endGen)
            .put("gain", gainDb.toDouble()).put("cutGen", cutGen).put("askGen", askGen)
            // (nombre de lo que suena: la página, si se armó de nuevo y no la tiene en su cola, la agrega)
            .apply { cur?.let { c -> put("t", c.optString("title")).put("a", c.optString("artist")).put("art", c.optString("artwork")) } }
            .apply { if (isRadio()) put("radio", radioJson()) }
            .toString()
    }

    // ===== Radios en vivo (ver RadioRelay) =====

    @Volatile private var radioTitle = ""
    @Volatile private var radioArtist = ""
    @Volatile private var radioSong = ""
    @Volatile private var radioArt = ""
    @Volatile private var radioBehind = 0.0
    @Volatile private var radioMax = 0.0
    private var radioCheckAt = 0L
    private val artCache = HashMap<String, String>()

    private fun isRadio(): Boolean = sSrc.contains("/r/")
    private fun radioUrl(): String? {
        if (!isRadio()) return null
        val path = runCatching { android.net.Uri.parse(sSrc).path }.getOrNull() ?: return null
        return RadioRelay.urlOf(path)
    }

    private fun radioJson(): JSONObject = JSONObject()
        .put("raw", radioTitle).put("artist", radioArtist).put("song", radioSong).put("art", radioArt)
        .put("behind", radioBehind).put("maxBack", radioMax)

    fun radioInfo(): String = if (isRadio()) radioJson().toString() else "{}"

    /** Retroceder: [back] segundos atrás del vivo (0 = volver al vivo) */
    fun radioSeek(back: Int) = main.post {
        val p = exo ?: return@post
        val u = radioUrl() ?: return@post
        if (AudioServer.port <= 0) return@post
        val b = back.coerceAtLeast(0)
        val src = "http://127.0.0.1:${AudioServer.port}${RadioRelay.pathFor(u)}" + (if (b > 0) "?b=$b" else "")
        p.setMediaItem(item(src, sId), 0L)
        p.prepare()
        if (!p.playWhenReady) {
            playGen++
            p.playWhenReady = true
        }
        radioBehind = b.toDouble()
        radioCheckAt = 0L
        snap()
    }

    /** Lo que suena en la emisora: título (con su carátula) y cuánto va atrás del vivo */
    private fun checkRadio(p: ExoPlayer) {
        val u = radioUrl()
        if (u == null) {
            if (radioTitle.isNotEmpty() || radioSong.isNotEmpty()) {
                radioTitle = ""; radioArtist = ""; radioSong = ""; radioArt = ""
            }
            return
        }
        val now = SystemClock.elapsedRealtime()
        if (now - radioCheckAt < 1000) return
        radioCheckAt = now
        val info = RadioRelay.info(u, p.bufferedPosition - p.currentPosition) ?: return
        radioBehind = info.optDouble("behind", 0.0)
        radioMax = info.optDouble("maxBack", 0.0)
        val t = info.optString("title")
        if (t == radioTitle) return
        radioTitle = t
        val station = cur?.optString("title").orEmpty()
        val clean = t.trim()
        val junk = clean.length < 2 || clean.equals(station, true) || Regex("https?://|www\\.|^unknown|^-+$", RegexOption.IGNORE_CASE).containsMatchIn(clean)
        if (junk) {
            radioArtist = ""; radioSong = ""; radioArt = ""
        } else {
            val k = clean.indexOf(" - ")
            radioArtist = if (k > 0) clean.substring(0, k).trim() else ""
            radioSong = if (k > 0) clean.substring(k + 3).trim().ifEmpty { clean } else clean
            radioArt = artCache[clean].orEmpty()
            if (radioArt.isEmpty() && radioArtist.isNotEmpty()) lookupArt(clean, radioArtist, radioSong)
        }
        report()
    }

    /** Carátula del disco de la canción de la radio (iTunes, como el reproductor oficial de muchas emisoras) */
    private fun lookupArt(key: String, artist: String, song: String) {
        Thread {
            val art = runCatching {
                val q = java.net.URLEncoder.encode("$artist $song", "UTF-8")
                val req = okhttp3.Request.Builder().url("https://itunes.apple.com/search?term=$q&entity=song&limit=5").build()
                OkDownloader.instance.client.newCall(req).execute().use { r ->
                    if (!r.isSuccessful) return@use ""
                    val arr = JSONObject(r.body?.string().orEmpty()).optJSONArray("results") ?: return@use ""
                    val want = artist.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.length > 2 }
                    var found = ""
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        val a = o.optString("artistName").lowercase()
                        if (want.isEmpty() || want.any { a.contains(it) }) {
                            found = o.optString("artworkUrl100").replace("100x100bb", "600x600bb")
                            break
                        }
                    }
                    found
                }
            }.getOrDefault("")
            main.post {
                artCache[key] = art
                if (artCache.size > 200) artCache.clear()
                if (radioTitle.trim() == key && art.isNotEmpty()) {
                    radioArt = art
                    report()
                }
            }
        }.start()
    }

    // ===== Sonido que se queda mudo =====
    //
    // Al grabar o escuchar un audio en otra app (WhatsApp…) o tras una llamada, en algunos teléfonos
    // la música seguía «sonando» (la barra avanzaba) pero sin sonido, o no volvía nunca: había que
    // pausar y dar play, o cerrar la app. Ahora el teléfono lo nota y lo arregla solo.

    private const val SUSPECT_MS = 10 * 60_000L
    /** Hasta cuándo un play rehace la salida (otra app usó el sonido o el micrófono hace poco) */
    private var suspectUntil = 0L
    private var suppressedAt = 0L
    // ===== La música vuelve sola tras una pausa de Android (reglas en AutoResume.kt) =====
    private val resume = AutoResume()
    private var devCb: android.media.AudioDeviceCallback? = null

    private fun otherSoundNote(): String {
        val a = app?.getSystemService(AudioManager::class.java) ?: return ""
        val u = runCatching { a.activePlaybackConfigurations.map { it.audioAttributes.usage }.distinct() }.getOrDefault(emptyList())
        val what = u.mapNotNull {
            when (it) {
                android.media.AudioAttributes.USAGE_MEDIA -> "video o música"
                android.media.AudioAttributes.USAGE_GAME -> "juego"
                android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION -> "llamada"
                android.media.AudioAttributes.USAGE_ASSISTANT -> "asistente"
                android.media.AudioAttributes.USAGE_ALARM -> "alarma"
                android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE -> "timbre"
                else -> null
            }
        }
        return if (what.isEmpty()) "" else " (${what.joinToString(", ")})"
    }

    /** ¿Hay audífonos (con cable, USB o Bluetooth) conectados como salida de sonido? */
    private fun headsetOut(): Boolean {
        val a = app?.getSystemService(AudioManager::class.java) ?: return false
        return runCatching {
            a.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
                it.type == android.media.AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                    it.type == android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                    it.type == android.media.AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                    it.type == android.media.AudioDeviceInfo.TYPE_USB_HEADSET ||
                    (android.os.Build.VERSION.SDK_INT >= 31 && it.type == android.media.AudioDeviceInfo.TYPE_BLE_HEADSET)
            }
        }.getOrDefault(false)
    }

    /** Aviso de Android al conectar o desconectar audífonos (llega aunque el teléfono esté dormido) */
    private fun watchDevices(c: Context) {
        if (devCb != null) return
        val a = c.getSystemService(AudioManager::class.java) ?: return
        val cb = object : android.media.AudioDeviceCallback() {
            override fun onAudioDevicesAdded(added: Array<out android.media.AudioDeviceInfo>?) {
                // (la salida Bluetooth tarda un poco en quedar lista para sonar)
                if (resume.noisyAt > 0L) main.postDelayed({ exo?.let { p -> runCatching { checkResume(p, a) } } }, 1500)
            }

            override fun onAudioDevicesRemoved(removed: Array<out android.media.AudioDeviceInfo>?) {
                resume.deviceRemoved(headsetOut())
            }
        }
        runCatching { a.registerAudioDeviceCallback(cb, main) }.onSuccess { devCb = cb }
    }

    private fun checkResume(p: ExoPlayer, a: AudioManager) {
        if (!inUse || resume.noisyAt == 0L) return
        // (en llamada no: se sigue cuando la persona quiera)
        if (a.mode != AudioManager.MODE_NORMAL) return
        val r = resume.check(SystemClock.elapsedRealtime(), p.playWhenReady, p.mediaItemCount > 0, headsetOut()) ?: return
        ev(r.why)
        if (r.play) play("sola")
    }

    private var lastMode = AudioManager.MODE_NORMAL
    private var stuckSince = 0L
    private var reclaimAt = 0L
    private var commSince = 0L
    private var refreshAt = 0L
    /** Cambios hechos por el propio teléfono para recuperar el sonido (no son pausas) */
    private var quiet = false

    /**
     * Salida de sonido nueva sin perder el segundo: realce de volumen y ecualizador hechos de
     * nuevo y una pista de sonido nueva (saltar al mismo segundo la rehace; lo ya bajado se usa)
     */
    private fun refreshOutput(why: String, effects: Boolean = true) {
        val p = exo ?: return
        val now = SystemClock.elapsedRealtime()
        if (now - refreshAt < 1500) return
        refreshAt = now
        Log.i(TAG, "Salida de sonido rehecha ($why)")
        ev("salida rehecha: $why")
        val sid = p.audioSessionId
        // (el realce de volumen y el ecualizador se rehacen solo si pudieron quedar trabados:
        // llamada, grabación, otra app que tuvo el sonido un buen rato. Rehacerlos con música
        // sonando también es un corte)
        if (effects) {
            runCatching { enhancer?.release() }
            enhancer = null
            runCatching { enhancer = LoudnessEnhancer(sid).apply { setEnabled(false) } }
            runCatching { NativeEq.rebind(app) }
        }
        applyVolume()
        if (p.mediaItemCount > 0 && (p.playbackState == Player.STATE_READY || p.playbackState == Player.STATE_BUFFERING) && !isRadio()) {
            p.seekTo(p.currentPosition)
        }
    }

    private val busyUsages = setOf(
        android.media.AudioAttributes.USAGE_ALARM,
        android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE,
        android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION,
        android.media.AudioAttributes.USAGE_VOICE_COMMUNICATION_SIGNALLING,
        android.media.AudioAttributes.USAGE_ASSISTANT,
        android.media.AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE,
    )

    private var musicZero = false
    private var inactiveSince = 0L
    private var inactiveNoted = false

    private fun watchSound(p: ExoPlayer) {
        val c = app ?: return
        val a = c.getSystemService(AudioManager::class.java) ?: return
        val now = SystemClock.elapsedRealtime()
        val mode = a.mode
        val rec = a.activeRecordingConfigurations.isNotEmpty()
        val suppressed = p.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS
        if (mode != AudioManager.MODE_NORMAL || rec || suppressed) suspectUntil = now + SUSPECT_MS
        runCatching { checkResume(p, a) }

        // Terminó una llamada o un audio escuchado al oído (modo llamada) mientras la música sigue:
        // salida rehecha. (Una grabación sola no: el «Ok Google» y otras escuchas no tocan la música)
        val ended = lastMode != AudioManager.MODE_NORMAL && mode == AudioManager.MODE_NORMAL
        if (mode != lastMode) ev(if (mode == AudioManager.MODE_NORMAL) "modo normal del sonido" else if (mode == AudioManager.MODE_IN_CALL) "modo llamada (en llamada)" else "modo llamada ($mode)")
        lastMode = mode
        // (para el registro: con la música sonando, el volumen del teléfono en 0 también es «sin sonido»)
        // Sonando para el reproductor, pero Android no ve ninguna música sonando (la salida quedó
        // muda por fuera de la app): al registro, una vez por vez
        if (p.isPlaying && !a.isMusicActive) {
            if (inactiveSince == 0L) inactiveSince = now
            else if (now - inactiveSince > 3000 && !inactiveNoted) {
                inactiveNoted = true
                ev("sonaba pero Android no oía música (${soundInfo()})")
                cut()
            }
        } else {
            if (inactiveNoted && p.isPlaying) ev("Android vuelve a oír la música (${(now - inactiveSince) / 1000} s)")
            inactiveSince = 0L
            inactiveNoted = false
        }
        val zero = p.isPlaying && runCatching { a.getStreamVolume(AudioManager.STREAM_MUSIC) == 0 || a.isStreamMute(AudioManager.STREAM_MUSIC) }.getOrDefault(false)
        if (zero != musicZero) {
            musicZero = zero
            if (zero) ev("volumen del teléfono en 0")
        }
        if (ended && p.playWhenReady && !suppressed) {
            main.postDelayed({ exo?.let { if (it.playWhenReady && it.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE) refreshOutput("terminó grabación o llamada") } }, 600)
        }

        // La otra app terminó pero nunca devolvió el sonido: nadie graba, nadie suena, no hay
        // llamada ni alarma → a los 4 s el teléfono lo recupera (antes quedaba en silencio para siempre)
        if (p.playWhenReady && suppressed && !rec && mode == AudioManager.MODE_NORMAL && !a.isMusicActive &&
            a.activePlaybackConfigurations.none { it.audioAttributes.usage in busyUsages }) {
            if (stuckSince == 0L) stuckSince = now
            else if (now - stuckSince > 4000 && now - reclaimAt > 30_000) {
                stuckSince = 0L
                reclaimAt = now
                Log.i(TAG, "Sonido recuperado: otra app no lo devolvió")
                quiet = true
                try {
                    p.playWhenReady = false
                    refreshOutput("sonido no devuelto")
                    p.playWhenReady = true
                } finally {
                    quiet = false
                }
                suppressedAt = 0L
            }
        } else stuckSince = 0L

        // Quedó el modo de llamada puesto sin que nadie hable ni grabe (la música sale por el
        // auricular de llamadas, casi muda) mientras suena: a los 3 s se vuelve al modo normal
        if (p.isPlaying && mode == AudioManager.MODE_IN_COMMUNICATION && !rec) {
            if (commSince == 0L) commSince = now
            else if (now - commSince > 3000) {
                commSince = 0L
                Log.i(TAG, "Modo llamada pegado sin llamada: vuelve a normal")
                runCatching { a.mode = AudioManager.MODE_NORMAL }
                main.postDelayed({ refreshOutput("modo llamada pegado") }, 300)
            }
        } else commSince = 0L
    }

    // ===== Volumen =====

    /** El ecualizador cambió cuánto hay que subir el volumen (NativeEq.makeupDb) */
    fun refreshGain() {
        main.post { applyVolume() }
    }

    private fun applyVolume() {
        val p = exo ?: return
        // Lo que pide el normalizador más lo que devuelve el ecualizador (sus bandas solo bajan)
        val total = gainDb + NativeEq.makeupDb
        // Bajar: con el volumen del reproductor. Subir: con el realce de volumen del teléfono
        val cut = if (total < 0) 10f.pow(total / 20f) else 1f
        p.volume = pageVolume * cut
        enhancer?.let { e ->
            runCatching {
                // Una vez prendido no se apaga (prender/apagar el realce con música sonando se oía
                // como un corte cortito): sin realce queda en 0
                if (total > 0.2f) {
                    e.setTargetGain((total * 100).toInt())
                    if (!e.enabled) e.setEnabled(true)
                } else if (e.enabled) e.setTargetGain(0)
            }
        }
    }

    private fun applyGain(ramp: Boolean) {
        val c = app ?: return
        // Radio en vivo: no se mide (no termina nunca)
        if (isRadio()) {
            setGain(0f, false)
            return
        }
        val id = keyOf(sId.ifEmpty { cur?.optString("id").orEmpty() })
        if (!normalize || id.isEmpty()) {
            setGain(0f, ramp)
            return
        }
        val known = Loudness.measured(c, id)
        if (known != null) return setGain(Loudness.gainFor(known), ramp)
        // Aún no medida: suena tal cual y, apenas se mide (1-2 s), se ajusta de a poco
        setGain(0f, false)
        val src = sSrc
        if (src.isEmpty()) return
        Loudness.request(c, id, src) { db ->
            if (keyOf(sId) == id && normalize) setGain(Loudness.gainFor(db), ramp = true)
        }
    }

    private fun setGain(target: Float, ramp: Boolean) {
        main.removeCallbacks(rampStep)
        if (!ramp || kotlin.math.abs(target - gainDb) < 0.3f) {
            gainDb = target
            applyVolume()
            return
        }
        rampTarget = target
        main.post(rampStep)
    }

    private var rampTarget = 0f
    private val rampStep = object : Runnable {
        override fun run() {
            val d = rampTarget - gainDb
            if (kotlin.math.abs(d) <= 0.25f) {
                gainDb = rampTarget
                applyVolume()
                return
            }
            gainDb += if (d > 0) 0.25f else -0.25f
            applyVolume()
            main.postDelayed(this, 60)
        }
    }

    // ===== Notificación, pantalla bloqueada y widget =====

    /** Le cuenta a la notificación lo que suena aquí (sirve sobre todo con la página dormida) */
    private fun report() {
        val c = app ?: return
        val t = cur ?: return
        val i = Intent(c, PlaybackService::class.java).apply {
            action = PlaybackService.ACTION_STATE
            putExtra("native", true)
            putExtra("player", true)
            // Radio: la canción que suena en la emisora (si la manda), con su carátula
            val song = if (isRadio()) radioSong else ""
            putExtra("title", song.ifEmpty { t.optString("title") })
            putExtra("artist", if (song.isNotEmpty()) radioArtist.ifEmpty { t.optString("title") } else t.optString("artist"))
            putExtra("album", if (song.isNotEmpty()) t.optString("title") else t.optString("album"))
            putExtra("artwork", if (song.isNotEmpty()) radioArt.ifEmpty { t.optString("artwork") } else t.optString("artwork"))
            putExtra("playing", sPlayWhen)
            putExtra("visible", true)
            putExtra("liked", t.optBoolean("liked"))
            putExtra("id", t.optString("id").ifEmpty { sId })
            putExtra("src", sSrc)
            putExtra("yt", t.optString("yt"))
            putExtra("position", sPos / 1000.0)
            putExtra("duration", if (sDur > 0) sDur / 1000.0 else t.optDouble("duration", 0.0))
            // Para retomar con la app cerrada: lo que sigue
            putExtra("upcoming", JSONArray(upcoming.take(20)).toString())
        }
        // Sin título (la página aún no mandó los datos): no se pisa lo que muestra la notificación
        if (t.optString("title").isEmpty()) return
        runCatching { ContextCompat.startForegroundService(c, i) }.onFailure { runCatching { c.startService(i) } }
    }
}

/**
 * Lo que entrega el teléfono (servidor de audio) con tamaño conocido: si la conexión se corta antes
 * de tiempo, es un error (el reproductor la retoma desde el mismo byte). El lector de Android lo
 * tomaba como el final del archivo: la canción «terminaba» donde se cortó (a los ~30 s, al acabarse
 * el comienzo guardado) y pasaba sola a la siguiente
 */
private class WholeOrError(private val inner: DataSource) : DataSource {
    private var left = C.LENGTH_UNSET.toLong()

    class Factory(private val base: DataSource.Factory) : DataSource.Factory {
        override fun createDataSource(): DataSource = WholeOrError(base.createDataSource())
    }

    override fun addTransferListener(transferListener: TransferListener) = inner.addTransferListener(transferListener)

    override fun open(dataSpec: DataSpec): Long {
        left = C.LENGTH_UNSET.toLong()
        val n = inner.open(dataSpec)
        left = n
        return n
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        val n = inner.read(buffer, offset, length)
        if (left == C.LENGTH_UNSET.toLong()) return n
        if (n == C.RESULT_END_OF_INPUT) {
            if (left > 0) throw java.io.IOException("conexión cortada antes de tiempo (faltaban $left bytes)")
        } else if (n > 0) left -= n
        return n
    }

    override fun getUri(): android.net.Uri? = inner.uri

    override fun getResponseHeaders(): Map<String, List<String>> = inner.responseHeaders

    override fun close() {
        left = C.LENGTH_UNSET.toLong()
        inner.close()
    }
}
