package cl.carlospnauto.app

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Reproductor del teléfono para el «play» de la notificación, el widget y los audífonos.
 *
 * Cuando la app lleva rato en segundo plano, Android congela o cierra la página y esta tardaba
 * en volver a sonar (había que recargarla y traer la app adelante). Ahora, si la página no suena
 * al instante, la canción sigue aquí mismo desde el segundo en que quedó, con el audio guardado
 * en el teléfono (AudioServer). Al abrir la app, la página retoma desde donde va este reproductor.
 */
object NativeResume {
    private const val PREFS = "native_resume"
    private val main = Handler(Looper.getMainLooper())
    private var player: MediaPlayer? = null
    private var app: Context? = null

    /** Lo que suena aquí (id de YouTube, sin «yta-») */
    @Volatile var active = false
        private set
    @Volatile var playing = false
        private set
    private var cur: JSONObject? = null
    private var queue = JSONArray()
    private val history = ArrayList<JSONObject>()
    private var startedAt = 0L
    private var handingOver = false
    /** El audio ya cargó (antes de eso no se le puede pedir play ni pausa) */
    private var prepared = false
    private var fromMs0 = 0L

    private val ytId = Regex("^[A-Za-z0-9_-]{11}$")
    private fun cleanId(id: String) = id.removePrefix("yta-")

    // ===== Lo último que sonó (se guarda con cada aviso de la página) =====

    fun save(c: Context, st: JSONObject) {
        runCatching {
            c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("state", st.put("at", System.currentTimeMillis()).toString())
                .apply()
        }
    }

    /** Lo último que sonaba (para el reproductor del teléfono nuevo) */
    fun savedState(c: Context): JSONObject? = saved(c)

    /** Video de YouTube de una canción guardada (las de álbumes lo traen aparte en «yt») */
    private fun ytOf(t: JSONObject): String = t.optString("yt").takeIf { ytId.matches(it) } ?: cleanId(t.optString("id"))

    private fun saved(c: Context): JSONObject? =
        runCatching { JSONObject(c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("state", null) ?: return null) }.getOrNull()

    /** ¿Hay una canción que se pueda retomar aquí? */
    fun canResume(c: Context): Boolean {
        if (active) return true
        // El reproductor del teléfono para todo ya tiene la canción: él la retoma
        if (NativePlayer.hasItem()) return false
        // Con el reproductor del teléfono nuevo, este (el antiguo) no se usa nunca: dos a la vez
        // dejaban los botones sin efecto en lo que sonaba
        if (NativePlayer.enabled(c)) return false
        if (System.currentTimeMillis() - failedAt < 30_000) return false
        val s = saved(c) ?: return false
        return ytId.matches(ytOf(s)) && s.optDouble("duration", 0.0) > 0 && AudioServer.port > 0
    }

    // ===== Reproducir =====

    /** Retoma lo último que sonaba desde su segundo. false: no hay nada que se pueda retomar aquí */
    fun start(c: Context): Boolean {
        if (active) {
            resume()
            return true
        }
        if (!canResume(c)) return false
        val s = saved(c) ?: return false
        app = c.applicationContext
        var pos = s.optDouble("position", 0.0)
        // Si sonaba cuando se guardó, avanzó un poco más (solo si fue hace poco)
        if (s.optBoolean("playing")) {
            val gone = (System.currentTimeMillis() - s.optLong("at")) / 1000.0
            if (gone in 0.0..600.0) pos += gone
        }
        val dur = s.optDouble("duration", 0.0)
        if (pos >= dur - 2) pos = 0.0
        queue = s.optJSONArray("upcoming") ?: JSONArray()
        history.clear()
        active = true
        startedAt = System.currentTimeMillis()
        playTrack(s, (pos * 1000).toLong())
        return true
    }

    /**
     * «Siguiente» (notificación, widget, audífonos) con la página dormida y sin nada sonando aquí:
     * el teléfono toca la siguiente de la lista que dejó la página. false: no hay cuál
     */
    fun startNext(c: Context): Boolean {
        if (active) return next()
        if (NativePlayer.hasItem() || NativePlayer.enabled(c) || AudioServer.port <= 0) return false
        val s = saved(c) ?: return false
        val up = s.optJSONArray("upcoming") ?: return false
        val n = up.optJSONObject(0) ?: return false
        if (!ytId.matches(ytOf(n))) return false
        app = c.applicationContext
        val rest = JSONArray()
        for (i in 1 until up.length()) rest.put(up.opt(i))
        queue = rest
        history.clear()
        history.add(JSONObject(s.toString()).apply { remove("upcoming") })
        active = true
        startedAt = System.currentTimeMillis()
        // Si la página despierta, se queda en pausa (al abrir la app toma esta canción)
        MainActivity.sendAction("pause")
        playTrack(n, 0)
        return true
    }

