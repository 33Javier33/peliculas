package cl.carlospnauto.ultra

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Geocoder
import android.location.LocationManager
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.app.Notification
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.wear.ambient.AmbientLifecycleObserver
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Pulso Ultra: segundo sistema para el reloj. Esfera con un módulo abajo que cambia con la rueda o el
 * bisel (pulso, clima y sesión, música, brújula), panel rápido, linterna, pantalla FSTN y configuración.
 */
class UltraActivity : ComponentActivity() {
    private lateinit var u: Ultra
    private lateinit var sensors: Sensors
    private lateinit var media: Media
    private var visible = false
    private val handler = Handler(Looper.getMainLooper())
    private var lastWeather = 0L

    private val poll = object : Runnable {
        override fun run() {
            if (visible && !u.ambient) {
                u.refresh()
                if (SystemClock.elapsedRealtime() - lastWeather > 30 * 60_000L) weather()
            }
            handler.postDelayed(this, 4000)
        }
    }

    private val ambient = object : AmbientLifecycleObserver.AmbientLifecycleCallback {
        override fun onEnterAmbient(ambientDetails: AmbientLifecycleObserver.AmbientDetails) {
            u.ambient = true
            u.fstn = false
            if (u.view != U.FACE) u.home()
            sensors.update()
        }

        override fun onUpdateAmbient() {
            u.ambientTick++
        }

        override fun onExitAmbient() {
            u.ambient = false
            u.refresh()
            sensors.update()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        u = Ultra(this)
        sensors = Sensors(this, u)
        media = Media(this, u)
        u.onDisplay = { applyBrightness() }
        u.onHealth = { sensors.update() }
        u.onMeasure = { sensors.measure() }
        u.onMedia = { media.command(it) }
        MediaListener.changed = { handler.post { loadNotifications() } }
        lifecycle.addObserver(AmbientLifecycleObserver(this, ambient))
        u.refresh()
        applyBrightness()
        askPermissions()
        setContent { UltraRoot(u) }
    }

    override fun onResume() {
        super.onResume()
        visible = true
        sensors.visible = true
        u.refresh()
        applyBrightness()
        sensors.update()
        media.start()
        loadNotifications()
        handler.removeCallbacks(poll)
        handler.post(poll)
    }

    override fun onPause() {
        super.onPause()
        visible = false
        sensors.visible = false
        sensors.update()
        media.stop()
        handler.removeCallbacks(poll)
    }

    override fun onDestroy() {
        sensors.stop()
        super.onDestroy()
    }

    /** Botón de la corona (si Pulso Ultra es el inicio): en la esfera abre la configuración; si no, vuelve */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (!visible) { u.home(); return }
        if (u.fstn) { u.fstn = false; return }
        if (intent.hasCategory(Intent.CATEGORY_HOME)) {
            if (u.view == U.FACE) u.navigate(U.CFG) else u.home()
        }
    }

