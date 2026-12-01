package cl.carlospnauto.ultra

import android.content.Context
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.media.AudioManager
import android.provider.Settings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import java.time.LocalDate

/** Pantallas de Pulso Ultra */
enum class U { FACE, QUICK, FLASH, APPS, NOTIF, CFG, DISPLAY, NET, SOUND, HEALTH, BATTERY, SYSTEM }

/** Módulos de abajo de la esfera (cambian con la rueda o el bisel) */
val MODULES = listOf("pulso" to "Pulso", "clima" to "Clima", "musica" to "Música", "brujula" to "Brújula")
val FACE_NAMES = linkedMapOf("modular" to "Táctica modular", "chrono" to "Analógica", "cyber" to "Cyber HUD", "retro" to "Retro LCD", Wall.FACE to "Del reloj")
val LEFT_ACTIONS = listOf("fstn" to "Pantalla FSTN", "modulo" to "Cambiar módulo", "linterna" to "Linterna", "pulso" to "Medir pulso")

class Notif(val key: String, val app: String, val title: String, val text: String, val time: Long, val intent: android.app.PendingIntent?)

class Weather(val temp: Int, val code: Int, val wind: Int, val humidity: Int, val place: String)

/** Estado de todo el sistema: ajustes guardados y datos en vivo */
class Ultra(private val ctx: Context) {
    private val p = ctx.getSharedPreferences("ultra", Context.MODE_PRIVATE)
    private val vibrator = ctx.getSystemService(Vibrator::class.java)
    private val audio = ctx.getSystemService(AudioManager::class.java)
    val context get() = ctx
    val is24 get() = android.text.format.DateFormat.is24HourFormat(ctx)

    var view by mutableStateOf(U.FACE)
    private val history = ArrayDeque<U>()

    // ===== Ajustes guardados =====
    var face by mutableStateOf(p.getString("esfera", "modular") ?: "modular")
    var module by mutableIntStateOf(p.getInt("modulo", 0))
    var autoBrightness by mutableStateOf(p.getBoolean("brillo_auto", true))
    var brightness by mutableIntStateOf(p.getInt("brillo", 90))
    var timeout by mutableIntStateOf(p.getInt("suspension", 30))
    var bigFont by mutableStateOf(p.getBoolean("letra_grande", false))
    var aod by mutableStateOf(p.getBoolean("aod", true))
    /** Bajo consumo: «hora» (solo la hora), «completa» (toda la esfera atenuada) o «fstn» (pantalla verde) */
    var aodStyle by mutableStateOf(p.getString("aod_estilo", "completa") ?: "completa")
    var vibration by mutableStateOf(p.getString("vibracion", "fuerte") ?: "fuerte")
    var sounds by mutableStateOf(p.getBoolean("sonidos", true))
    var leftAction by mutableStateOf(p.getString("boton", "fstn") ?: "fstn")
    var continuousHr by mutableStateOf(p.getBoolean("pulso_continuo", true))
    var highHrAlert by mutableStateOf(p.getBoolean("alerta_pulso", true))
    var stepGoal by mutableIntStateOf(p.getInt("meta", 10000))
    var sessionMin by mutableIntStateOf(p.getInt("sesion_min", 25))

    // ===== En vivo =====
    var battery by mutableIntStateOf(0)
    var charging by mutableStateOf(false)
    var heartRate by mutableIntStateOf(p.getInt("pulso", 0))
    var measuring by mutableStateOf(false)
    var steps by mutableIntStateOf(p.getInt("pasos_hoy", 0))
    var wifi by mutableStateOf(false)
    var bluetooth by mutableStateOf(false)
    var airplane by mutableStateOf(false)
    var gps by mutableStateOf(false)
    var nfc by mutableStateOf(false)
    var hasNfc by mutableStateOf(false)
    var dnd by mutableStateOf(false)
    var powerSave by mutableStateOf(false)
    var volume by mutableIntStateOf(0)
    var canWrite by mutableStateOf(false)
    var heading by mutableIntStateOf(-1)
    var altitude by mutableStateOf<Int?>(null)
    var compassAccuracy by mutableIntStateOf(3)
    var weather by mutableStateOf<Weather?>(null)
    var weatherNote by mutableStateOf("Buscando el clima…")

