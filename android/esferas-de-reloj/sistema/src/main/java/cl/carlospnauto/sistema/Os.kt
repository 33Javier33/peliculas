package cl.carlospnauto.sistema

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.net.wifi.WifiManager
import android.nfc.NfcAdapter
import android.os.BatteryManager
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.toBitmap
import java.time.LocalDate
import java.time.LocalTime

/** Pantallas de Pulso OS */
enum class V { FACE, MENU, QUICK, NOTIF, SETTINGS, DISPLAY, CONN, SOUND, FACES, HEALTH, BATTERY, SYSTEM, HEART, ACTIVITY, APPS }

/** A dónde vuelve cada pantalla (deslizar a la derecha o botón atrás) */
fun parentOf(v: V) = when (v) {
    V.FACE, V.MENU, V.QUICK, V.NOTIF -> V.FACE
    V.SETTINGS, V.HEART, V.ACTIVITY, V.APPS -> V.MENU
    else -> V.SETTINGS
}

class Notif(val key: String, val app: String, val title: String, val text: String, val time: Long, val intent: android.app.PendingIntent?)

/** Estado de todo el sistema: ajustes guardados y datos en vivo del reloj */
class Os(private val ctx: Context) {
    private val p = ctx.getSharedPreferences("os", Context.MODE_PRIVATE)
    private val vibrator = ctx.getSystemService(Vibrator::class.java)
    private val audio = ctx.getSystemService(AudioManager::class.java)

    var view by mutableStateOf(V.FACE)

    // ===== Ajustes guardados =====
    var autoBrightness by mutableStateOf(p.getBoolean("brillo_auto", true))
    var brightness by mutableIntStateOf(p.getInt("brillo", 85))
    var timeout by mutableIntStateOf(p.getInt("suspension", 30))
    var aod by mutableStateOf(p.getBoolean("aod", true))
    /** Bajo consumo: solo la hora o la esfera completa atenuada (segundos en 00) */
    var aodFull by mutableStateOf(p.getBoolean("aod_completa", false))
    var vibration by mutableStateOf(p.getString("vibracion", "media") ?: "media")
    var sounds by mutableStateOf(p.getBoolean("sonidos", true))
    var face by mutableStateOf(p.getString("esfera", "sport") ?: "sport")
    var continuousHr by mutableStateOf(p.getBoolean("pulso_continuo", true))
    var sedentary by mutableStateOf(p.getBoolean("sedentario", true))
    var stepGoal by mutableIntStateOf(p.getInt("meta", 10000))

    // ===== En vivo =====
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
    var canWrite by mutableStateOf(false)
    var ambient by mutableStateOf(false)
    var ambientTick by mutableIntStateOf(0)
    var preview by mutableStateOf(false)
    var booting by mutableStateOf(false)
    var toast by mutableStateOf<Pair<String, Color>?>(null)
    var toastId by mutableIntStateOf(0)
    var notifAccess by mutableStateOf(false)
    var notifHelp by mutableStateOf(false)
    var notifications by mutableStateOf<List<Notif>>(emptyList())
    var lastTouch = SystemClock.uptimeMillis()
    val is24 get() = android.text.format.DateFormat.is24HourFormat(ctx)
    val context get() = ctx

    /** Brillo, ritmo y demás: los aplica la actividad */
    var onDisplay: () -> Unit = {}
    var onHealth: () -> Unit = {}
    var onMeasure: () -> Unit = {}
    /** Rueda o bisel: lo que hace en la pantalla abierta (desplazar la lista) */
    var rotary: ((Float) -> Unit)? = null
    private var spin = 0f

    /** Rueda o bisel girado: en la esfera abre las apps (abajo) o el centro de control (arriba) */
    fun rotate(px: Float) {
        if (preview) { preview = false; return }
        lastTouch = SystemClock.uptimeMillis()
        if (view == V.FACE) {
            spin += px
            if (spin > 90f) { spin = 0f; navigate(V.MENU) }
            else if (spin < -90f) { spin = 0f; navigate(V.QUICK) }
            return
        }
        spin = 0f
        rotary?.invoke(px)
    }