    /** Botón lateral libre: la acción elegida en Sonido y botón */
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_STEM_1 || keyCode == KeyEvent.KEYCODE_STEM_2 || keyCode == KeyEvent.KEYCODE_STEM_3) {
            u.leftButton()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun applyBrightness() {
        val eff = if (u.powerSave) minOf(u.brightness, 45) else u.brightness
        window.attributes = window.attributes.apply {
            screenBrightness = when {
                u.view == U.FLASH -> 1f
                u.autoBrightness && !u.powerSave -> WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                else -> eff / 100f
            }
        }
    }

    private fun askPermissions() {
        val want = mutableListOf(
            Manifest.permission.BODY_SENSORS,
            Manifest.permission.ACTIVITY_RECOGNITION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
        )
        if (Build.VERSION.SDK_INT >= 33) want += Manifest.permission.POST_NOTIFICATIONS
        val missing = want.filter { !Sys.granted(this, it) }
        if (missing.isNotEmpty()) requestPermissions(missing.toTypedArray(), 1)
    }

    @Deprecated("Deprecated in Java")
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        sensors.update()
        weather()
    }

    /** Notificaciones del reloj (con el acceso a notificaciones) */
    private fun loadNotifications() {
        u.notifAccess = MediaListener.granted(this)
        val list = MediaListener.all()
        media.notifications(list)
        val pm = packageManager
        u.notifications = list
            .filter { it.isClearable && it.notification.flags and Notification.FLAG_GROUP_SUMMARY == 0 && it.packageName != packageName }
            .sortedByDescending { it.postTime }
            .take(30)
            .map { sbn ->
                val ex = sbn.notification.extras
                Notif(
                    sbn.key,
                    runCatching { pm.getApplicationLabel(pm.getApplicationInfo(sbn.packageName, 0)).toString() }.getOrDefault(sbn.packageName),
                    ex.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: "",
                    (ex.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: ex.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: "",
                    sbn.postTime,
                    sbn.notification.contentIntent,
                )
            }
    }

    /** Clima del lugar (Open-Meteo, sin cuenta), cada 30 minutos con la pantalla activa */
    private fun weather() {
        lastWeather = SystemClock.elapsedRealtime()
        if (!Sys.granted(this, Manifest.permission.ACCESS_COARSE_LOCATION)) {
            u.weatherNote = "Permite la ubicación para el clima"
            return
        }
        val ctx = applicationContext
        Thread {
            try {
                val lm = ctx.getSystemService(LocationManager::class.java)
                val loc = listOf(LocationManager.NETWORK_PROVIDER, "fused", LocationManager.GPS_PROVIDER, LocationManager.PASSIVE_PROVIDER)
                    .mapNotNull { runCatching { lm?.getLastKnownLocation(it) }.getOrNull() }
                    .maxByOrNull { it.time }
                if (loc == null) {
                    handler.post { u.weatherNote = "Sin ubicación todavía" }
                    return@Thread
                }
                val url = URL(
                    "https://api.open-meteo.com/v1/forecast?latitude=%.3f&longitude=%.3f&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code"
                        .format(Locale.US, loc.latitude, loc.longitude),
                )
                val con = url.openConnection() as HttpURLConnection
                con.connectTimeout = 10000
                con.readTimeout = 10000
                val json = JSONObject(con.inputStream.bufferedReader().use { it.readText() }).getJSONObject("current")
                @Suppress("DEPRECATION")
                val place = runCatching {
                    Geocoder(ctx, Locale("es")).getFromLocation(loc.latitude, loc.longitude, 1)?.firstOrNull()?.locality
                }.getOrNull() ?: ""
                val w = Weather(
                    json.getDouble("temperature_2m").roundToInt(),
                    json.getInt("weather_code"),
                    json.getDouble("wind_speed_10m").roundToInt(),
                    json.getInt("relative_humidity_2m"),
                    place,
                )
                handler.post { u.weather = w }
            } catch (e: Exception) {
                handler.post { if (u.weather == null) u.weatherNote = "Sin conexión para el clima" }
            }
        }.start()
    }
}

/** Sensores: pulso, pasos, brújula y altitud (barómetro) */
class Sensors(private val ctx: Context, private val u: Ultra) : SensorEventListener {
    private val sm = ctx.getSystemService(SensorManager::class.java)
    val hr = sm?.getDefaultSensor(Sensor.TYPE_HEART_RATE)
    val stepSensor = sm?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
    val compass = sm?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
    val pressure = sm?.getDefaultSensor(Sensor.TYPE_PRESSURE)
    private var hrOn = false
    private var stepsOn = false
    private var compassOn = false
    var visible = false
    private val handler = Handler(Looper.getMainLooper())
    private val endMeasure = Runnable { u.measuring = false; update() }
    private val rot = FloatArray(9)
    private val orient = FloatArray(3)