    // Música (lo que suena en el reloj o el teléfono)
    var trackTitle by mutableStateOf("")
    var trackArtist by mutableStateOf("")
    var playing by mutableStateOf(false)
    var mediaAccess by mutableStateOf(false)
    var trackApp by mutableStateOf("")
    var notifAccess by mutableStateOf(false)
    var notifHelp by mutableStateOf(false)
    var notifications by mutableStateOf<List<Notif>>(emptyList())

    // Sesión (temporizador del módulo de clima)
    var sessionLeft by mutableLongStateOf(p.getInt("sesion_min", 25) * 60_000L)
    var sessionRunning by mutableStateOf(false)
    private var sessionEnd = 0L

    var ambient by mutableStateOf(false)
    var ambientTick by mutableIntStateOf(0)
    var fstn by mutableStateOf(false)
    var booting by mutableStateOf("")
    var toast by mutableStateOf<Pair<String, Color>?>(null)
    var toastId by mutableIntStateOf(0)
    var lastTouch = SystemClock.uptimeMillis()
    var spin by mutableFloatStateOf(0f)

    // Lo hace la actividad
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
        gps = runCatching { ctx.getSystemService(android.location.LocationManager::class.java)?.isLocationEnabled == true }.getOrDefault(false)
        hasNfc = Sys.hasNfc(ctx)
        nfc = Sys.nfc(ctx)
        dnd = Sys.dnd(ctx)
        val ps = Sys.powerSave(ctx)
        if (ps != powerSave) { powerSave = ps; onDisplay() }
        volume = Sys.volume(ctx)
        canWrite = Settings.System.canWrite(ctx)
    }

    private fun save() {
        p.edit()
            .putString("esfera", face)
            .putInt("modulo", module)
            .putBoolean("brillo_auto", autoBrightness)
            .putInt("brillo", brightness)
            .putInt("suspension", timeout)
            .putBoolean("letra_grande", bigFont)
            .putBoolean("aod", aod)
            .putString("aod_estilo", aodStyle)
            .putString("vibracion", vibration)
            .putBoolean("sonidos", sounds)
            .putString("boton", leftAction)
            .putBoolean("pulso_continuo", continuousHr)
            .putBoolean("alerta_pulso", highHrAlert)
            .putInt("meta", stepGoal)
            .putInt("sesion_min", sessionMin)
            .apply()
    }

    fun reset() {
        face = "modular"; module = 0; autoBrightness = true; brightness = 90; timeout = 30; bigFont = false
        aod = true; aodStyle = "completa"; vibration = "fuerte"; sounds = true; leftAction = "fstn"
        continuousHr = true; highHrAlert = true; stepGoal = 10000; sessionMin = 25
        sessionRunning = false; sessionLeft = 25 * 60_000L
        save()
        onDisplay(); onHealth()
    }

    // ===== Respuesta háptica y sonora =====
    fun feedback(kind: String = "tap") {
        if (dnd) return
        if (vibration != "off") {
            val strong = vibration == "fuerte"
            val ms = when (kind) { "bezel" -> 6L; "toggle" -> 24L; "alert" -> 400L; else -> 16L }
            val amp = if (strong) 255 else 70
            runCatching {
                vibrator?.let { v -> v.vibrate(VibrationEffect.createOneShot(ms, if (v.hasAmplitudeControl()) amp else VibrationEffect.DEFAULT_AMPLITUDE)) }
            }
        }
        if (sounds && kind != "alert") runCatching { audio?.playSoundEffect(AudioManager.FX_KEY_CLICK, if (kind == "bezel") 0.25f else 0.5f) }
    }

    fun toast(msg: String, color: Color = Cyan400) {
        toast = msg to color
        toastId++
    }

    // ===== Navegación con historial =====
    fun navigate(v: U, record: Boolean = true) {
        fstn = false
        if (record && v != view) {
            history.addLast(view)
            if (history.size > 12) history.removeFirst()
        }
        if (v == U.FACE) history.clear()
        view = v
        feedback()
        lastTouch = SystemClock.uptimeMillis()
        onDisplay()
    }

    fun back() {
        if (fstn) { fstn = false; feedback(); return }
        val prev = history.removeLastOrNull()
        val leaving = view
        view = prev ?: U.FACE
        feedback()
        lastTouch = SystemClock.uptimeMillis()
        if (leaving == U.FLASH) onDisplay()
    }

    fun home() {
        history.clear()
        navigate(U.FACE, false)
    }

    /** Rueda o bisel: en la esfera cambia el módulo de abajo; en los menús desplaza la lista */
    fun rotate(px: Float) {
        lastTouch = SystemClock.uptimeMillis()
        if (fstn) { fstn = false; return }
        if (view == U.FACE) {
            spin += px
            if (spin > 70f) { spin = 0f; stepModule(1) }
            else if (spin < -70f) { spin = 0f; stepModule(-1) }
            return
        }
        rotary?.invoke(px)
    }

    fun stepModule(dir: Int) {
        module = (module + dir + MODULES.size) % MODULES.size
        save()
        feedback("bezel")
    }

    fun selectModule(i: Int) {
        module = i
        save()
        feedback("bezel")
    }

    // ===== Botón lateral programable =====
    fun leftButton() {
        when (leftAction) {
            "fstn" -> { fstn = !fstn; feedback("toggle") }
            "modulo" -> { if (view != U.FACE) home(); stepModule(1) }
            "linterna" -> if (view == U.FLASH) back() else navigate(U.FLASH)
            "pulso" -> { if (view != U.FACE) home(); module = 0; save(); measure() }
        }
    }

    fun measure() {
        feedback("toggle")
        toast("Midiendo pulso…", Rose400)
        onMeasure()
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

    private var lastAlert = 0L
    fun heart(v: Int) {
        heartRate = v
        p.edit().putInt("pulso", v).apply()
        if (highHrAlert && v > 120 && SystemClock.elapsedRealtime() - lastAlert > 10 * 60_000L) {
            lastAlert = SystemClock.elapsedRealtime()
            feedback("alert")
            toast("Pulso alto: $v BPM", Rose400)
        }
    }

    val calories get() = Math.round(steps * 0.042).toInt()

    // ===== Sesión (temporizador) =====
    fun toggleSession() {
        if (sessionRunning) {
            sessionLeft = (sessionEnd - SystemClock.elapsedRealtime()).coerceAtLeast(0)
            sessionRunning = false
        } else {
            if (sessionLeft <= 0) sessionLeft = sessionMin * 60_000L
            sessionEnd = SystemClock.elapsedRealtime() + sessionLeft
            sessionRunning = true
        }
        feedback("toggle")
    }

    fun resetSession() {
        sessionRunning = false
        sessionLeft = sessionMin * 60_000L
        feedback("toggle")
        toast("Sesión de $sessionMin min", Amber400)
    }

    fun changeSession(min: Int) {
        sessionMin = min.coerceIn(5, 120)
        save()
        if (!sessionRunning) sessionLeft = sessionMin * 60_000L
        feedback("bezel")
    }

    /** Lo llama la esfera cada segundo */
    fun tickSession() {
        if (!sessionRunning) return
        sessionLeft = (sessionEnd - SystemClock.elapsedRealtime()).coerceAtLeast(0)
        if (sessionLeft <= 0) {
            sessionRunning = false
            feedback("alert")
            toast("Sesión terminada", Amber400)
        }
    }

    // ===== Ajustes =====
    fun toggle(key: String) {
        feedback("toggle")
        when (key) {
            "wifi" -> { Sys.open(ctx, Settings.ACTION_WIFI_SETTINGS); toast("Ajustes de Wi-Fi") }
            "bluetooth" -> { Sys.open(ctx, Settings.ACTION_BLUETOOTH_SETTINGS); toast("Ajustes de Bluetooth") }
            "airplane" -> { Sys.open(ctx, Settings.ACTION_AIRPLANE_MODE_SETTINGS); toast("Modo avión", Amber400) }
            "gps" -> { Sys.open(ctx, Settings.ACTION_LOCATION_SOURCE_SETTINGS); toast("Ubicación / GPS", Emerald400) }
            "nfc" -> { Sys.open(ctx, Settings.ACTION_NFC_SETTINGS); toast("Ajustes de NFC", Purple400) }
            "power" -> { Sys.open(ctx, Settings.ACTION_BATTERY_SAVER_SETTINGS); toast("Ahorro de energía", Emerald400) }
            "dnd" -> {
                if (Sys.setDnd(ctx, !dnd)) {
                    dnd = !dnd
                    toast(if (dnd) "No molestar activado" else "No molestar desactivado", Purple400)
                } else {
                    toast("Permite «No molestar» a Pulso Ultra", Purple400)
                    Sys.open(ctx, Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS, "android.settings.ZEN_MODE_SETTINGS")
                }
            }
            "aod" -> { aod = !aod; toast(if (aod) "Siempre activa encendida" else "Siempre activa apagada", Amber400) }
            "sounds" -> { sounds = !sounds; toast(if (sounds) "Sonidos al tocar" else "Sin sonidos", Purple400) }
            "hr" -> { continuousHr = !continuousHr; onHealth(); toast(if (continuousHr) "Pulso continuo" else "Pulso manual", Rose400) }
            "alerta" -> { highHrAlert = !highHrAlert; toast(if (highHrAlert) "Alerta sobre 120 BPM" else "Alerta desactivada", Rose400) }
        }
        save()
    }

    fun changeFace(f: String) {
        face = f
        save()
        feedback("toggle")
        toast("Esfera: ${FACE_NAMES[f]}")
    }

    fun cycleFace() {
        val keys = FACE_NAMES.keys.toList()
        changeFace(keys[(keys.indexOf(face) + 1) % keys.size])
    }

    fun changeAutoBrightness(on: Boolean) {
        autoBrightness = on
        save(); onDisplay()
        if (on && canWrite) Sys.setAutoBrightness(ctx)
        feedback("toggle")
    }

    fun changeBrightness(v: Int) {
        brightness = v.coerceIn(15, 100)
        autoBrightness = false
        save(); onDisplay()
        if (canWrite) Sys.setBrightness(ctx, brightness)
        feedback("bezel")
    }

    fun changeTimeout(sec: Int) {
        timeout = sec
        save()
        if (canWrite) Sys.setTimeout(ctx, sec)
        feedback("toggle")
        toast("Suspensión: ${sec}s")
    }

    fun changeFont(big: Boolean) { bigFont = big; save(); feedback("toggle") }

    fun changeAodStyle(s: String) {
        aodStyle = s
        save()
        feedback("toggle")
        toast(when (s) { "hora" -> "Bajo consumo: solo la hora"; "fstn" -> "Bajo consumo: pantalla FSTN"; else -> "Bajo consumo: esfera completa" }, Amber400)
    }

    fun changeVolume(v: Int) {
        Sys.setVolume(ctx, v.coerceIn(0, 100))
        volume = Sys.volume(ctx)
        feedback("bezel")
    }

    fun changeVibration(v: String) {
        vibration = v
        save()
        feedback("toggle")
        toast("Vibración: ${v.uppercase()}", Purple400)
    }

    fun changeLeftAction(a: String) {
        leftAction = a
        save()
        feedback("toggle")
        toast("Botón: ${LEFT_ACTIONS.first { it.first == a }.second}", Amber400)
    }

    fun changeGoal(v: Int) { stepGoal = v.coerceIn(1000, 50000); save(); feedback("bezel") }

    fun askWrite() {
        toast("Permite cambiar ajustes del sistema", Amber400)
        Sys.open(ctx, Settings.ACTION_MANAGE_WRITE_SETTINGS + "|package:" + ctx.packageName)
    }

    fun askMedia() = askNotifications()

    /** Acceso a notificaciones (para verlas y ver la música de otras apps) */
    fun askNotifications() {
        feedback()
        if (MediaListener.ask(ctx)) { toast("Activa Pulso Ultra en la lista", Indigo300); notifHelp = false }
        else { notifHelp = true; if (view != U.NOTIF) navigate(U.NOTIF) }
    }

    fun openNotif(n: Notif) {
        feedback()
        if (n.intent == null || runCatching { n.intent.send() }.isFailure) toast("No se pudo abrir", Rose400)
        runCatching { MediaListener.instance?.cancelNotification(n.key) }
    }

    fun clearNotifications() {
        feedback("toggle")
        runCatching { MediaListener.instance?.cancelAllNotifications() }
        notifications = emptyList()
    }
}
