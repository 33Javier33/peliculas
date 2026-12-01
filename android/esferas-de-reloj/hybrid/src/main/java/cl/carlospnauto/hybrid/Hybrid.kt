package cl.carlospnauto.hybrid

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import java.time.LocalDate

/** Pantallas de Pulso Hybrid */
enum class H {
    FACE, DRAWER, ALLAPPS, QUICK, NOTIF, T_HEALTH, T_HEART, T_WEATHER, T_MEDIA, T_AGENDA, T_BATTERY,
    SETTINGS, DISPLAY, CONN, SOUND, HEALTH, BATTERY, ABOUT, STOPWATCH, COMPASS, FLASH,
}

/** Deslizar a los lados o girar el bisel en la esfera: notificaciones ← esfera → mosaicos */
val FLOW = listOf(H.NOTIF, H.FACE, H.T_MEDIA, H.T_HEALTH, H.T_HEART, H.T_WEATHER, H.T_AGENDA, H.T_BATTERY)

/** Las 6 esferas analógicas con hora digital */
val FACES = linkedMapOf(
    "chrono" to "Cronógrafo clásico",
    "aviator" to "Aviador GMT",
    "diver" to "Buceo 300M",
    "skeleton" to "Esqueleto tourbillon",
    "bauhaus" to "Bauhaus minimalista",
    "tactical" to "Táctico ana-digi",
    Wall.FACE to "Esfera del reloj",
)

class Weather(val temp: Int, val code: Int, val wind: Int, val humidity: Int, val place: String, val max: Int, val min: Int)

class Notif(val key: String, val app: String, val title: String, val text: String, val time: Long, val intent: PendingIntent?)

/** Estado de todo el sistema: ajustes guardados y datos en vivo */
class Hybrid(private val ctx: Context) {
    private val p = ctx.getSharedPreferences("hybrid", Context.MODE_PRIVATE)
    private val vibrator = ctx.getSystemService(Vibrator::class.java)
    private val audio = ctx.getSystemService(AudioManager::class.java)
    val context get() = ctx
    val is24 get() = android.text.format.DateFormat.is24HourFormat(ctx)

    var view by mutableStateOf(H.FACE)
    private val history = ArrayDeque<H>()

    // ===== Ajustes guardados =====
    var face by mutableStateOf(p.getString("esfera", "chrono") ?: "chrono")
    var grid by mutableStateOf(p.getBoolean("cuadricula", true))
    var autoBrightness by mutableStateOf(p.getBoolean("brillo_auto", true))
    var brightness by mutableIntStateOf(p.getInt("brillo", 95))
    var timeout by mutableIntStateOf(p.getInt("suspension", 30))
    var aod by mutableStateOf(p.getBoolean("aod", true))
    var aodFull by mutableStateOf(p.getBoolean("aod_completa", false))
    var sounds by mutableStateOf(p.getBoolean("sonidos", true))
    var continuousHr by mutableStateOf(p.getBoolean("pulso_continuo", true))
    var stepGoal by mutableIntStateOf(p.getInt("meta", 10000))
    var smooth by mutableStateOf(p.getBoolean("suave", true))

    // ===== En vivo =====
    var quickPage by mutableIntStateOf(0)
    var battery by mutableIntStateOf(0)
    var charging by mutableStateOf(false)
    var heartRate by mutableIntStateOf(p.getInt("pulso", 0))
    var measuring by mutableStateOf(false)
    var steps by mutableIntStateOf(p.getInt("pasos_hoy", 0))
    var wifi by mutableStateOf(false)
    var bluetooth by mutableStateOf(false)
    var airplane by mutableStateOf(false)
    var nfc by mutableStateOf(false)
    var hasNfc by mutableStateOf(false)
    var dnd by mutableStateOf(false)
    var powerSave by mutableStateOf(false)
    var volume by mutableIntStateOf(0)
    var ringer by mutableIntStateOf(AudioManager.RINGER_MODE_NORMAL)
    var canWrite by mutableStateOf(false)
    var heading by mutableIntStateOf(-1)
    var altitude by mutableStateOf<Int?>(null)
    var compassAccuracy by mutableIntStateOf(3)
    var weather by mutableStateOf<Weather?>(null)
    var weatherNote by mutableStateOf("Buscando el clima…")
    var trackTitle by mutableStateOf("")
    var trackArtist by mutableStateOf("")
    var playing by mutableStateOf(false)
    var mediaAccess by mutableStateOf(false)
    /** De qué app es lo que suena (PulsoMusic, PulsoMedia, Spotify…) */
    var trackApp by mutableStateOf("")
    /** Este reloj no tiene la pantalla para dar el acceso a notificaciones: se muestra cómo darlo */
    var notifHelp by mutableStateOf(false)
    var nextAlarm by mutableStateOf("")
    var nextEvent by mutableStateOf("")
    var nextEventTime by mutableStateOf("")
    var notifAccess by mutableStateOf(false)
    var notifications by mutableStateOf<List<Notif>>(emptyList())

