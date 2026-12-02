package cl.carlospnauto.wear

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.app.NotificationCompat
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.ChannelClient
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/** Nombre para mostrar: «Esfera-Explorer.apk» → «Esfera Explorer» */
fun apkLabel(file: String) = file.removeSuffix(".apk").replace('-', ' ')

/** Avisa al teléfono cómo va la instalación */
fun replyToPhone(c: Context, node: String?, name: String, state: String, msg: String = "") {
    val json = JSONObject().put("name", name).put("state", state).put("msg", msg).toString().toByteArray()
    thread {
        runCatching {
            val nodes = if (node != null) listOf(node) else Tasks.await(Wearable.getNodeClient(c).connectedNodes, 10, TimeUnit.SECONDS).map { it.id }
            for (n in nodes) Wearable.getMessageClient(c).sendMessage(n, "/cpn/apkresult", json)
        }
    }
}

/**
 * Recibe del teléfono un APK (una esfera o una actualización de esta app) por "/cpn/apk/<archivo>",
 * lo guarda y abre la pantalla para instalarlo (o deja un aviso: «Toca para instalar»).
 */
class ApkService : WearableListenerService() {
    override fun onChannelOpened(channel: ChannelClient.Channel) {
        if (!channel.path.startsWith("/cpn/apk/")) return
        val name = safeName(channel.path.substringAfterLast('/')) ?: return
        val file = File(File(filesDir, "recibidos").apply { mkdirs() }, name)
        try {
            val client = Wearable.getChannelClient(this)
            val input = Tasks.await(client.getInputStream(channel), 30, TimeUnit.SECONDS)
            input.use { i -> file.outputStream().use { o -> i.copyTo(o, 64 * 1024) } }
            runCatching { Tasks.await(client.close(channel), 10, TimeUnit.SECONDS) }
            if (file.length() < 1024) throw IllegalStateException("El archivo llegó incompleto")
            finish(file, channel.nodeId, name)
        } catch (e: Exception) {
            file.delete()
            // El teléfono reintenta solo por mensajes; no se avisa error aquí
        }
    }

    /**
     * Otra vía (relojes donde el canal se corta): el APK llega en pedazos por mensajes.
     * Ruta: /cpn/apkpart/<archivo>/<sesión>/<n.º>/<total de pedazos>/<bytes>
     */
    override fun onMessageReceived(event: MessageEvent) {
        if (!event.path.startsWith("/cpn/apkpart/")) return
        val p = event.path.removePrefix("/cpn/apkpart/").split('/')
        if (p.size != 5) return
        val name = safeName(p[0]) ?: return
        val session = p[1].filter { it.isLetterOrDigit() }.take(24)
        val idx = p[2].toIntOrNull() ?: return
        val count = p[3].toIntOrNull() ?: return
        val size = p[4].toLongOrNull() ?: return
        if (session.isEmpty() || idx !in 0 until count || count > 2000) return
        val base = File(filesDir, "pedazos").apply { mkdirs() }
        // Pedazos viejos de envíos que no terminaron
        base.listFiles()?.forEach { if (it.name != session && System.currentTimeMillis() - it.lastModified() > 10 * 60_000) it.deleteRecursively() }
        val dir = File(base, session).apply { mkdirs() }
        File(dir, "$idx").writeBytes(event.data)
        val have = dir.listFiles()?.size ?: 0
        if (have < count) {
            // Avance para el teléfono cada 10 pedazos
            if (have % 10 == 0) replyToPhone(this, event.sourceNodeId, name, "part", "$have/$count")
            return
        }
        val file = File(File(filesDir, "recibidos").apply { mkdirs() }, name)
        try {
            file.outputStream().use { o -> for (k in 0 until count) o.write(File(dir, "$k").readBytes()) }
            dir.deleteRecursively()
            if (file.length() != size) throw IllegalStateException("El archivo llegó incompleto")
            finish(file, event.sourceNodeId, name)
        } catch (e: Exception) {
            file.delete()
            dir.deleteRecursively()
            replyToPhone(this, event.sourceNodeId, name, "error", e.message ?: "No llegó bien al reloj")
        }
    }

    private fun safeName(raw: String): String? =
        raw.replace(Regex("[^A-Za-z0-9._-]"), "").takeIf { it.endsWith(".apk") }