    fun measure() {
        if (hr == null || !Sys.granted(ctx, Manifest.permission.BODY_SENSORS)) {
            u.toast(if (hr == null) "Este reloj no tiene sensor de pulso" else "Permite los sensores a Pulso Ultra", Rose400)
            return
        }
        u.measuring = true
        handler.removeCallbacks(endMeasure)
        handler.postDelayed(endMeasure, 20000)
        update()
    }

    fun update() {
        val m = sm ?: return
        val live = visible && !u.ambient
        val wantHr = hr != null && Sys.granted(ctx, Manifest.permission.BODY_SENSORS) && live && (u.continuousHr || u.measuring)
        if (wantHr != hrOn) {
            if (wantHr) m.registerListener(this, hr, SensorManager.SENSOR_DELAY_NORMAL) else m.unregisterListener(this, hr)
            hrOn = wantHr
        }
        if (!stepsOn && stepSensor != null && Sys.granted(ctx, Manifest.permission.ACTIVITY_RECOGNITION)) {
            m.registerListener(this, stepSensor, SensorManager.SENSOR_DELAY_NORMAL)
            stepsOn = true
        }
        // Brújula y barómetro solo con su módulo a la vista (o en Salud)
        val wantCompass = live && ((u.view == U.FACE && u.module == 3) || u.view == U.HEALTH)
        if (wantCompass != compassOn) {
            if (wantCompass) {
                compass?.let { m.registerListener(this, it, SensorManager.SENSOR_DELAY_UI) }
                pressure?.let { m.registerListener(this, it, SensorManager.SENSOR_DELAY_NORMAL) }
            } else {
                compass?.let { m.unregisterListener(this, it) }
                pressure?.let { m.unregisterListener(this, it) }
            }
            compassOn = wantCompass
        }
    }

    fun stop() {
        sm?.unregisterListener(this)
        hrOn = false; stepsOn = false; compassOn = false
    }

    override fun onSensorChanged(e: SensorEvent) {
        when (e.sensor.type) {
            Sensor.TYPE_HEART_RATE -> {
                val v = e.values[0].roundToInt()
                if (v in 30..230) {
                    u.heart(v)
                    if (u.measuring) { handler.removeCallbacks(endMeasure); handler.postDelayed(endMeasure, 4000) }
                }
            }
            Sensor.TYPE_STEP_COUNTER -> u.stepCounter(e.values[0].toLong())
            Sensor.TYPE_ROTATION_VECTOR -> {
                SensorManager.getRotationMatrixFromVector(rot, e.values)
                SensorManager.getOrientation(rot, orient)
                val deg = ((Math.toDegrees(orient[0].toDouble()) + 360) % 360).roundToInt()
                if (deg != u.heading) u.heading = deg
            }
            Sensor.TYPE_PRESSURE -> u.altitude = SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, e.values[0]).roundToInt()
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
        if (sensor?.type == Sensor.TYPE_ROTATION_VECTOR) u.compassAccuracy = accuracy
    }
}

/**
 * Lo que suena, de la fuente que corresponda: PulsoMusic/PulsoMedia del teléfono (por su app del reloj),
 * el reproductor del propio reloj, u otra app del teléfono (por su notificación de música).
 */
