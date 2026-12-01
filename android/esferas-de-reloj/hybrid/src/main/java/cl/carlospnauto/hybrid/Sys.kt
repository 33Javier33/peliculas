package cl.carlospnauto.hybrid

import android.bluetooth.BluetoothManager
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
import android.app.NotificationManager
import android.provider.Settings
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.toBitmap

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