    private fun finish(file: File, node: String, name: String) {
        replyToPhone(this, node, name, "received")
        // La pantalla de la app muestra «Instalar» aunque el sistema no deje abrir la de instalar sola
        WatchUpdate.onReceived(this, file)
        FaceStore.onReceived(name)
        InstallActivity.notify(this, file)
        // Si el sistema lo permite, abre de una vez la pantalla de instalar
        runCatching { startActivity(InstallActivity.intent(this, file).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
}

/** Pantalla del reloj que instala el APK recibido (Android pide confirmar) */
class InstallActivity : Activity() {
    companion object {
        private const val CHANNEL = "instalar"
        private const val ACTION_RESULT = "cl.carlospnauto.wear.INSTALL_RESULT"

        fun intent(c: Context, file: File): Intent =
            Intent(c, InstallActivity::class.java).putExtra("file", file.absolutePath)

        fun notify(c: Context, file: File) {
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
            val nm = c.getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(CHANNEL) == null) nm.createNotificationChannel(NotificationChannel(CHANNEL, "Instalar desde el teléfono", NotificationManager.IMPORTANCE_HIGH))
            val open = PendingIntent.getActivity(c, file.name.hashCode(), intent(c, file).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            nm.notify(
                file.name.hashCode(),
                NotificationCompat.Builder(c, CHANNEL)
                    .setSmallIcon(R.drawable.ic_phone)
                    .setContentTitle("${apkLabel(file.name)} llegó")
                    .setContentText("Toca para instalar")
                    .setContentIntent(open)
                    .setAutoCancel(true)
                    .build(),
            )
        }
    }

    private lateinit var status: TextView
    private lateinit var action: TextView
    private lateinit var action2: TextView
    private var file: File? = null
    private var started = false
    /** El usuario eligió instalar sin el permiso (en algunos relojes el instalador lo resuelve) */
    private var anyway = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (resources.displayMetrics.widthPixels * 0.14f).toInt()
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(pad, pad, pad, pad)
            minimumHeight = resources.displayMetrics.heightPixels
        }
        status = TextView(this).apply {
            textSize = 15f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
        }
        action = TextView(this).apply {
            textSize = 14f
            gravity = Gravity.CENTER
            setTextColor(Color.BLACK)
            background = GradientDrawable().apply { setColor(Color.rgb(140, 200, 255)); cornerRadius = 60f }
            setPadding(30, 22, 30, 22)
            visibility = android.view.View.GONE
        }
        action2 = TextView(this).apply {
            textSize = 13f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply { setColor(Color.rgb(45, 48, 54)); cornerRadius = 60f }
            setPadding(30, 20, 30, 20)
            visibility = android.view.View.GONE
        }
        col.addView(status)
        col.addView(action, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = 24 })
        col.addView(action2, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = 12 })
        setContentView(ScrollView(this).apply { setBackgroundColor(Color.BLACK); addView(col) })
        file = intent.getStringExtra("file")?.let { File(it) }
        handleResult(intent)
    }

    override fun onResume() {
        super.onResume()
        if (!started) prepare()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleResult(intent)
    }

    private fun button(text: String, onClick: () -> Unit) {
        action.text = text
        action.visibility = android.view.View.VISIBLE
        action.setOnClickListener { onClick() }
        action2.visibility = android.view.View.GONE
    }

    private fun second(text: String, onClick: () -> Unit) {
        action2.text = text
        action2.visibility = android.view.View.VISIBLE
        action2.setOnClickListener { onClick() }
    }

    /**
     * Wear OS (TicWatch y otros) no trae la pantalla «Instalar apps desconocidas»: el permiso se da una
     * vez con una orden de depuración (Bugjaeger → Shell, o adb).
     */
    private fun manual() {
        status.text = "Este reloj no trae el ajuste para permitirlo. Hazlo una sola vez desde el teléfono, con Bugjaeger (conectado al reloj → pestaña Shell) o con adb desde un computador:\n\nappops set $packageName REQUEST_INSTALL_PACKAGES allow\n\nDespués vuelve a tocar «Instalar en el reloj» en el teléfono."
        button("Intentar instalar igual") { anyway = true; prepare() }
        second("Cerrar") { finish() }
    }

    private fun prepare() {
        val f = file
        if (f == null || !f.exists()) {
            status.text = "No hay nada para instalar"
            button("Cerrar") { finish() }
            return
        }
        val label = apkLabel(f.name)
        // Android pide permitir que esta app instale otras (una sola vez)
        if (!packageManager.canRequestPackageInstalls() && !anyway) {
            status.text = "Para instalar $label, permite que ${applicationInfo.loadLabel(packageManager)} instale apps"
            button("Permitir") {
                val opened = runCatching { startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName"))) }.isSuccess
                if (!opened) manual()
            }
            second("Instalar igual") { anyway = true; prepare() }
            return
        }
        started = true
        action.visibility = android.view.View.GONE
        // Al actualizarse a sí misma, Android cierra esta app: hay que abrirla de nuevo al terminar
        val self = f.name == WatchUpdate.apkName(this)
        status.text = if (self) "Instalando $label…\n\nLa app se cerrará sola al actualizarse; después ábrela de nuevo." else "Instalando $label…"
        // Actualizar esta misma app: se le pasa el archivo al instalador del sistema (corre aparte, así
        // la instalación sigue aunque Android cierre esta app, y si falla el sistema muestra el motivo).
        // Antes se instalaba desde esta app y al cerrarse quedaba en «Actualizar» sin terminar.
        if (self && systemInstall(f)) {
            status.text = "Sigue en la pantalla del sistema: toca «Actualizar».\n\nLa app se cerrará sola al actualizarse; después ábrela de nuevo."
            button("Cerrar") { finish() }
            return
        }
        thread {
            val pi = packageManager.packageInstaller
            var id = -1
            try {
                // Instalaciones anteriores que quedaron a medias (se canceló la confirmación, falló la copia…):
                // Android admite pocas por app y después responde «Too many active sessions». Se descartan.
                for (old in pi.mySessions) runCatching { pi.abandonSession(old.sessionId) }
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                // Actualizaciones (de esta app o de lo que ella instaló): sin pedir confirmar si Android lo permite
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                id = pi.createSession(params)
                pi.openSession(id).use { session ->
                    session.openWrite("apk", 0, f.length()).use { out ->
                        f.inputStream().use { it.copyTo(out, 64 * 1024) }
                        session.fsync(out)
                    }
                    val result = Intent(this, InstallActivity::class.java).setAction(ACTION_RESULT).putExtra("file", f.absolutePath)
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    session.commit(PendingIntent.getActivity(this, id, result, flags).intentSender)
                }
            } catch (e: Exception) {
                if (id >= 0) runCatching { pi.abandonSession(id) }
                runOnUiThread { fail(e.message ?: "No se pudo instalar") }
            }
        }
    }

    /** Abre el instalador del sistema con el APK (true si lo pudo abrir) */
    private fun systemInstall(f: File): Boolean = runCatching {
        val uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.archivos", f)
        @Suppress("DEPRECATION")
        val i = Intent(Intent.ACTION_INSTALL_PACKAGE)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
            .putExtra(Intent.EXTRA_RETURN_RESULT, false)
        if (i.resolveActivity(packageManager) == null) return false
        startActivity(i)
        true
    }.getOrDefault(false)

    private fun handleResult(intent: Intent) {
        if (intent.action != ACTION_RESULT) return
        val f = file ?: intent.getStringExtra("file")?.let { File(it) }
        val name = f?.name ?: ""
        when (val st = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -999)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
                // Relojes con Android 11 o anterior (TicWatch Pro 3, Wear OS 3): no traen la pantalla de
                // confirmar la instalación («Wear no admite las acciones de instalación»). Ahí solo se
                // puede instalar por depuración: se explican los pasos en vez de mostrar ese error
                if (Build.VERSION.SDK_INT < 31) {
                    started = false
                    replyToPhone(this, null, name, "error", "Este reloj no permite instalar desde una app: instálala con Bugjaeger (pasos en App para el reloj)")
                    status.text = "Este reloj (Android 11) no permite que una app instale otra.\n\nInstálala desde el teléfono con Bugjaeger:\n1. Reloj: Ajustes → Sistema → Acerca de → toca 7 veces «Número de compilación».\n2. Opciones de desarrollador → activa «Depuración ADB» y «Depurar por Wi-Fi».\n3. Teléfono: en Bugjaeger conéctate a la dirección del reloj e instala el APK (${apkLabel(name)})."
                    button("Intentar igual") { if (confirm != null) runCatching { startActivity(confirm) } }
                    second("Cerrar") { finish() }
                    return
                }
                if (confirm != null) runCatching { startActivity(confirm) }
            }
            PackageInstaller.STATUS_SUCCESS -> {
                f?.delete()
                val face = name.startsWith("Esfera")
                status.text = "${apkLabel(name)} instalada ✓" + if (face) "\n\nPara usarla: mantén presionada la esfera y desliza hasta ella." else ""
                button("Listo") { finish() }
                replyToPhone(this, null, name, "done")
                FaceStore.onInstalled(name)
                // El teléfono actualiza su lista de lo instalado (marca «al día»)
                PhoneLink.hello(this)
            }
            else -> fail(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "No se pudo instalar ($st)")
        }
    }

    private fun fail(msg: String) {
        started = false
        file?.name?.let { replyToPhone(this, null, it, "error", if (packageManager.canRequestPackageInstalls()) msg else "Falta el permiso para instalar apps en el reloj: mira los pasos en App para el reloj") }
        if (!packageManager.canRequestPackageInstalls()) return manual()
        status.text = "No se pudo instalar:\n$msg"
        button("Reintentar") { prepare() }
    }
}