class Media(private val ctx: Context, private val u: Ultra) {
    private val msm = ctx.getSystemService(MediaSessionManager::class.java)
    private val comp = ComponentName(ctx, MediaListener::class.java)
    private val audio = ctx.getSystemService(AudioManager::class.java)
    private var controller: MediaController? = null
    private var notif: MediaNotif? = null
    private var source = ""
    private val cb = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) = show()
        override fun onPlaybackStateChanged(state: PlaybackState?) = show()
        override fun onSessionDestroyed() = pick(null)
    }
    private val listener = MediaSessionManager.OnActiveSessionsChangedListener { pick(it) }

    fun start() {
        PhoneMusic.onChange = { android.os.Handler(android.os.Looper.getMainLooper()).post { show() } }
        PhoneMusic.start(ctx)
        try {
            msm?.addOnActiveSessionsChangedListener(listener, comp)
            pick(msm?.getActiveSessions(comp))
        } catch (e: SecurityException) {
            show()
        }
    }

    fun stop() {
        PhoneMusic.stop(ctx)
        runCatching { msm?.removeOnActiveSessionsChangedListener(listener) }
        controller?.unregisterCallback(cb)
        controller = null
    }

    /** Las notificaciones cambiaron: puede haber música de otra app del teléfono */
    fun notifications(list: List<android.service.notification.StatusBarNotification>) {
        notif = MediaNotif.from(list, ctx.packageManager)
        show()
    }

    private fun pick(list: List<MediaController>?) {
        val all = list ?: runCatching { msm?.getActiveSessions(comp) }.getOrNull() ?: emptyList()
        val best = all.maxByOrNull { if (it.playbackState?.state == PlaybackState.STATE_PLAYING) 1 else 0 }
        if (best?.sessionToken != controller?.sessionToken) {
            controller?.unregisterCallback(cb)
            controller = best
            best?.registerCallback(cb)
        }
        show()
    }

    private fun show() {
        u.mediaAccess = MediaListener.granted(ctx)
        val c = controller
        val md = c?.metadata
        val local = md?.getString(MediaMetadata.METADATA_KEY_TITLE).orEmpty()
        val localPlaying = c?.playbackState?.state == PlaybackState.STATE_PLAYING
        val p = PhoneMusic.pulso
        val n = notif
        when {
            // Lo que está sonando gana; si nada suena, lo último de PulsoMusic/PulsoMedia
            p != null && p.playing -> pulso(p)
            local.isNotEmpty() && localPlaying -> local(md, true)
            n != null && n.playing -> phone(n)
            p != null && PhoneMusic.pulsoActive() -> pulso(p)
            local.isNotEmpty() -> local(md, false)
            n != null -> phone(n)
            else -> { source = ""; u.trackTitle = ""; u.trackArtist = ""; u.playing = false; u.trackApp = "" }
        }
    }

    private fun pulso(p: PhoneMusic.Now) {
        source = "pulso"; u.trackTitle = p.title; u.trackArtist = p.artist; u.playing = p.playing; u.trackApp = PhoneMusic.appName(p.from)
    }

    private fun local(md: MediaMetadata?, playing: Boolean) {
        source = "local"
        u.trackTitle = md?.getString(MediaMetadata.METADATA_KEY_TITLE).orEmpty()
        u.trackArtist = md?.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: md?.getString(MediaMetadata.METADATA_KEY_ALBUM).orEmpty()
        u.playing = playing
        u.trackApp = runCatching { ctx.packageManager.getApplicationLabel(ctx.packageManager.getApplicationInfo(controller!!.packageName, 0)).toString() }.getOrDefault("Reloj")
    }

    private fun phone(n: MediaNotif) {
        source = "notif"; u.trackTitle = n.title; u.trackArtist = n.artist; u.playing = n.playing; u.trackApp = n.app.ifEmpty { "Teléfono" }
    }

    fun command(cmd: String) {
        when (source) {
            "pulso" -> { PhoneMusic.command(ctx, cmd); if (cmd == "play") u.playing = !u.playing; return }
            "notif" -> if (notif?.act(cmd) == true) { if (cmd == "play") u.playing = !u.playing; return }
            "local" -> {
                val t = controller?.transportControls
                if (t != null) {
                    when (cmd) { "play" -> if (u.playing) t.pause() else t.play(); "next" -> t.skipToNext(); "prev" -> t.skipToPrevious() }
                    return
                }
            }
        }
        // Sin fuente conocida: PulsoMusic/PulsoMedia, y si no, tecla multimedia del reloj
        if (source.isEmpty()) PhoneMusic.command(ctx, cmd)
        val code = when (cmd) { "next" -> KeyEvent.KEYCODE_MEDIA_NEXT; "prev" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS; else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE }
        runCatching {
            audio?.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
            audio?.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        }
    }
}
