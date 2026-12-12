package cl.carlospnauto.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.media.app.NotificationCompat.MediaStyle
import kotlin.concurrent.thread

/**
 * Servicio en primer plano mientras suena algo: Android no cierra la app con la pantalla
 * bloqueada o al usar otras apps. Muestra la notificación con los controles (también en la
 * pantalla de bloqueo y auriculares) y se los pasa a la app web.
 */
class PlaybackService : Service() {
    private lateinit var session: MediaSessionCompat
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var title = ""
    private var trackId = ""
    private var artist = ""
    private var album = ""
    private var artworkUrl = ""
    private var artwork: Bitmap? = null
    private var playing = false
    private var liked = false
    private var positionMs = -1L
    private var durationMs = 0L
    private var positionAt = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW))
        session = MediaSessionCompat(this, "CPN").apply {
            setCallback(object : MediaSessionCompat.Callback() {
                override fun onPlay() {
                    playing = true
                    positionAt = android.os.SystemClock.elapsedRealtime()
                    update()
                    MainActivity.play(this@PlaybackService)
                }
                override fun onPause() = doPause()
                override fun onSkipToNext() = doNext()
                override fun onSkipToPrevious() = doPrev()
                override fun onStop() = doPause()
                // Barra de avance de la notificación y de la pantalla bloqueada
                override fun onSeekTo(pos: Long) {
                    positionMs = pos
                    positionAt = android.os.SystemClock.elapsedRealtime()
                    if (NativePlayer.hasItem()) NativePlayer.seek(pos)
                    else if (NativeResume.active) NativeResume.seek(pos) else MainActivity.sendAction("seek:$pos")
                    update()
                }
                override fun onCustomAction(action: String?, extras: android.os.Bundle?) {
                    if (action == ACTION_LIKE) toggleLike()
                }
            })
            isActive = true
        }
        // Servicio recién creado (Android lo había cerrado y lo despierta un botón del auto o de los
        // audífonos): muestra lo último que sonaba mientras arranca
        runCatching {
            NativeResume.savedState(this)?.let { s ->
                title = s.optString("title")
                trackId = s.optString("id")
                artist = s.optString("artist")
                album = s.optString("album")
                liked = s.optBoolean("liked")
                positionMs = (s.optDouble("position", 0.0) * 1000).toLong()
                durationMs = (s.optDouble("duration", 0.0) * 1000).toLong().coerceAtLeast(0L)
                positionAt = android.os.SystemClock.elapsedRealtime()
                val art = s.optString("artwork")
                if (art.isNotEmpty()) {
                    artworkUrl = art
                    loadArtwork(art)
                }
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            // Botones del auto, de los audífonos o del reloj con el servicio cerrado: Android los manda
            // aquí (antes se perdían y el auto no podía dar play, siguiente ni anterior)
            Intent.ACTION_MEDIA_BUTTON -> {
                update()
                runCatching { androidx.media.session.MediaButtonReceiver.handleIntent(session, intent) }
                return START_NOT_STICKY
            }
            // Con respaldo: si la página no responde o no suena, se recupera sola (ver MainActivity.play)
            ACTION_PLAY -> {
                // El botón cambia al instante y el teléfono no se duerme mientras arranca
                playing = true
                positionAt = android.os.SystemClock.elapsedRealtime()
                MainActivity.play(this)
            }
            ACTION_PAUSE -> doPause()
            ACTION_NEXT -> doNext()
            ACTION_PREV -> doPrev()
            ACTION_LIKE -> {
                toggleLike()
                return START_NOT_STICKY
            }
            ACTION_STATE -> {
                val fromPhone = intent.getBooleanExtra("native", false)
                val fromPlayer = intent.getBooleanExtra("player", false)
                // Suena el reproductor del teléfono: lo que diga la página (en pausa) no cuenta
                if (!fromPhone && NativeResume.active) return START_NOT_STICKY
                // Reproductor del teléfono para todo: con la app escondida, si la página habla de otra
                // canción es que quedó atrasada (dormida mientras el teléfono siguió con la lista)
                if (!fromPhone && NativePlayer.hasItem() && !MainActivity.isShown() &&
                    (intent.getStringExtra("id") ?: "") != NativePlayer.currentId()) return START_NOT_STICKY
                if (!intent.getBooleanExtra("visible", true)) {
                    stopEverything()
                    return START_NOT_STICKY
                }
                title = intent.getStringExtra("title") ?: ""
                trackId = intent.getStringExtra("id") ?: ""
                artist = intent.getStringExtra("artist") ?: ""
                album = intent.getStringExtra("album").orEmpty()
                playing = intent.getBooleanExtra("playing", false)
                liked = intent.getBooleanExtra("liked", false)
                val pos = intent.getDoubleExtra("position", -1.0)
                val dur = intent.getDoubleExtra("duration", 0.0)
                positionMs = if (pos >= 0) (pos * 1000).toLong() else -1L
                durationMs = if (dur > 0 && dur.isFinite()) (dur * 1000).toLong() else 0L
                positionAt = android.os.SystemClock.elapsedRealtime()
                // Se guarda lo que suena: el play de la notificación lo retoma al instante aunque
                // Android haya cerrado la página
                if ((!fromPhone || fromPlayer) && trackId.isNotEmpty()) NativeResume.save(this, org.json.JSONObject()
                    .put("id", trackId).put("title", title).put("artist", artist).put("album", album)
                    .put("artwork", intent.getStringExtra("artwork").orEmpty()).put("liked", liked)
                    .put("yt", intent.getStringExtra("yt").orEmpty()).put("src", intent.getStringExtra("src").orEmpty())
                    .put("playing", playing).put("position", if (pos >= 0) pos else 0.0).put("duration", if (dur > 0 && dur.isFinite()) dur else 0.0)
                    .put("upcoming", runCatching { org.json.JSONArray(intent.getStringExtra("upcoming") ?: "[]") }.getOrDefault(org.json.JSONArray())))
                val art = intent.getStringExtra("artwork") ?: ""
                if (art != artworkUrl) {
                    artworkUrl = art
                    artwork = null
                    loadArtwork(art)
                }
            }
        }
        update()
        return START_NOT_STICKY
    }

    private fun loadArtwork(url: String) {
        if (!url.startsWith("http")) return
        thread {
            fun get(u: String): android.graphics.Bitmap? = runCatching {
                OkDownloader.instance.client.newCall(okhttp3.Request.Builder().url(u).build()).execute().use { r ->
                    if (!r.isSuccessful) null else r.body?.bytes()?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
                }
            }.getOrNull()
            // Miniatura de YouTube: primero la de alta resolución (sin franjas negras); si el video
            // no la tiene, la de siempre
            val yt = Regex("^(https://i\\d?\\.ytimg\\.com/vi(?:_webp)?/[A-Za-z0-9_-]{11}/)(?:hq|mq|sd)?default\\.(?:jpg|webp)").find(url)
            val raw = (yt?.let { get(it.groupValues[1].replace("/vi_webp/", "/vi/") + "maxresdefault.jpg") } ?: get(url))
            val bmp = raw?.let { runCatching { coverOf(it) }.getOrDefault(it) }
            if (url == artworkUrl && bmp != null) {
                artwork = bmp
                update()
            }
        }
    }

    /** Carátula para el bloqueo, la notificación y el widget: sin franjas negras, cuadrada y nítida */
    private fun coverOf(src: android.graphics.Bitmap): android.graphics.Bitmap {
        // Franjas negras arriba y abajo (miniaturas 4:3 de videos 16:9)
        fun dark(y: Int): Boolean {
            var sum = 0L
            val step = maxOf(1, src.width / 40)
            var n = 0
            var x = 0
            while (x < src.width) {
                val c = src.getPixel(x, y)
                sum += (c shr 16 and 0xFF) + (c shr 8 and 0xFF) + (c and 0xFF)
                n++
                x += step
            }
            return sum / (n * 3) < 18
        }
        var top = 0
        var bottom = src.height - 1
        // Solo en imágenes más anchas que altas (miniaturas de video) y si lo que queda es una
        // imagen 16:9: una carátula de disco oscura no se recorta
        if (src.width >= src.height * 1.2) {
            while (top < src.height / 4 && dark(top)) top++
            while (bottom > src.height * 3 / 4 && dark(bottom)) bottom--
            val ratio = src.width.toFloat() / (bottom - top + 1)
            if (ratio !in 1.6f..1.95f) {
                top = 0
                bottom = src.height - 1
            }
        }
        val h = bottom - top + 1
        // Cuadrada, desde el centro (lo importante de la imagen suele estar al medio)
        val side = minOf(src.width, h)
        val x0 = (src.width - side) / 2
        val y0 = top + (h - side) / 2
        val sq = android.graphics.Bitmap.createBitmap(src, x0, y0, side, side)
        // Tope de tamaño: una imagen muy grande no cabe en la notificación
        return if (side > 720) android.graphics.Bitmap.createScaledBitmap(sq, 720, 720, true) else sq
    }

    private fun action(icon: Int, label: String, act: String): NotificationCompat.Action {
        // Android 12 o anterior: el play de la notificación pasa por la pantalla invisible (despierta
        // la app aunque lleve horas en pausa). En Android 13+ los botones van por la sesión de medios.
        if (act == ACTION_PLAY && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            val pi = PendingIntent.getActivity(
                this, 101,
                Intent(this, PlayActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            return NotificationCompat.Action(icon, label, pi)
        }
        val pi = PendingIntent.getService(
            this, act.hashCode(), Intent(this, PlaybackService::class.java).setAction(act),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Action(icon, label, pi)
    }

    private fun update() {
        session.setMetadata(
            MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
                // Radios de auto (Bluetooth) muestran el álbum: sin él decían «Unavailable»
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album.ifBlank { getString(R.string.app_name) })
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM_ARTIST, artist)
                .apply { artwork?.let { putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, it) } }
                // Con la duración, Android muestra la barra de avance
                .apply { if (durationMs > 0) putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs) }
                .build()
        )
        session.setPlaybackState(
            PlaybackStateCompat.Builder()
                .setActions(
                    PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or PlaybackStateCompat.ACTION_PLAY_PAUSE or
                        PlaybackStateCompat.ACTION_SKIP_TO_NEXT or PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
                        (if (durationMs > 0) PlaybackStateCompat.ACTION_SEEK_TO else 0L)
                )
                // Posición en que va (Android la hace avanzar sola mientras suena)
                .setState(
                    if (playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
                    if (positionMs >= 0) positionMs else PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN,
                    if (playing) 1f else 0f,
                    positionAt
                )
                // ♥ Me gusta (Android 13+ lo muestra junto a los controles)
                .addCustomAction(
                    PlaybackStateCompat.CustomAction.Builder(ACTION_LIKE, if (liked) "Quitar de Me gusta" else "Me gusta", if (liked) R.drawable.ic_heart_filled else R.drawable.ic_heart).build()
                )
                .build()
        )

        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_music)
            // Color de la app (PulsoMedia morado, PulsoMusic carmesí): tiñe el ícono y el nombre
            .setColor(androidx.core.content.ContextCompat.getColor(this, R.color.brand_accent))
            .setContentTitle(title.ifBlank { getString(R.string.app_name) })
            .setContentText(artist)
            .setLargeIcon(artwork)
            .setContentIntent(open)
            .setOngoing(playing)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(action(R.drawable.ic_prev, "Anterior", ACTION_PREV))
            .addAction(if (playing) action(R.drawable.ic_pause, "Pausar", ACTION_PAUSE) else action(R.drawable.ic_play, "Reproducir", ACTION_PLAY))
            .addAction(action(R.drawable.ic_next, "Siguiente", ACTION_NEXT))
            .addAction(action(if (liked) R.drawable.ic_heart_filled else R.drawable.ic_heart, if (liked) "Quitar de Me gusta" else "Me gusta", ACTION_LIKE))
            .setStyle(MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
            // Con la app del reloj instalada, la notificación no se copia al reloj: así en la esfera
            // queda el ícono de la app del reloj (que la abre) y no el de los controles del sistema
            .setLocalOnly(WearSync.hasWatchApp(this))
            .build()

        ServiceCompat.startForeground(
            this, NOTIFICATION_ID, notification,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
        )
        if (playing) acquireLocks() else releaseLocks()
        PlayerWidget.show(this, title, artist, playing, liked, artwork)
        // Reloj: lo que suena y su carátula
        WearSync.art(this, artworkUrl, artwork)
        // Lo que suena, para la cuenta (PulsoMedia y el navegador lo ven aunque la app esté en segundo plano)
        Presence.update(this, playing, if (trackId.isNotEmpty()) org.json.JSONObject()
            .put("id", trackId).put("title", title).put("channelTitle", artist).put("thumbnail", artworkUrl)
            .put("pos", if (positionMs >= 0) positionMs / 1000.0 else 0.0).put("dur", durationMs / 1000.0) else null)
        WearSync.state(
            this,
            org.json.JSONObject()
                .put("title", title).put("artist", artist).put("artwork", artworkUrl)
                .put("playing", playing).put("liked", liked)
                .put("position", positionMs).put("duration", durationMs)
                .put("at", System.currentTimeMillis() - (android.os.SystemClock.elapsedRealtime() - positionAt))
                .toString()
        )
    }

    // Pausa, siguiente y anterior: al reproductor del teléfono si es el que suena, si no a la página
    private fun doPause() {
        // Reproductor del teléfono: pausa al instante aquí y la página se pone al día
        if (NativePlayer.hasItem()) {
            NativePlayer.pause("user")
            MainActivity.sendAction("pause")
            return
        }
        if (NativeResume.active) NativeResume.pause() else MainActivity.sendAction("pause")
    }
    private fun doNext() {
        // Reproductor del teléfono con la app escondida (auto, audífonos, widget, notificación): la
        // toca él al instante con la lista que le dejó la página (la página dormida respondía pero
        // tardaba o no cambiaba nada); la página se pone al día al despertar
        if (NativePlayer.hasItem() && !MainActivity.isShown()) {
            if (NativePlayer.next()) return
            val c = applicationContext
            return MainActivity.actionOr("next", 800) { if (!NativePlayer.startSaved(c, skip = true)) MainActivity.sendAction("next") }
        }
        // App a la vista: lo hace la página (sabe la cola, la radio…)
        if (NativePlayer.hasItem()) return MainActivity.actionOr("next", 800) { NativePlayer.next() }
        if (NativeResume.active && NativeResume.next()) return
        if (NativeResume.active) NativeResume.stop()
        // Reproductor del teléfono nuevo sin nada cargado (app cerrada o recién abierta): la siguiente
        // la toca él desde la lista guardada (si la página está despierta, lo hace ella)
        if (NativePlayer.enabled(applicationContext) && !MainActivity.isShown()) {
            val c = applicationContext
            return MainActivity.actionOr("next", 800) { if (!NativePlayer.startSaved(c, skip = true)) MainActivity.sendAction("next") }
        }
        // App escondida: si la página está dormida (no responde al instante), la siguiente la toca
        // el teléfono desde la lista guardada (antes la orden quedaba en espera y no pasaba nada)
        if (!MainActivity.isShown()) {
            val c = applicationContext
            return MainActivity.actionOr("next", 800) { if (!NativeResume.startNext(c)) MainActivity.sendAction("next") }
        }
        MainActivity.sendAction("next")
    }
    private fun doPrev() {
        if (NativePlayer.hasItem() && !MainActivity.isShown() && NativePlayer.canPrev()) {
            NativePlayer.prev()
            return
        }
        if (NativePlayer.hasItem()) return MainActivity.actionOr("prev", 800) { NativePlayer.prev() }
        if (NativeResume.active) {
            NativeResume.prev()
            return
        }
        // Nada cargado (app cerrada o dormida): suena lo último desde el teléfono
        if (NativePlayer.enabled(applicationContext) && !MainActivity.isShown()) {
            val c = applicationContext
            return MainActivity.actionOr("prev", 800) { if (!NativePlayer.startSaved(c)) MainActivity.sendAction("prev") }
        }
        MainActivity.sendAction("prev")
    }

    /** ♥ al momento (sin esperar a la web) y la web guarda o quita la canción */
    private fun toggleLike() {
        liked = !liked
        MainActivity.sendAction("like")
        update()
    }

    // Mantiene la CPU y el Wi-Fi activos con la pantalla apagada mientras suena
    private fun acquireLocks() {
        if (wakeLock == null) {
            wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CPN:playback").apply { setReferenceCounted(false) }
        }
        if (wakeLock?.isHeld == false) wakeLock?.acquire(6 * 60 * 60 * 1000L)
        if (wifiLock == null) {
            @Suppress("DEPRECATION")
            wifiLock = (applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager)
                .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "CPN:playback").apply { setReferenceCounted(false) }
        }
        if (wifiLock?.isHeld == false) wifiLock?.acquire()
    }

    private fun releaseLocks() {
        if (wakeLock?.isHeld == true) wakeLock?.release()
        if (wifiLock?.isHeld == true) wifiLock?.release()
    }

    private fun stopEverything() {
        NativeResume.stop()
        Presence.stop()
        releaseLocks()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        Presence.stop()
        releaseLocks()
        // Sin música: el widget vuelve a abrir la app al tocarlo
        PlayerWidget.idle(this)
        WearSync.stopped(this)
        session.release()
        super.onDestroy()
    }

    companion object {
        const val CHANNEL = "playback"
        const val NOTIFICATION_ID = 7
        const val ACTION_STATE = "cpn.STATE"
        const val ACTION_PLAY = "cpn.PLAY"
        const val ACTION_PAUSE = "cpn.PAUSE"
        const val ACTION_NEXT = "cpn.NEXT"
        const val ACTION_PREV = "cpn.PREV"
        const val ACTION_LIKE = "cpn.LIKE"
    }
}
