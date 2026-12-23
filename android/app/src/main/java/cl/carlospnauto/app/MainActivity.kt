package cl.carlospnauto.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.PictureInPictureParams
import android.content.res.Configuration
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.content.Intent
import org.json.JSONObject
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Rational
import android.view.View
import android.view.ViewGroup
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.IntentFilter
import android.os.Environment
import android.webkit.GeolocationPermissions
import android.widget.Toast
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.lang.ref.WeakReference

/**
 * La app: muestra la app web dentro de un WebView y le suma lo que el navegador no puede
 * (audio de YouTube desde el teléfono, seguir sonando bloqueado, notificación con controles).
 */
class MainActivity : AppCompatActivity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private var fullView: View? = null
    private var fullCallback: WebChromeClient.CustomViewCallback? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    private val pickFiles = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val data = result.data
        val uris = when {
            data?.clipData != null -> Array(data.clipData!!.itemCount) { data.clipData!!.getItemAt(it).uri }
            data?.data != null -> arrayOf(data.data!!)
            else -> null
        }
        fileCallback?.onReceiveValue(uris)
        fileCallback = null
    }

    private val askPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        // Con el permiso de música la página trae ya las descargas de la otra app
        if (r.any { (k, ok) -> ok && (k == Manifest.permission.READ_MEDIA_AUDIO || k == Manifest.permission.READ_EXTERNAL_STORAGE) })
            web.evaluateJavascript("window.__cpnPerm && window.__cpnPerm(true); window.dispatchEvent(new Event('cpn-audio-permission'))", null)
    }
    // Permiso de música (recuperar las descargas guardadas en el teléfono tras reinstalar)
    private val askAudio = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        web.evaluateJavascript("window.__cpnPerm && window.__cpnPerm($ok); $ok && window.dispatchEvent(new Event('cpn-audio-permission'))", null)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        current = WeakReference(this)
        // Chromecast: la app busca las TV de la casa (para transmitir sin duplicar pantalla)
        NativeCast.init(this)
        root.setBackgroundColor(0xFF0B0C10.toInt())
        // Android 15 dibuja la app detrás de la barra de estado y la de navegación: se deja el
        // espacio de ambas (y del teclado) para que la página no quede tapada. En pantalla
        // completa y en la ventana flotante, el video usa todo.
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            if (fullView != null || isInPictureInPictureMode) v.setPadding(0, 0, 0, 0)
            else v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }

        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            setGeolocationEnabled(true)
            // Textos al tamaño de la app (sin agrandarlos otra vez con la letra grande del sistema:
            // botones y textos quedaban desproporcionados)
            textZoom = 100
            // Sin dibujo anticipado de toda la página: obligaba al teléfono a redibujar todo (también
            // las animaciones) y le quitaba procesador al audio, que se oía con chasquidos
            offscreenPreRaster = false
            // La web sabe que está dentro de la app
            userAgentString = "$userAgentString CPNApp/${BuildConfig.VERSION_NAME} CPNFlavor/${BuildConfig.FLAVOR_NAME}"
        }
        web.addJavascriptInterface(NativeBridge(applicationContext), "CPNNative")
        // Al salir de la app o bloquear, Android le baja la prioridad a la web y el audio se traba
        // un momento: se mantiene con prioridad alta también en segundo plano
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)

        // App recién actualizada: se borra la caché de archivos de la página (no la biblioteca ni
        // las descargas) para que no quede ningún archivo viejo o dañado (la app abría sin estilos)
        val vp = getSharedPreferences("app", MODE_PRIVATE)
        if (vp.getInt("webCacheVer", 0) != BuildConfig.VERSION_CODE && online()) {
            web.clearCache(true)
            vp.edit().putInt("webCacheVer", BuildConfig.VERSION_CODE).apply()
        }

        // Sin internet al abrir: se usa lo guardado (la página guardada por la app abre sola)
        if (!online()) web.settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK

        web.webViewClient = object : WebViewClient() {
            // Si la página principal no carga (sin internet y nada guardado aún), aviso propio
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame && !online()) view.loadUrl("file:///android_asset/offline.html")
            }

            // El teléfono cerró el motor de la página para liberar memoria (pasa tras un rato sin
            // usarlo): la app se rearma sola en vez de quedar muerta (los botones no respondían)
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                NativePlayer.ev("Android cerró la página (memoria)")
                runCatching { main.post { recreate() } }
                return true
            }

            override fun onPageFinished(view: WebView, url: String?) {
                // Con internet otra vez: se vuelve a cargar todo normal
                if (online()) view.settings.cacheMode = WebSettings.LOAD_DEFAULT
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                val host = Uri.parse(BuildConfig.WEB_URL).host
                // La app se queda adentro; otros enlaces se abren afuera
                if (url.host == host || url.scheme == "about") return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                return true
            }
        }
        // Descargas (la actualización de la app): las hace Android y al terminar abre el instalador
        web.setDownloadListener { url, userAgent, _, mimeType, _ -> downloadUpdate(url, userAgent, mimeType) }
        ContextCompat.registerReceiver(
            this, downloadDone, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), ContextCompat.RECEIVER_EXPORTED
        )

        web.webChromeClient = object : WebChromeClient() {
            // Pantalla completa de los videos
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                fullView?.let { onHideCustomView() }
                fullView = view
                fullCallback = callback
                root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                WindowInsetsControllerCompat(window, root).apply {
                    hide(WindowInsetsCompat.Type.systemBars())
                    systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                }
                ViewCompat.requestApplyInsets(root)
            }

            override fun onHideCustomView() {
                fullView?.let { root.removeView(it) }
                fullView = null
                fullCallback?.onCustomViewHidden()
                fullCallback = null
                WindowInsetsControllerCompat(window, root).show(WindowInsetsCompat.Type.systemBars())
                ViewCompat.requestApplyInsets(root)
            }

            // "Agregar música" (archivos del teléfono)
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val intent = params.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                return runCatching { pickFiles.launch(intent); true }.getOrElse { fileCallback = null; false }
            }

            // "Radios cerca de mí"
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                callback.invoke(origin, true, false)
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                request.grant(request.resources)
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                when {
                    fullView != null -> web.webChromeClient?.onHideCustomView()
                    web.canGoBack() -> web.goBack()
                    else -> moveTaskToBack(true) // la música sigue sonando
                }
            }
        })

        // Cambio de salida de sonido (parlante Bluetooth, audífonos): la web rearma su audio para que
        // siga sonando por la salida nueva (si no, avanzaba en silencio)
        val registeredAt = System.currentTimeMillis()
        val realOutputs = buildSet {
            add(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP)
            add(AudioDeviceInfo.TYPE_WIRED_HEADSET)
            add(AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
            add(AudioDeviceInfo.TYPE_USB_DEVICE)
            add(AudioDeviceInfo.TYPE_USB_ACCESSORY)
            if (Build.VERSION.SDK_INT >= 26) add(AudioDeviceInfo.TYPE_USB_HEADSET)
            if (Build.VERSION.SDK_INT >= 28) add(AudioDeviceInfo.TYPE_HEARING_AID)
            if (Build.VERSION.SDK_INT >= 31) {
                add(AudioDeviceInfo.TYPE_BLE_HEADSET)
                add(AudioDeviceInfo.TYPE_BLE_SPEAKER)
            }
        }
        val callback = object : AudioDeviceCallback() {
            private fun changed(devices: Array<out AudioDeviceInfo>) {
                // Al registrarse Android informa los dispositivos actuales: eso no es un cambio
                if (System.currentTimeMillis() - registeredAt < 2000) return
                // Solo salidas reales (Bluetooth, audífonos, USB): Android también agrega y quita
                // salidas virtuales al cambiar de app o grabar, y rearmar el audio ahí sonaba a "click"
                if (devices.any { it.isSink && it.type in realOutputs }) sendAction("route")
            }
            override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>) = changed(addedDevices)
            override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>) = changed(removedDevices)
        }
        audioCallback = callback
        getSystemService(AudioManager::class.java).registerAudioDeviceCallback(callback, Handler(Looper.getMainLooper()))

        // Play del widget con la app cerrada: la página empieza a sonar sola al cargar y la app se va
        // al fondo (window.CPNNative.takeWidgetPlay / toBackground)
        if (intent?.action == ACTION_WIDGET_PLAY || intent?.action == ACTION_FRONT_PLAY) widgetPlay = true
        else requestStartupPermissions()
        val start = sharedUrl(intent) ?: intent?.data?.takeIf { it.host == Uri.parse(BuildConfig.WEB_URL).host }?.toString() ?: (BuildConfig.WEB_URL + BuildConfig.START_PATH)
        if (savedInstanceState != null && sharedUrl(intent) == null) web.restoreState(savedInstanceState) else web.loadUrl(start)
    }

    private var reloadingAt = 0L

    /** Recarga la página para que vuelva a sonar (una vez cada 20 s como máximo) */
    fun reloadToPlay() {
        val now = System.currentTimeMillis()
        if (now - reloadingAt < 20_000) return
        reloadingAt = now
        widgetPlay = true
        web.reload()
    }

    /** La app vuelve al fondo apenas suena de verdad (si a los 10 s no suena, se queda a la vista) */
    private fun backWhenSounding(since: Long, n: Int = 0) {
        main.postDelayed({
            if (soundingSince(since)) moveTaskToBack(true) else if (n < 40) backWhenSounding(since, n + 1)
        }, 250)
    }

    /**
     * La página no logra sonar: si la app se ve, se recarga y suena. Escondida, Android no deja
     * empezar el audio de una página recién cargada, así que primero se intenta traer la app un
     * momento; si el teléfono no lo permite, se recarga igual y suena apenas se abra la app.
     */
    fun recover() {
        if (shown) return reloadToPlay()
        runCatching { startActivity(frontPlayIntent(this)) }
        main.postDelayed({ if (!shown) reloadToPlay() }, 1200)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Play del widget con la app ya cargada: suena y la app vuelve al fondo
        if (intent.action == ACTION_WIDGET_PLAY) {
            val since = System.currentTimeMillis()
            play(this, fromScreen = true)
            backWhenSounding(since)
            return
        }
        // La página no lograba sonar escondida: ahora que se ve suena (si no, se recarga) y la app
        // vuelve al fondo apenas suena
        if (intent.action == ACTION_FRONT_PLAY) {
            val since = System.currentTimeMillis()
            play(this, fromScreen = true)
            main.postDelayed({
                if (!soundingSince(since)) {
                    reloadingAt = 0L
                    reloadToPlay()
                }
            }, 6000)
            backWhenSounding(since)
            return
        }
        val url = sharedUrl(intent) ?: intent.data?.takeIf { it.host == Uri.parse(BuildConfig.WEB_URL).host }?.toString() ?: return
        openInPage(url)
    }

    /**
     * Enlace que llega con la app abierta (WhatsApp, compartir…): se abre DENTRO de la página que ya
     * está cargada, sin recargarla. Antes se recargaba todo: se cortaba la música y tardaba mucho.
     * Si la página no puede (aún no cargó), se abre como siempre.
     */
    private fun openInPage(url: String) {
        val js = "window.__cpnOpenLink ? (window.__cpnOpenLink(${JSONObject.quote(url)}) ? 'ok' : 'no') : 'no'"
        web.evaluateJavascript(js) { r -> if (r?.contains("ok") != true) web.loadUrl(url) }
    }

    /** «Compartir» un video desde YouTube a la app: se abre «Convertir a audio» con ese enlace */
    private fun sharedUrl(i: Intent?): String? {
        if (i?.action != Intent.ACTION_SEND) return null
        val text = i.getStringExtra(Intent.EXTRA_TEXT) ?: return null
        val link = Regex("https?://\\S+").find(text)?.value ?: return null
        if (!Regex("youtu\\.?be").containsMatchIn(link)) return null
        return "${BuildConfig.WEB_URL}/music/convertir?u=${Uri.encode(link)}"
    }

    private fun requestStartupPermissions() {
        val wanted = mutableListOf(Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33) wanted += Manifest.permission.POST_NOTIFICATIONS
        // Música del teléfono: para ver las descargas de la otra app (PulsoMedia ↔ PulsoMusic, misma
        // carpeta) y recuperarlas tras reinstalar
        wanted += if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE
        val missing = wanted.filter { ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isNotEmpty()) askPermissions.launch(missing.toTypedArray())
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    // Importante: NO se pausa el WebView al salir de la app ni al bloquear (así la música sigue)

    // ===== Video en ventana flotante (fuera de la app) =====
    // Si hay un video sonando al salir de la app, sigue en una ventanita sobre las demás apps
    private var videoActive = false

    private fun pipParams(): PictureInPictureParams {
        val b = PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) b.setAutoEnterEnabled(videoActive).setSeamlessResizeEnabled(true)
        return b.build()
    }

    private fun updateVideoActive(active: Boolean) {
        if (active == videoActive) return
        videoActive = active
        runCatching { setPictureInPictureParams(pipParams()) }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        // Va a abrirse la ventanita con el video: la web no debe pasar al audio (se vería en negro)
        if (videoActive) web.evaluateJavascript("window.__cpnPipSoon=Date.now()", null)
        // Android 12+ entra solo (setAutoEnterEnabled); antes hay que pedirlo
        if (videoActive && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) runCatching { enterPictureInPictureMode(pipParams()) }
    }

    // Ventanita abierta y se bloquea la pantalla (o se cierra la ventanita): el video ya no se ve,
    // así que la web pasa al audio (sigue sonando). Al volver a verse, otra vez al video.
    private var shown = false

    override fun onStop() {
        super.onStop()
        NativePlayer.ev("app escondida")
        shown = false
        shownNow = false
        if (isInPictureInPictureMode) web.evaluateJavascript("window.__cpnPip && window.__cpnPip(false)", null)
    }

    // Los toques de la persona (lo que pide la página justo al abrir la app sin que nadie toque la
    // pantalla son órdenes viejas: ver NativePlayer.justOpened)
    override fun dispatchTouchEvent(ev: android.view.MotionEvent): Boolean {
        if (ev.actionMasked == android.view.MotionEvent.ACTION_DOWN) touchAt = android.os.SystemClock.elapsedRealtime()
        return super.dispatchTouchEvent(ev)
    }

    override fun onStart() {
        super.onStart()
        NativePlayer.ev("app a la vista")
        shown = true
        shownNow = true
        shownAt = android.os.SystemClock.elapsedRealtime()
        // Sonaba con el reproductor del teléfono (play de la notificación): la página sigue desde ahí
        NativeResume.handOver()
        if (isInPictureInPictureMode) web.evaluateJavascript("window.__cpnPip && window.__cpnPip(true)", null)
    }

    override fun onResume() {
        super.onResume()
        // La app a la vista y sin ventanita: la página nunca debe quedar con el video estirado a
        // toda la pantalla (pasaba si Android no avisaba el cierre de la ventanita)
        pipOn = isInPictureInPictureMode
        if (!isInPictureInPictureMode) web.evaluateJavascript("window.__cpnPip && window.__cpnPip(false)", null)
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        pipOn = isInPictureInPictureMode
        // La web agranda el video a toda la ventanita (y lo devuelve a su lugar al volver)
        web.evaluateJavascript("window.__cpnPip && window.__cpnPip($isInPictureInPictureMode)", null)
        ViewCompat.requestApplyInsets(root)
    }

    private var audioCallback: AudioDeviceCallback? = null

    private fun online(): Boolean = runCatching {
        val cm = getSystemService(android.net.ConnectivityManager::class.java)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        caps?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }.getOrDefault(true)

    // ===== Actualización de la app =====
    private var updateDownloadId = -1L

    private fun downloadUpdate(url: String, userAgent: String, mimeType: String?) {
        val absolute = Uri.parse(BuildConfig.WEB_URL).buildUpon().build().let { base ->
            if (url.startsWith("http")) Uri.parse(url) else Uri.parse(base.toString().trimEnd('/') + url)
        }
        runCatching {
            val dm = getSystemService(DownloadManager::class.java)
            val request = DownloadManager.Request(absolute)
                .setTitle("${getString(R.string.app_name)}: actualización")
                .setDescription("Descargando la nueva versión de la app")
                .setMimeType(mimeType?.takeIf { it.isNotBlank() } ?: "application/vnd.android.package-archive")
                .addRequestHeader("User-Agent", userAgent)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "CarlosPNauto.apk")
            updateDownloadId = dm.enqueue(request)
            Toast.makeText(this, "Descargando la actualización… se abrirá el instalador al terminar", Toast.LENGTH_LONG).show()
        }.onFailure {
            // Si no se pudo, que lo descargue el navegador
            runCatching { startActivity(Intent(Intent.ACTION_VIEW, absolute)) }
        }
    }

    private val downloadDone = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1)
            if (id == -1L || id != updateDownloadId) return
            val dm = getSystemService(DownloadManager::class.java)
            val ok = runCatching {
                dm.query(DownloadManager.Query().setFilterById(id)).use { c ->
                    c.moveToFirst() && c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
                }
            }.getOrDefault(false)
            if (!ok) {
                Toast.makeText(context, "La descarga no terminó bien. Inténtalo otra vez.", Toast.LENGTH_LONG).show()
                return
            }
            // La app no instala APKs ella misma (Play Protect desconfía de las apps que lo hacen):
            // se abre Descargas para tocar el archivo e instalarlo
            Toast.makeText(context, "Listo: toca CarlosPNauto.apk para instalar la actualización", Toast.LENGTH_LONG).show()
            runCatching {
                startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    override fun onDestroy() {
        audioCallback?.let { getSystemService(AudioManager::class.java).unregisterAudioDeviceCallback(it) }
        runCatching { unregisterReceiver(downloadDone) }
        NativePlayer.ev("pantalla de la app cerrada")
        NativeEq.activityGone()
        if (current?.get() === this) current = null
        web.destroy()
        super.onDestroy()
    }

    companion object {
        const val ACTION_WIDGET_PLAY = "cl.carlospnauto.app.WIDGET_PLAY"
        const val ACTION_FRONT_PLAY = "cl.carlospnauto.app.FRONT_PLAY"
        @Volatile private var widgetPlay = false

        /** ¿La app se abrió con el play del widget? (una sola vez) */
        fun takeWidgetPlay(): Boolean {
            val v = widgetPlay
            widgetPlay = false
            return v
        }

        /** Hace algo con la app abierta, en el hilo principal (Chromecast necesita la pantalla) */
        fun onMain(fn: (MainActivity) -> Unit) {
            main.post { current?.get()?.let(fn) }
        }

        /** Última vez que la página avisó que está sonando (mediaState con playing) */
        @Volatile var lastPlayingAt = 0L

        /** Última vez que el audio de la página de verdad avanzó (no solo «quiere sonar») */
        @Volatile var lastSoundAt = 0L

        /** ¿Sonó de verdad después de este momento? (páginas antiguas: lo que dicen que suena) */
        fun soundingSince(t: Long): Boolean = if (lastSoundAt > 0) lastSoundAt >= t else lastPlayingAt >= t

        /**
         * Play desde la notificación, el widget o los audífonos, aunque haga horas que no suena.
         * La página suena al instante; si no responde o a los 6 s no suena de verdad (el teléfono la
         * cerró, o la dirección del audio venció y no se pudo recuperar), se recupera sola.
         * [fromScreen]: lo pidió una pantalla de la app (widget): la recuperación la hace esa pantalla.
         */
        fun play(c: android.content.Context, fromScreen: Boolean = false) {
            // El ecualizador elegido se prende antes de que suene (la página puede estar dormida)
            NativeEq.playStarting(c.applicationContext)
            // Reproductor del teléfono para todo: suena al instante aquí y la página se pone al día
            if (NativePlayer.hasItem()) {
                NativePlayer.play("user")
                sendAction("play")
                return
            }
            // Reproductor del teléfono nuevo sin nada cargado (la app se cerró, o recién arranca):
            // suena él al instante desde lo guardado; la página, al abrirse, lo adopta tal cual
            if (NativePlayer.enabled(c) && !NativeResume.active) {
                val a0 = current?.get()
                if (a0 == null || !a0.shown) {
                    if (NativePlayer.startSaved(c)) {
                        sendAction("play")
                        return
                    }
                }
            }
            // Ya suena (o está en pausa) en el reproductor del teléfono: sigue ahí, al instante
            if (NativeResume.active) {
                NativeResume.resume()
                return
            }
            val a = current?.get()
            if (a == null) {
                // App cerrada: suena desde el teléfono sin abrirla (si no hay nada guardado, se abre)
                if (NativeResume.start(c)) return
                runCatching { c.startActivity(widgetPlayIntent(c)) }
                return
            }
            val asked = System.currentTimeMillis()
            // La página dormida no suena al instante: el teléfono sigue la canción desde su segundo
            val fallback = Runnable {
                if (soundingSince(asked) || NativeResume.active || current?.get() !== a) return@Runnable
                if (a.shown) return@Runnable
                a.web.evaluateJavascript("window.__cpnNativeAction && window.__cpnNativeAction('pause')", null)
                NativeResume.start(c)
            }
            main.post {
                a.web.evaluateJavascript("window.__cpnNativeAction ? (window.__cpnNativeAction('play'), 'ok') : 'none'") { r ->
                    if (r?.contains("ok") != true) {
                        main.removeCallbacks(fallback)
                        if (!a.shown && NativeResume.start(c)) return@evaluateJavascript
                        if (!fromScreen) a.recover()
                    }
                }
            }
            if (NativeResume.canResume(c)) main.postDelayed(fallback, 1200)
            // La página respondió pero aún no suena: se le da tiempo antes de recargar la app entera
            if (!fromScreen) main.postDelayed({ if (!soundingSince(asked) && !NativeResume.active && current?.get() === a) a.recover() }, 15000)
        }

        /** ¿La app está a la vista? */
        @Volatile var shownNow = false
        fun isShown() = shownNow

        /** Cuándo se abrió (volvió a la vista) la app y cuándo la tocó la persona por última vez */
        @Volatile var shownAt = 0L
        @Volatile var touchAt = 0L

        /** Ejecuta código en la página y entrega lo que respondió (null si no hay página) */
        fun evalOnPage(js: String, done: (String?) -> Unit) {
            main.post {
                val a = current?.get()
                if (a == null) done(null)
                else a.web.evaluateJavascript(js) { r -> done(r) }
            }
        }

        /** Ejecuta código en la página; [done] dice si respondió «ok» (false si no hay página) */
        fun runOnPage(js: String, done: (Boolean) -> Unit) {
            main.post {
                val a = current?.get()
                if (a == null) done(false)
                else a.web.evaluateJavascript(js) { r -> done(r?.contains("ok") == true) }
            }
        }

        /** Trae la app adelante para que la página suene (y vuelva sola al fondo) */
        fun frontPlayIntent(c: android.content.Context): Intent =
            Intent(c, MainActivity::class.java).setAction(ACTION_FRONT_PLAY).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)

        /** La app vuelve al fondo (la música sigue) */
        fun toBackground() {
            main.post { current?.get()?.moveTaskToBack(true) }
        }

        /** Abre la app para que suene (play del widget o de la notificación con la app cerrada) */
        fun widgetPlayIntent(c: android.content.Context): Intent =
            Intent(c, MainActivity::class.java).setAction(ACTION_WIDGET_PLAY).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)

        private var current: WeakReference<MainActivity>? = null
        private val main = Handler(Looper.getMainLooper())

        /** La web avisa si hay un video sonando (para la ventana flotante al salir) */
        /** ¿La app está en la ventana flotante? (la página lo consulta para no quedar estirada) */
        @Volatile var pipOn = false

        fun setVideoActive(active: Boolean) {
            main.post { current?.get()?.updateVideoActive(active) }
        }

        fun isOpen() = current?.get() != null

        /** Ejecuta código en la página (avisos de descargas guardadas en el teléfono) */
        fun toWeb(js: String) {
            main.post { current?.get()?.web?.evaluateJavascript(js, null) }
        }

        fun askAudioPermission() {
            main.post {
                val a = current?.get() ?: return@post
                val perm = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE
                runCatching { a.askAudio.launch(perm) }
            }
        }

        /** Orden del reloj para la app web (true si la app está abierta) */
        fun sendActionIfOpen(action: String): Boolean {
            if (current?.get() == null) return false
            sendAction(action)
            return true
        }

        fun wearToWeb(json: String): Boolean {
            val a = current?.get() ?: return false
            val safe = org.json.JSONObject.quote(json)
            main.post { a.web.evaluateJavascript("window.__cpnWear && window.__cpnWear(JSON.parse($safe))", null) }
            return true
        }

        /**
         * Orden para la página si está despierta (responde en [timeoutMs]); si no, [fallback] aquí.
         * La orden lleva plazo: si la página dormida la ejecuta tarde, la ignora (no se repite)
         */
        fun actionOr(action: String, timeoutMs: Long, fallback: () -> Unit) {
            main.post {
                val a = current?.get()
                if (a == null) return@post fallback()
                var done = false
                val fb = Runnable { if (!done) { done = true; fallback() } }
                main.postDelayed(fb, timeoutMs)
                val deadline = System.currentTimeMillis() + timeoutMs
                a.web.evaluateJavascript(
                    "(Date.now() < $deadline && window.__cpnNativeAction) ? (window.__cpnNativeAction('$action'), 'ok') : 'late'"
                ) { r ->
                    if (done) return@evaluateJavascript
                    done = true
                    main.removeCallbacks(fb)
                    if (r?.contains("ok") != true) fallback()
                }
            }
        }

        /** Botones de la notificación / pantalla bloqueada / auriculares → app web */
        fun sendAction(action: String) {
            main.post {
                current?.get()?.web?.evaluateJavascript(
                    "window.__cpnNativeAction && window.__cpnNativeAction('$action')", null
                )
            }
        }
    }
}