    fun changeAodFull(full: Boolean) {
        aodFull = full
        save()
        feedback("toggle")
        toast(if (full) "Bajo consumo: esfera completa" else "Bajo consumo: esfera simple", Amber400)
    }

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
        canWrite = Settings.System.canWrite(ctx)
    }

    private fun save() {
        p.edit()
            .putBoolean("brillo_auto", autoBrightness)
            .putInt("brillo", brightness)
            .putInt("suspension", timeout)
            .putBoolean("aod", aod)
            .putBoolean("aod_completa", aodFull)
            .putString("vibracion", vibration)
            .putBoolean("sonidos", sounds)
            .putString("esfera", face)
            .putBoolean("pulso_continuo", continuousHr)
            .putBoolean("sedentario", sedentary)
            .putInt("meta", stepGoal)
            .apply()
    }

    /** Restaurar ajustes: deja todo como recién instalado (los pasos de hoy se mantienen) */
    fun reset() {
        autoBrightness = true; brightness = 85; timeout = 30; aod = true; aodFull = false; vibration = "media"; sounds = true
        face = "sport"; continuousHr = true; sedentary = true; stepGoal = 10000
        save()
        Sedentary.schedule(ctx, true)
        onDisplay(); onHealth()
    }

    // ===== Respuesta al tocar: vibración y un clic suave =====
    fun feedback(kind: String = "tap") {
        if (dnd) return
        if (vibration != "apagada") {
            val amp = when (vibration) { "suave" -> 50; "fuerte" -> 255; else -> 140 }
            val ms = when (kind) { "crown" -> 8L; "toggle" -> 26L; else -> 18L }
            runCatching {
                vibrator?.let { v -> v.vibrate(VibrationEffect.createOneShot(ms, if (v.hasAmplitudeControl()) amp else VibrationEffect.DEFAULT_AMPLITUDE)) }
            }
        }
        if (sounds) runCatching { audio?.playSoundEffect(AudioManager.FX_KEY_CLICK, 0.5f) }
    }

    fun toast(msg: String, color: Color = Blue400) {
        toast = msg to color
        toastId++
    }

    fun navigate(v: V) {
        feedback()
        view = v
        lastTouch = SystemClock.uptimeMillis()
    }

    fun back() = navigate(parentOf(view))

    // ===== Pasos del día (el sensor cuenta desde que se encendió el reloj) =====
    fun stepCounter(total: Long) {
        val today = LocalDate.now().toString()
        var base = p.getLong("pasos_base", -1)
        if (p.getString("pasos_dia", "") != today || base < 0 || total < base) {
            // Día nuevo o reloj reiniciado: si es el mismo día se suma lo que ya llevaba
            val before = if (p.getString("pasos_dia", "") == today) p.getInt("pasos_hoy", 0) else 0
            base = total - before
            p.edit().putString("pasos_dia", today).putLong("pasos_base", base).apply()
        }
        steps = (total - base).toInt().coerceAtLeast(0)
        p.edit().putInt("pasos_hoy", steps).apply()
    }

    fun heart(v: Int) {
        heartRate = v
        p.edit().putInt("pulso", v).apply()
    }

    // ===== Ajustes =====
    fun toggle(key: String) {
        feedback("toggle")
        when (key) {
            "wifi" -> { Sys.open(ctx, Settings.ACTION_WIFI_SETTINGS); toast("Ajustes de Wi-Fi") }
            "bluetooth" -> { Sys.open(ctx, Settings.ACTION_BLUETOOTH_SETTINGS); toast("Ajustes de Bluetooth") }
            "airplane" -> { Sys.open(ctx, Settings.ACTION_AIRPLANE_MODE_SETTINGS); toast("Modo avión", Amber400) }
            "nfc" -> { Sys.open(ctx, Settings.ACTION_NFC_SETTINGS); toast("Ajustes de NFC", Emerald400) }
            "power" -> { Sys.open(ctx, Settings.ACTION_BATTERY_SAVER_SETTINGS); toast("Ahorro de energía", Emerald400) }
            "dnd" -> {
                if (Sys.setDnd(ctx, !dnd)) {
                    dnd = !dnd
                    toast(if (dnd) "No molestar activado" else "No molestar desactivado", Purple400)
                } else {
                    toast("Permite «No molestar» a Pulso OS", Purple400)
                    Sys.open(ctx, Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS, "android.settings.ZEN_MODE_SETTINGS")
                }
            }
            "aod" -> { aod = !aod; toast(if (aod) "Siempre activa encendida" else "Siempre activa apagada", Amber400) }
            "sounds" -> { sounds = !sounds; toast(if (sounds) "Sonidos al tocar" else "Sin sonidos al tocar", Rose400) }
            "hr" -> { continuousHr = !continuousHr; onHealth(); toast(if (continuousHr) "Pulso continuo" else "Pulso manual", Rose400) }
            "sedentary" -> {
                sedentary = !sedentary
                Sedentary.schedule(ctx, sedentary)
                toast(if (sedentary) "Aviso cada hora sin moverte" else "Aviso desactivado", Amber400)
            }
        }
        save()
    }

    fun changeAutoBrightness(on: Boolean) {
        autoBrightness = on
        save(); onDisplay()
        if (on && canWrite) Sys.setAutoBrightness(ctx)
    }

    fun changeBrightness(v: Int) {
        brightness = v.coerceIn(15, 100)
        autoBrightness = false
        save(); onDisplay()
        if (canWrite) Sys.setBrightness(ctx, brightness)
        feedback("crown")
    }

    fun changeTimeout(sec: Int) {
        timeout = sec
        save()
        if (canWrite) Sys.setTimeout(ctx, sec)
        feedback("toggle")
        toast("Suspensión en ${sec}s")
    }

    fun changeVolume(v: Int) {
        Sys.setVolume(ctx, v.coerceIn(0, 100))
        volume = Sys.volume(ctx)
        feedback("crown")
    }

    fun changeVibration(v: String) {
        vibration = v
        save()
        feedback("toggle")
        toast("Vibración: ${v.uppercase()}", Rose400)
    }

    fun changeFace(f: String) {
        face = f
        save()
        feedback("toggle")
        toast("Esfera actualizada")
    }

    fun setGoal(v: Int) {
        stepGoal = v.coerceIn(1000, 50000)
        save()
        feedback("crown")
    }

    /** Acceso a notificaciones */
    fun askNotifications() {
        feedback()
        if (MediaListener.ask(ctx)) { toast("Activa Pulso OS en la lista"); notifHelp = false }
        else { notifHelp = true; if (view != V.NOTIF) navigate(V.NOTIF) }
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

    /** Carga las notificaciones del reloj */
    fun loadNotifications() {
        notifAccess = MediaListener.granted(ctx)
        val pm = ctx.packageManager
        notifications = MediaListener.all()
            .filter { it.isClearable && it.notification.flags and android.app.Notification.FLAG_GROUP_SUMMARY == 0 && it.packageName != ctx.packageName }
            .sortedByDescending { it.postTime }
            .take(30)
            .map { sbn ->
                val ex = sbn.notification.extras
                Notif(
                    sbn.key,
                    runCatching { pm.getApplicationLabel(pm.getApplicationInfo(sbn.packageName, 0)).toString() }.getOrDefault(sbn.packageName),
                    ex.getCharSequence(android.app.Notification.EXTRA_TITLE)?.toString() ?: "",
                    (ex.getCharSequence(android.app.Notification.EXTRA_BIG_TEXT) ?: ex.getCharSequence(android.app.Notification.EXTRA_TEXT))?.toString() ?: "",
                    sbn.postTime,
                    sbn.notification.contentIntent,
                )
            }
    }

    fun askWrite() {
        toast("Permite cambiar ajustes del sistema", Amber400)
        Sys.open(ctx, Settings.ACTION_MANAGE_WRITE_SETTINGS + "|package:" + ctx.packageName)
    }
}