    // Cronómetro
    var swRunning by mutableStateOf(false)
    var swBase by mutableLongStateOf(0L)
    var swAccum by mutableLongStateOf(0L)

    var ambient by mutableStateOf(false)
    var ambientTick by mutableIntStateOf(0)
    var booting by mutableStateOf(false)
    var toast by mutableStateOf<String?>(null)
    var toastId by mutableIntStateOf(0)
    var lastTouch = SystemClock.uptimeMillis()
    var spin by mutableFloatStateOf(0f)

    var onDisplay: () -> Unit = {}
    var onHealth: () -> Unit = {}
    var onMeasure: () -> Unit = {}
    var onMedia: (String) -> Unit = {}
    var rotary: ((Float) -> Unit)? = null

    fun refresh() {
        battery = Sys.battery(ctx)
        charging = Sys.charging(ctx)
        wifi = Sys.wifi(ctx)
        bluetooth = Sys.bluetooth(ctx)
        airplane = Sys.airplane(ctx)
        hasNfc = Sys.hasNfc(ctx)
        nfc = Sys.nfc(ctx)
        dnd = Sys.dnd(ctx)
        val ps = Sys.powerSave(ctx)
        if (ps != powerSave) { powerSave = ps; onDisplay() }
        volume = Sys.volume(ctx)
        ringer = audio?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
        canWrite = Settings.System.canWrite(ctx)
    }

    private fun save() {
        p.edit()
            .putString("esfera", face)
            .putBoolean("cuadricula", grid)
            .putBoolean("brillo_auto", autoBrightness)
            .putInt("brillo", brightness)
            .putInt("suspension", timeout)
            .putBoolean("aod", aod)
            .putBoolean("aod_completa", aodFull)
            .putBoolean("sonidos", sounds)
            .putBoolean("pulso_continuo", continuousHr)
            .putInt("meta", stepGoal)
            .putBoolean("suave", smooth)
            .apply()
    }

    fun reset() {
        face = "chrono"; grid = true; autoBrightness = true; brightness = 95; timeout = 30; aod = true; aodFull = false
        sounds = true; continuousHr = true; stepGoal = 10000; smooth = true
        save()
        onDisplay(); onHealth()
    }

    fun feedback(kind: String = "tap") {
        if (dnd || ringer == AudioManager.RINGER_MODE_SILENT) return
        runCatching {
            val ms = when (kind) { "bezel" -> 6L; "toggle" -> 24L; else -> 14L }
            vibrator?.let { v -> v.vibrate(VibrationEffect.createOneShot(ms, if (v.hasAmplitudeControl()) 180 else VibrationEffect.DEFAULT_AMPLITUDE)) }
        }
        if (sounds && ringer == AudioManager.RINGER_MODE_NORMAL) runCatching { audio?.playSoundEffect(AudioManager.FX_KEY_CLICK, if (kind == "bezel") 0.25f else 0.5f) }
    }

    fun toast(msg: String) { toast = msg; toastId++ }

    // ===== Navegación con historial =====
    fun navigate(v: H, record: Boolean = true) {
        if (record && v != view && v !in FLOW) {
            history.addLast(view)
            if (history.size > 12) history.removeFirst()
        }
        if (v == H.FACE) history.clear()
        view = v
        feedback()
        lastTouch = SystemClock.uptimeMillis()
        onDisplay()
    }

