package cl.carlospnauto.sistema

import android.app.Notification
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.content.ContextCompat
import org.json.JSONObject

/**
 * Lo que suena en el teléfono. PulsoMusic y PulsoMedia lo pasan por su app del reloj (la única a la que
 * el teléfono le puede hablar); cualquier otra app (Spotify, YouTube Music…) se lee de la notificación
 * de música que el reloj muestra, y sus botones se tocan desde esa misma notificación.
 */
object PhoneMusic {
    private const val ACTION_NOW = "cl.carlospnauto.esfera.NOW"
    private const val ACTION_ASK = "cl.carlospnauto.esfera.ASK"
    private const val ACTION_CMD = "cl.carlospnauto.esfera.CMD"
    private val APPS = listOf("cl.carlospnauto.music", "cl.carlospnauto.app")

    class Now(val title: String, val artist: String, val playing: Boolean, val from: String, val recv: Long)

    /** Lo último que mandó la app del reloj de PulsoMusic o PulsoMedia */
    @Volatile var pulso: Now? = null
        private set
    private var receiver: BroadcastReceiver? = null
    var onChange: () -> Unit = {}

    fun start(c: Context) {
        if (receiver != null) return
        val rec = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context, i: Intent) {
                val o = runCatching { JSONObject(i.getStringExtra("now").orEmpty()) }.getOrNull()
                pulso = o?.let { Now(it.optString("title"), it.optString("artist"), it.optBoolean("playing"), i.getStringExtra("from").orEmpty(), System.currentTimeMillis()) }
                    ?.takeIf { it.title.isNotBlank() }
                onChange()
            }
        }
        ContextCompat.registerReceiver(c.applicationContext, rec, IntentFilter(ACTION_NOW), ContextCompat.RECEIVER_EXPORTED)
        receiver = rec
        ask(c)
    }

    fun stop(c: Context) {
        receiver?.let { runCatching { c.applicationContext.unregisterReceiver(it) } }
        receiver = null
    }

    fun ask(c: Context) {
        for (p in APPS) runCatching { c.sendBroadcast(Intent(ACTION_ASK).setPackage(p)) }
    }

    /** ¿Lo de PulsoMusic/PulsoMedia es lo actual? (sonando, o pausado hace menos de 10 minutos) */
    fun pulsoActive(): Boolean {
        val n = pulso ?: return false
        return n.playing || System.currentTimeMillis() - n.recv < 10 * 60_000L
    }

    fun appName(from: String) = when (from) { "cl.carlospnauto.music" -> "PulsoMusic"; "cl.carlospnauto.app" -> "PulsoMedia"; else -> "Teléfono" }

    /** play, pause, next, prev → la app del reloj se lo pasa al teléfono */
    fun command(c: Context, a: String) {
        val target = pulso?.from?.takeIf { it.isNotEmpty() }
        val cmd = if (a == "play") (if (pulso?.playing == true) "pause" else "play") else a
        for (p in if (target != null) listOf(target) else APPS) runCatching { c.sendBroadcast(Intent(ACTION_CMD).setPackage(p).putExtra("a", cmd)) }
    }
}

/** Música de otra app del teléfono, leída de su notificación en el reloj */
class MediaNotif(val app: String, val title: String, val artist: String, val playing: Boolean, val actions: List<Notification.Action>) {
    /** Toca el botón de la notificación (se manda al teléfono) */
    fun act(cmd: String): Boolean {
        val keys = when (cmd) {
            "next" -> listOf("siguiente", "next", "skip", "adelante")
            "prev" -> listOf("anterior", "previous", "prev", "atrás", "back")
            else -> listOf("pausa", "pause", "reproducir", "play", "resume")
        }
        val byTitle = actions.firstOrNull { a -> keys.any { a.title?.toString()?.lowercase()?.contains(it) == true } }
        val byPos = when (actions.size) {
            3 -> actions[when (cmd) { "prev" -> 0; "next" -> 2; else -> 1 }]
            in 4..5 -> actions[when (cmd) { "prev" -> 1; "next" -> 3; else -> 2 }.coerceAtMost(actions.size - 1)]
            else -> null
        }
        val a = byTitle ?: byPos ?: return false
        return runCatching { a.actionIntent?.send() }.isSuccess
    }

    companion object {
        fun from(list: List<StatusBarNotification>, pm: PackageManager): MediaNotif? {
            val sbn = list.filter { s ->
                val n = s.notification
                n.category == Notification.CATEGORY_TRANSPORT ||
                    n.extras.containsKey(Notification.EXTRA_MEDIA_SESSION) ||
                    (n.extras.getString(Notification.EXTRA_TEMPLATE) ?: "").contains("Media")
            }.maxByOrNull { it.postTime } ?: return null
            val ex = sbn.notification.extras
            val title = ex.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
            if (title.isBlank()) return null
            val actions = sbn.notification.actions?.toList() ?: emptyList()
            val pauseShown = actions.any { a -> listOf("pausa", "pause").any { a.title?.toString()?.lowercase()?.contains(it) == true } }
            return MediaNotif(
                runCatching { pm.getApplicationLabel(pm.getApplicationInfo(sbn.packageName, 0)).toString() }.getOrDefault(""),
                title,
                ex.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty(),
                pauseShown,
                actions,
            )
        }
    }
}

/** Acceso a notificaciones: ver las notificaciones y la música de otras apps */
class MediaListener : NotificationListenerService() {
    override fun onListenerConnected() { instance = this; changed?.invoke() }
    override fun onListenerDisconnected() { instance = null; changed?.invoke() }
    override fun onNotificationPosted(sbn: StatusBarNotification?) { changed?.invoke() }
    override fun onNotificationRemoved(sbn: StatusBarNotification?) { changed?.invoke() }

    companion object {
        @Volatile var instance: MediaListener? = null
        var changed: (() -> Unit)? = null

        fun all(): List<StatusBarNotification> = runCatching { instance?.activeNotifications?.toList() }.getOrNull() ?: emptyList()

        fun granted(c: Context): Boolean {
            val list = Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners") ?: return instance != null
            return list.contains(c.packageName) || instance != null
        }

        /**
         * Abre la pantalla del sistema para dar el acceso. Devuelve false si este reloj no la tiene
         * (muchos Wear OS no la muestran): entonces se explica cómo darlo desde la computadora.
         */
        fun ask(c: Context): Boolean {
            val comp = ComponentName(c, MediaListener::class.java)
            val tries = listOf(
                Intent("android.settings.NOTIFICATION_LISTENER_DETAIL_SETTINGS")
                    .putExtra("android.provider.extra.NOTIFICATION_LISTENER_COMPONENT_NAME", comp.flattenToString()),
                Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS"),
            )
            for (i in tries) {
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (i.resolveActivity(c.packageManager) != null && runCatching { c.startActivity(i) }.isSuccess) return true
            }
            return false
        }

        /** Orden para darlo desde la computadora (adb), cuando el reloj no tiene la pantalla */
        fun adb(c: Context) = "adb shell cmd notification allow_listener " + ComponentName(c, MediaListener::class.java).flattenToString()
    }
}