/** Lo que se lee o cambia del reloj de verdad */
object Sys {
    fun battery(c: Context) = runCatching {
        c.getSystemService(BatteryManager::class.java)?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: 0
    }.getOrDefault(0)

    fun charging(c: Context) = runCatching { c.getSystemService(BatteryManager::class.java)?.isCharging == true }.getOrDefault(false)

    @Suppress("DEPRECATION")
    fun wifi(c: Context) = runCatching { c.applicationContext.getSystemService(WifiManager::class.java)?.isWifiEnabled == true }.getOrDefault(false)

    fun bluetooth(c: Context) = runCatching { c.getSystemService(BluetoothManager::class.java)?.adapter?.isEnabled == true }.getOrDefault(false)

    fun airplane(c: Context) = Settings.Global.getInt(c.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) == 1

    fun hasNfc(c: Context) = runCatching { NfcAdapter.getDefaultAdapter(c) != null }.getOrDefault(false)
    fun nfc(c: Context) = runCatching { NfcAdapter.getDefaultAdapter(c)?.isEnabled == true }.getOrDefault(false)

    fun powerSave(c: Context) = c.getSystemService(PowerManager::class.java)?.isPowerSaveMode == true

    fun dnd(c: Context): Boolean {
        val f = c.getSystemService(NotificationManager::class.java)?.currentInterruptionFilter ?: return false
        return f != NotificationManager.INTERRUPTION_FILTER_ALL && f != NotificationManager.INTERRUPTION_FILTER_UNKNOWN
    }

    fun setDnd(c: Context, on: Boolean): Boolean {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return false
        if (!nm.isNotificationPolicyAccessGranted) return false
        return runCatching {
            nm.setInterruptionFilter(if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL)
        }.isSuccess
    }