    fun back() {
        val prev = history.removeLastOrNull()
        view = prev ?: H.FACE
        feedback()
        lastTouch = SystemClock.uptimeMillis()
        onDisplay()
    }

    fun home() { history.clear(); navigate(H.FACE, false) }

    /** Moverse por esfera, notificaciones y mosaicos (deslizar o bisel) */
    fun flow(dir: Int) {
        val i = FLOW.indexOf(view)
        if (i < 0) return
        val n = (i + dir).coerceIn(0, FLOW.size - 1)
        if (n != i) { view = FLOW[n]; feedback("bezel") }
    }

    /** Bisel o rueda: en la esfera y los mosaicos cambia de pantalla; en las listas desplaza */
    fun rotate(px: Float) {
        lastTouch = SystemClock.uptimeMillis()
        if (view in FLOW) {
            spin += px
            if (spin > 80f) { spin = 0f; flow(1) } else if (spin < -80f) { spin = 0f; flow(-1) }
            return
        }
        rotary?.invoke(px)
    }

    fun changeFace(f: String) { face = f; save(); feedback("toggle"); toast(FACES[f] ?: "") }

    fun cycleFace(dir: Int = 1) {
        val keys = FACES.keys.toList()
        changeFace(keys[(keys.indexOf(face) + dir + keys.size) % keys.size])
    }

    // ===== Datos =====
    fun stepCounter(total: Long) {
        val today = LocalDate.now().toString()
        var base = p.getLong("pasos_base", -1)
        if (p.getString("pasos_dia", "") != today || base < 0 || total < base) {
            val before = if (p.getString("pasos_dia", "") == today) p.getInt("pasos_hoy", 0) else 0
            base = total - before
            p.edit().putString("pasos_dia", today).putLong("pasos_base", base).apply()
        }
        steps = (total - base).toInt().coerceAtLeast(0)
        p.edit().putInt("pasos_hoy", steps).apply()
    }

    fun heart(v: Int) { heartRate = v; p.edit().putInt("pulso", v).apply() }

    fun measure() { feedback("toggle"); toast("Midiendo pulso…"); onMeasure() }

    val calories get() = Math.round(steps * 0.042).toInt()
    val km get() = steps * 0.00075

    // ===== Cronómetro =====
    val swElapsed get() = swAccum + if (swRunning) SystemClock.elapsedRealtime() - swBase else 0L

    fun toggleStopwatch() {
        if (swRunning) { swAccum += SystemClock.elapsedRealtime() - swBase; swRunning = false }
        else { swBase = SystemClock.elapsedRealtime(); swRunning = true }
        feedback("toggle")
    }

    fun resetStopwatch() { swRunning = false; swAccum = 0; feedback() }

    // ===== Notificaciones =====
    fun openNotif(n: Notif) {
        feedback()
        if (n.intent == null || runCatching { n.intent.send() }.isFailure) toast("No se pudo abrir")
        runCatching { MediaListener.instance?.cancelNotification(n.key) }
    }

    fun clearNotifications() {
        feedback("toggle")
        runCatching { MediaListener.instance?.cancelAllNotifications() }
        notifications = emptyList()
    }

    fun askNotifications() {
        feedback()
        if (MediaListener.ask(ctx)) { toast("Activa la app en la lista"); notifHelp = false }
        else { notifHelp = true; if (view != H.NOTIF) navigate(H.NOTIF) }
    }