    /** Segundo (ms) en que va lo que suena aquí, sin apagarlo; -1 si no suena nada aquí */
    fun peek(): Long = if (!active || !playing) -1L else position()

    private fun playTrack(t: JSONObject, fromMs: Long, keepRetries: Boolean = false) {
        val c = app ?: return
        release()
        if (!keepRetries) cutRetries = 0
        lastPosMs = fromMs
        prepared = false
        fromMs0 = fromMs
        cur = t
        playing = true
        NativeEq.playStarting(c)
        askFocus()
        report(fromMs)
        val id = ytOf(t)
        val mp = MediaPlayer()
        player = mp
        runCatching {
            mp.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            mp.setWakeMode(c, android.os.PowerManager.PARTIAL_WAKE_LOCK)
            mp.setDataSource("http://127.0.0.1:${AudioServer.port}/yt/$id")
            mp.setOnPreparedListener {
                if (player !== mp) return@setOnPreparedListener
                prepared = true
                if (fromMs > 1000) runCatching { mp.seekTo(fromMs.toInt()) }
                if (playing) {
                    mp.start()
                    MainActivity.lastSoundAt = System.currentTimeMillis()
                    tick()
                }
                report()
            }
            mp.setOnCompletionListener { if (player === mp) ended(t, mp) }
            mp.setOnErrorListener { _, _, _ ->
                // Se cortó: se retoma la misma desde donde iba; si ni empezó, la siguiente (y si no
                // hay, que lo intente la página)
                if (player === mp) main.post {
                    if (lastPosMs > 1000 && cutRetries < 8) retrySame(t, lastPosMs)
                    else if (!next()) giveUpToWeb()
                }
                true
            }
            mp.prepareAsync()
        }.onFailure { giveUpToWeb() }
    }