    fun volume(c: Context): Int {
        val am = c.getSystemService(AudioManager::class.java) ?: return 0
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        return am.getStreamVolume(AudioManager.STREAM_MUSIC) * 100 / max
    }

    fun setVolume(c: Context, pct: Int) {
        val am = c.getSystemService(AudioManager::class.java) ?: return
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        runCatching { am.setStreamVolume(AudioManager.STREAM_MUSIC, Math.round(pct / 100f * max), 0) }
    }

    fun setBrightness(c: Context, pct: Int) = runCatching {
        Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
        Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS, (pct * 255 / 100).coerceIn(10, 255))
    }

    fun setAutoBrightness(c: Context) = runCatching {
        Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC)
    }

    fun setTimeout(c: Context, sec: Int) = runCatching {
        Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, sec * 1000)
    }

    /** GB usados y totales */
    fun storage(): Pair<Double, Double> = runCatching {
        val s = StatFs(Environment.getDataDirectory().path)
        val gb = 1024.0 * 1024 * 1024
        (s.totalBytes - s.availableBytes) / gb to s.totalBytes / gb
    }.getOrDefault(0.0 to 0.0)

    /**
     * Abre la primera pantalla del sistema que exista. «acción|package:x» lleva datos.
     * Si ninguna existe en este reloj, abre los ajustes generales.
     */
    fun open(c: Context, vararg actions: String) {
        for (a in actions.toList() + Settings.ACTION_SETTINGS) {
            val parts = a.split("|", limit = 2)
            val i = Intent(parts[0]).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (parts.size > 1) i.data = Uri.parse(parts[1])
            if (runCatching { c.startActivity(i) }.isSuccess) return
        }
    }

    fun granted(c: Context, perm: String) = ContextCompat.checkSelfPermission(c, perm) == PackageManager.PERMISSION_GRANTED
}

/** Una app del reloj para «Todas las apps» */
class AppEntry(val label: String, val pkg: String, val cls: String, val icon: ImageBitmap?)

object Apps {
    const val MUSIC = "cl.carlospnauto.music"
    const val MEDIA = "cl.carlospnauto.app"

    @Suppress("DEPRECATION")
    fun load(c: Context): List<AppEntry> {
        val pm = c.packageManager
        val i = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return pm.queryIntentActivities(i, 0)
            .filter { it.activityInfo.packageName != c.packageName }
            .map { r ->
                AppEntry(
                    r.loadLabel(pm).toString(),
                    r.activityInfo.packageName,
                    r.activityInfo.name,
                    runCatching { r.loadIcon(pm).toBitmap(72, 72).asImageBitmap() }.getOrNull(),
                )
            }
            .sortedBy { it.label.lowercase() }
    }

    fun launch(c: Context, a: AppEntry) = runCatching {
        c.startActivity(
            Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setClassName(a.pkg, a.cls)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED),
        )
    }.isSuccess

    fun installed(c: Context, pkg: String) = c.packageManager.getLaunchIntentForPackage(pkg) != null

    fun open(c: Context, pkg: String) = runCatching {
        c.startActivity(c.packageManager.getLaunchIntentForPackage(pkg)!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }.isSuccess
}

/** Aviso de sedentarismo: cada hora (de 8 a 21 h) si casi no hubo pasos */
object Sedentary {
    fun schedule(c: Context, on: Boolean) {
        val am = c.getSystemService(AlarmManager::class.java) ?: return
        val pi = PendingIntent.getBroadcast(
            c, 7, Intent(c, SedentaryReceiver::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        am.cancel(pi)
        if (on) am.setInexactRepeating(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + AlarmManager.INTERVAL_HOUR, AlarmManager.INTERVAL_HOUR, pi)
    }
}

class SedentaryReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        val p = c.getSharedPreferences("os", Context.MODE_PRIVATE)
        if (!p.getBoolean("sedentario", true)) return
        val steps = p.getInt("pasos_hoy", 0)
        val last = p.getInt("pasos_aviso", -1)
        p.edit().putInt("pasos_aviso", steps).apply()
        val h = LocalTime.now().hour
        if (h !in 8..21 || last < 0 || steps < last || steps - last > 250) return
        if (!Sys.granted(c, Manifest.permission.POST_NOTIFICATIONS) && android.os.Build.VERSION.SDK_INT >= 33) return
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(NotificationChannel("moverse", "Aviso de sedentarismo", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(c, 0, Intent(c, OsActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        nm.notify(
            71,
            NotificationCompat.Builder(c, "moverse")
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("Hora de moverte")
                .setContentText("Llevas una hora casi sin pasos. Camina un poco.")
                .setContentIntent(open)
                .setAutoCancel(true)
                .build(),
        )
    }
}