    // ===== Ajustes =====
    fun toggle(key: String) {
        feedback("toggle")
        when (key) {
            "wifi" -> { Sys.open(ctx, Settings.ACTION_WIFI_SETTINGS); toast("Ajustes de Wi-Fi") }
            "bluetooth" -> { Sys.open(ctx, Settings.ACTION_BLUETOOTH_SETTINGS); toast("Ajustes de Bluetooth") }
            "airplane" -> { Sys.open(ctx, Settings.ACTION_AIRPLANE_MODE_SETTINGS); toast("Modo avión") }
            "nfc" -> { Sys.open(ctx, Settings.ACTION_NFC_SETTINGS); toast("NFC y pagos") }
            "power" -> { Sys.open(ctx, Settings.ACTION_BATTERY_SAVER_SETTINGS); toast("Ahorro de energía") }
            "dnd" -> {
                if (Sys.setDnd(ctx, !dnd)) { dnd = !dnd; toast(if (dnd) "No molestar activado" else "No molestar desactivado") }
                else { toast("Permite «No molestar» a Pulso Hybrid"); Sys.open(ctx, Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS) }
            }
            "aod" -> { aod = !aod; toast(if (aod) "Siempre activa encendida" else "Siempre activa apagada") }
            "aodFull" -> { aodFull = !aodFull; toast(if (aodFull) "Bajo consumo: esfera completa" else "Bajo consumo: esfera simple") }
            "sounds" -> { sounds = !sounds; toast(if (sounds) "Sonidos al tocar" else "Sin sonidos al tocar") }
            "hr" -> { continuousHr = !continuousHr; onHealth(); toast(if (continuousHr) "Pulso continuo" else "Pulso manual") }
            "smooth" -> { smooth = !smooth; toast(if (smooth) "Segundero suave" else "Segundero por segundos") }
            "grid" -> { grid = !grid }
        }
        save()
    }

    /** Sonido → vibrar → silencio (silencio necesita el permiso de No molestar) */
    fun cycleSound() = changeSound(
        when (ringer) { AudioManager.RINGER_MODE_NORMAL -> AudioManager.RINGER_MODE_VIBRATE; AudioManager.RINGER_MODE_VIBRATE -> AudioManager.RINGER_MODE_SILENT; else -> AudioManager.RINGER_MODE_NORMAL },
    )

    fun changeSound(mode: Int) {
        val ok = runCatching { audio?.ringerMode = mode }.isSuccess
        refresh()
        if (!ok || ringer != mode) {
            toast("Permite «No molestar» para el silencio")
            Sys.open(ctx, Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
        } else toast(when (mode) { AudioManager.RINGER_MODE_NORMAL -> "Modo: sonido"; AudioManager.RINGER_MODE_VIBRATE -> "Modo: vibrar"; else -> "Modo: silencio" })
        feedback("toggle")
    }

    fun changeAutoBrightness(on: Boolean) {
        autoBrightness = on; save(); onDisplay()
        if (on && canWrite) Sys.setAutoBrightness(ctx)
        feedback("toggle")
    }

    fun changeBrightness(v: Int) {
        brightness = v.coerceIn(15, 100); autoBrightness = false; save(); onDisplay()
        if (canWrite) Sys.setBrightness(ctx, brightness)
        feedback("bezel")
    }

    fun changeTimeout(sec: Int) {
        timeout = sec; save()
        if (canWrite) Sys.setTimeout(ctx, sec)
        feedback("toggle"); toast("Suspensión: ${sec}s")
    }

    fun changeVolume(v: Int) { Sys.setVolume(ctx, v.coerceIn(0, 100)); volume = Sys.volume(ctx); feedback("bezel") }

    fun changeGoal(v: Int) { stepGoal = v; save(); feedback("toggle"); toast("Meta: %,d pasos".format(v)) }

    fun askWrite() {
        toast("Permite cambiar ajustes del sistema")
        Sys.open(ctx, Settings.ACTION_MANAGE_WRITE_SETTINGS + "|package:" + ctx.packageName)
    }

    /** Abre un ajuste del sistema del reloj */
    fun system(action: String) { feedback(); Sys.open(ctx, action) }

    /** Abre una app del reloj que coincida (por nombre o paquete); si no hay, hace lo de reserva */
    fun openApp(keys: List<String>, fallback: () -> Unit) {
        feedback()
        val pm = ctx.packageManager
        val i = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        @Suppress("DEPRECATION")
        val hit = pm.queryIntentActivities(i, 0).firstOrNull { r ->
            val label = r.loadLabel(pm).toString().lowercase()
            val pkg = r.activityInfo.packageName.lowercase()
            keys.any { k -> label.contains(k) || pkg.contains(k) }
        }
        if (hit != null) {
            runCatching {
                ctx.startActivity(
                    Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                        .setClassName(hit.activityInfo.packageName, hit.activityInfo.name)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED),
                )
            }.onFailure { fallback() }
        } else fallback()
    }
}

val Accent = Color(0xFF0381FE)