    // Foco de audio: una llamada u otra app que suena lo pausa (y vuelve si fue algo breve)
    private var focus: android.media.AudioFocusRequest? = null
    private var pausedByFocus = false
    private fun askFocus() {
        val c = app ?: return
        if (focus != null) return
        val am = c.getSystemService(android.media.AudioManager::class.java) ?: return
        val req = android.media.AudioFocusRequest.Builder(android.media.AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setOnAudioFocusChangeListener({ f ->
                // Pasando la canción a la app: la página empieza a cargarla en silencio y Android le
                // da el foco de audio. NO es otra app: este sigue sonando hasta que la página lo tome
                // (antes se pausaba aquí y ese era el corte al abrir la app)
                if (handingOver && MainActivity.isShown() &&
                    (f == android.media.AudioManager.AUDIOFOCUS_LOSS || f == android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)) {
                    if (f == android.media.AudioManager.AUDIOFOCUS_LOSS) dropFocus()
                    return@setOnAudioFocusChangeListener
                }
                when (f) {
                    android.media.AudioManager.AUDIOFOCUS_LOSS -> { pausedByFocus = false; pause(); dropFocus() }
                    android.media.AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> if (playing) { pausedByFocus = true; pause() }
                    android.media.AudioManager.AUDIOFOCUS_GAIN -> if (pausedByFocus) { pausedByFocus = false; resume() }
                }
            }, main)
            .build()
        focus = req
        runCatching { am.requestAudioFocus(req) }
    }
    private fun dropFocus() {
        val req = focus ?: return
        focus = null
        runCatching { app?.getSystemService(android.media.AudioManager::class.java)?.abandonAudioFocusRequest(req) }
    }

    // Se cortan a mitad (la red se pausa en segundo plano, o el audio llegó incompleto): se retoma
    // desde el mismo segundo en vez de pasar a la siguiente
    private var cutRetries = 0
    @Volatile private var lastPosMs = 0L

    private fun ended(t: JSONObject, mp: MediaPlayer) {
        val pos = runCatching { mp.currentPosition.toLong() }.getOrDefault(lastPosMs).coerceAtLeast(lastPosMs)
        val known = (t.optDouble("duration", 0.0) * 1000).toLong()
        if (known > 0 && pos < known - 5000 && cutRetries < 8) return retrySame(t, pos)
        next()
    }

    private fun retrySame(t: JSONObject, pos: Long) {
        cutRetries++
        val n = cutRetries
        main.postDelayed({ if (active && cur === t) playTrack(t, pos, keepRetries = true) }, (1000L * n).coerceAtMost(6000L))
    }

    // Mientras suena: avisa al teléfono que hay sonido (así nada lo trae adelante)
    private fun tick() {
        main.removeCallbacks(ticker)
        main.postDelayed(ticker, 1000)
    }
    private val ticker = object : Runnable {
        override fun run() {
            val mp = player ?: return
            if (runCatching { mp.isPlaying }.getOrDefault(false)) {
                MainActivity.lastSoundAt = System.currentTimeMillis()
                lastPosMs = runCatching { mp.currentPosition.toLong() }.getOrDefault(lastPosMs)
            }
            if (active) main.postDelayed(this, 1000)
        }
    }

    fun pause() {
        playing = false
        if (prepared) runCatching { player?.takeIf { it.isPlaying }?.pause() }
        NativeEq.playPaused()
        report()
        saveNow()
    }

    fun resume() {
        playing = true
        NativeEq.playStarting(app)
        askFocus()
        if (!prepared) return report()
        runCatching { player?.start() }
        MainActivity.lastSoundAt = System.currentTimeMillis()
        tick()
        report()
    }

    fun seek(ms: Long) {
        if (prepared) runCatching { player?.seekTo(ms.toInt()) }
        report(ms)
    }

    /** Siguiente de la lista que dejó la página. false: no quedan */
    fun next(): Boolean {
        if (queue.length() == 0) return false
        val n = queue.optJSONObject(0) ?: return false
        val rest = JSONArray()
        for (i in 1 until queue.length()) rest.put(queue.opt(i))
        queue = rest
        cur?.let { history.add(it) }
        playing = true
        playTrack(n, 0)
        return true
    }

    fun prev() {
        val pos = runCatching { player?.currentPosition ?: 0 }.getOrDefault(0)
        if (pos > 3000 || history.isEmpty()) return seek(0)
        val p = history.removeAt(history.size - 1)
        val rest = JSONArray().put(cur)
        for (i in 0 until queue.length()) rest.put(queue.opt(i))
        queue = rest
        playTrack(p, 0)
    }

    fun position(): Long = if (!prepared) fromMs0 else runCatching { player?.currentPosition?.toLong() ?: 0L }.getOrDefault(0L)

    // ===== La página vuelve a tomar el control =====

    /**
     * La app se abrió: la página sigue desde donde va este reproductor. Este se pausa al pedírselo
     * y se apaga apenas la página suena (si a los 5 s no suena, sigue aquí).
     */
    fun handOver() {
        if (!active || handingOver) return
        val t = cur ?: return
        val id = cleanId(t.optString("id"))
        val ms = position()
        val wasPlaying = playing
        handingOver = true
        NativePlayer.ev("traspaso del reproductor de la notificación a la página")
        val since = System.currentTimeMillis()
        tryHandOver(id, ms, wasPlaying, since, 0)
    }

    private fun tryHandOver(id: String, ms: Long, wasPlaying: Boolean, since: Long, n: Int) {
        if (!active) {
            handingOver = false
            return
        }
        // La canción completa (id original de la página, nombre y carátula): si la página no la tiene
        // en su lista, la agrega en vez de quedarse en la anterior
        val t = cur
        val info = JSONObject()
            .put("id", t?.optString("id")?.takeIf { it.isNotEmpty() } ?: id)
            .put("ms", ms).put("playing", wasPlaying)
            .put("title", t?.optString("title").orEmpty())
            .put("artist", t?.optString("artist").orEmpty())
            .put("artwork", t?.optString("artwork").orEmpty())
        // Página nueva (v2): carga en silencio mientras esto sigue sonando y luego toma el segundo
        // exacto (takeOver), sin silencio entre medio
        if (wasPlaying) info.put("silent", true)
        val js = "window.__cpnResume && window.__cpnResume.v >= 2 ? (window.__cpnResume($info), 'silent') : " +
            "window.__cpnResume ? (window.__cpnResume($info), 'ok') : " +
            "(window.__cpnNativeAction ? (window.__cpnNativeAction('resume:$id:$ms:${if (wasPlaying) 1 else 0}'), 'ok') : 'none')"
        MainActivity.evalOnPage(js) { r ->
            val res = r.orEmpty()
            if (!res.contains("ok") && !res.contains("silent")) {
                // La página aún carga: se reintenta (sigue sonando aquí mientras tanto)
                if (n < 40) main.postDelayed({ tryHandOver(id, position(), playing, since, n + 1) }, 500) else handingOver = false
                return@evalOnPage
            }
            if (!wasPlaying) {
                stop()
                return@evalOnPage
            }
            if (res.contains("silent")) {
                // Sigue sonando aquí hasta que la página lo tome; si en 16 s no lo tomó, sigue aquí
                main.postDelayed({
                    if (active) {
                        handingOver = false
                        // La página no la tomó: este sigue y recupera el foco de audio
                        if (playing) askFocus()
                    }
                }, 21000)
                return@evalOnPage
            }
            if (prepared) runCatching { player?.pause() }
            main.postDelayed({
                if (!active) return@postDelayed
                if (MainActivity.soundingSince(since)) stop()
                else {
                    // La página no logró sonar: sigue aquí
                    handingOver = false
                    MainActivity.sendAction("pause")
                    resume()
                }
            }, 8000)
        }
    }

    /** La página ya suena (en silencio): toma el segundo en que va este reproductor, que se apaga */
    fun takeOver(): Long {
        if (!active) return -1L
        NativePlayer.ev("la página tomó la canción")
        val p = position()
        main.post { stop() }
        return p
    }

    /** La página está sonando con la app a la vista: este reproductor sobra */
    fun webSounding() {
        main.post { webSoundingNow() }
    }

    private fun webSoundingNow() {
        if (!active) return
        // Nunca dos a la vez. Con la app a la vista y la página sonando de verdad (con volumen), manda
        // la página: este se apaga y la notificación y el widget pasan a mostrar lo de la página
        // (antes, si el paso fallaba, el widget seguía con la canción de aquí y la app con otra)
        if (MainActivity.isShown()) return stop()
        // Escondida: sigue el teléfono y la página se pausa
        if (!handingOver && playing) MainActivity.sendAction("pause")
    }

    private var failedAt = 0L

    private fun giveUpToWeb() {
        failedAt = System.currentTimeMillis()
        stop()
        app?.let { MainActivity.play(it) }
    }

    fun stop() {
        if (!active) return
        saveNow()
        active = false
        playing = false
        handingOver = false
        main.removeCallbacks(ticker)
        release()
        dropFocus()
        // La notificación y el widget vuelven a mostrar lo de la página
        MainActivity.toWeb("window.__cpnReportState && window.__cpnReportState()")
    }

    private fun release() {
        val mp = player ?: return
        player = null
        prepared = false
        runCatching { mp.stop() }
        runCatching { mp.release() }
    }

    // Guarda el segundo en que va (si la app se cierra, se retoma desde aquí)
    private fun saveNow() {
        val c = app ?: return
        val t = cur ?: return
        runCatching {
            save(c, JSONObject(t.toString()).put("position", position() / 1000.0).put("playing", false).put("upcoming", queue))
        }
    }

    /** Le cuenta a la notificación y al widget lo que suena aquí */
    private fun report(posMs: Long = position()) {
        val c = app ?: return
        val t = cur ?: return
        val i = Intent(c, PlaybackService::class.java).apply {
            action = PlaybackService.ACTION_STATE
            putExtra("native", true)
            putExtra("title", t.optString("title"))
            putExtra("artist", t.optString("artist"))
            putExtra("album", t.optString("album"))
            putExtra("artwork", t.optString("artwork"))
            putExtra("playing", playing)
            putExtra("visible", true)
            putExtra("liked", t.optBoolean("liked"))
            putExtra("id", t.optString("id"))
            putExtra("position", posMs / 1000.0)
            val d = if (!prepared) -1 else runCatching { player?.duration ?: -1 }.getOrDefault(-1)
            putExtra("duration", if (d > 0) d / 1000.0 else t.optDouble("duration", 0.0))
        }
        runCatching { ContextCompat.startForegroundService(c, i) }.onFailure { runCatching { c.startService(i) } }
    }
}
