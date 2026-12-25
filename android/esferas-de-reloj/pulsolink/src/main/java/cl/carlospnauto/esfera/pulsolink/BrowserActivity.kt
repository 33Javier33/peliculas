package cl.carlospnauto.esfera.pulsolink

import android.app.Activity
import android.app.AlertDialog
import android.app.RemoteInput
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.text.InputType
import android.text.TextUtils
import android.view.Gravity
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.isVisible
import androidx.wear.input.RemoteInputIntentHelper
import androidx.wear.remote.interactions.RemoteActivityHelper
import org.mozilla.geckoview.AllowOrDeny
import org.mozilla.geckoview.ContentBlocking
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoRuntime
import org.mozilla.geckoview.GeckoRuntimeSettings
import org.mozilla.geckoview.GeckoSession
import org.mozilla.geckoview.GeckoView
import org.mozilla.geckoview.PanZoomController
import org.mozilla.geckoview.ScreenLength
import org.mozilla.geckoview.WebRequestError
import org.mozilla.geckoview.WebResponse
import java.util.concurrent.Executors

/**
 * Navegador PulsoLink para el reloj. La página ocupa toda la pantalla; el botón de abajo abre el
 * menú y la corona o el bisel la desplazan.
 */
class BrowserActivity : ComponentActivity() {

    private lateinit var pages: Pages
    private lateinit var geckoView: GeckoView
    private lateinit var menuButton: ImageButton
    private lateinit var loading: ProgressBar
    private lateinit var panel: ScrollView
    private var session = GeckoSession()

    private var url = ""
    private var title = ""
    /** Lo que se ve es el aviso de error, no una página */
    private var failed = false
    private var recoveredAt = 0L
    private var canGoBack = false
    private var canGoForward = false
    private val hasPage get() = url.isNotEmpty()

    private val input = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode != Activity.RESULT_OK) return@registerForActivityResult
        val text = RemoteInput.getResultsFromIntent(result.data)?.getCharSequence(INPUT)?.toString()
        if (!text.isNullOrBlank()) open(Pages.address(text))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        pages = Pages(this)
        buildViews()
        connect()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = goBack()
        })
        val link = link(intent)
        if (link != null) open(link) else showHome()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        link(intent)?.let { open(it) }
    }

    override fun onStart() {
        super.onStart()
        session.setActive(!panel.isVisible)
    }

    override fun onStop() {
        super.onStop()
        session.setActive(false)
    }

    override fun onDestroy() {
        geckoView.releaseSession()
        session.close()
        super.onDestroy()
    }

    /** Corona o bisel: desplaza la página o el menú */
    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        if (event.action != MotionEvent.ACTION_SCROLL || !event.isFromSource(InputDevice.SOURCE_ROTARY_ENCODER)) {
            return super.dispatchGenericMotionEvent(event)
        }
        val pixels = -event.getAxisValue(MotionEvent.AXIS_SCROLL) *
            ViewConfiguration.get(this).scaledVerticalScrollFactor
        if (panel.isVisible) {
            panel.scrollBy(0, pixels.toInt())
        } else {
            session.panZoomController.scrollBy(ScreenLength.zero(), ScreenLength.fromPixels(pixels.toDouble()), PanZoomController.SCROLL_BEHAVIOR_AUTO)
        }
        return true
    }

    private fun link(intent: Intent?): String? =
        intent?.takeIf { it.action == Intent.ACTION_VIEW }?.dataString
            ?.takeIf { it.startsWith("https://") || it.startsWith("http://") }

    private fun open(address: String) {
        url = address
        title = ""
        hidePanel()
        session.loadUri(address)
    }

    private fun goBack() {
        when {
            panel.isVisible && panel.tag == MENU -> hidePanel()
            panel.isVisible && panel.tag == EDIT -> showMenu()
            panel.isVisible -> finish()
            canGoBack -> session.goBack()
            else -> showHome()
        }
    }

    private fun ask() {
        val remoteInput = RemoteInput.Builder(INPUT).setLabel("Buscar o escribir una web").build()
        val intent = RemoteInputIntentHelper.createActionRemoteInputIntent()
        RemoteInputIntentHelper.putRemoteInputsExtra(intent, listOf(remoteInput))
        runCatching { input.launch(intent) }.onFailure { toast("Este reloj no tiene teclado disponible") }
    }

    private fun openOnPhone() {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)
        val executor = Executors.newSingleThreadExecutor()
        val sent = RemoteActivityHelper(this, executor).startRemoteActivity(intent)
        sent.addListener({
            val ok = runCatching { sent.get() }.isSuccess
            runOnUiThread { toast(if (ok) "Abierta en el teléfono" else "El teléfono no está conectado") }
            executor.shutdown()
        }, executor)
    }

    // ===== Motor =====

    private fun connect() {
        session.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLocationChange(
                session: GeckoSession,
                newUrl: String?,
                perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>,
                hasUserGesture: Boolean,
            ) {
                if (newUrl != null && newUrl.startsWith("http")) url = newUrl
            }

            override fun onCanGoBack(session: GeckoSession, value: Boolean) {
                canGoBack = value
            }

            override fun onCanGoForward(session: GeckoSession, value: Boolean) {
                canGoForward = value
            }

            override fun onLoadRequest(
                session: GeckoSession,
                request: GeckoSession.NavigationDelegate.LoadRequest,
            ): GeckoResult<AllowOrDeny>? {
                val scheme = Uri.parse(request.uri).scheme?.lowercase()
                return if (scheme in SCHEMES) GeckoResult.allow() else GeckoResult.deny()
            }

            // Una sola pestaña: lo que pide abrir otra ventana se abre aquí mismo
            override fun onNewSession(session: GeckoSession, uri: String): GeckoResult<GeckoSession>? {
                if (uri.startsWith("http")) session.loadUri(uri)
                return null
            }

            override fun onLoadError(session: GeckoSession, uri: String?, error: WebRequestError): GeckoResult<String>? {
                val reason = if (error.category == WebRequestError.ERROR_CATEGORY_SECURITY) {
                    "La conexión con este sitio no es segura."
                } else {
                    "Revisa la conexión del reloj y toca Recargar en el menú."
                }
                val html = "<meta name=viewport content='width=device-width'><body style='background:#000;color:#fff;" +
                    "font:16px sans-serif;text-align:center;padding:60px 36px'><b>No se pudo abrir la página</b>" +
                    "<p style='color:#aaa'>$reason"
                return GeckoResult.fromValue("data:text/html;charset=utf-8," + Uri.encode(html))
            }
        }
        session.progressDelegate = object : GeckoSession.ProgressDelegate {
            override fun onPageStart(session: GeckoSession, uri: String) {
                loading.isVisible = true
                failed = !uri.startsWith("http")
                if (!failed) title = ""
            }

            override fun onPageStop(session: GeckoSession, success: Boolean) {
                loading.isVisible = false
                if (success && hasPage && !failed) pages.visited(Page(title.ifBlank { host(url) }, url))
            }
        }
        session.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onTitleChange(session: GeckoSession, newTitle: String?) {
                title = newTitle.orEmpty()
            }

            override fun onExternalResponse(session: GeckoSession, response: WebResponse) {
                runCatching { response.body?.close() }
                toast("Las descargas se hacen desde el teléfono")
            }

            override fun onCrash(session: GeckoSession) = recover(session)
            override fun onKill(session: GeckoSession) = recover(session)
        }
        session.promptDelegate = Prompts(this) { host(url) }
        session.open(runtime(this, pages.textSize))
        geckoView.setSession(session)
        // Sin destello blanco mientras carga
        geckoView.coverUntilFirstPaint(Color.BLACK)
    }

    /** El reloj se quedó sin memoria y cerró la página: se vuelve a cargar */
    private fun recover(crashed: GeckoSession) {
        if (crashed !== session || isDestroyed) return
        // Una sesión nueva: la que se cerró ya no vuelve a dibujarse en la pantalla
        geckoView.releaseSession()
        crashed.close()
        session = GeckoSession()
        canGoBack = false
        canGoForward = false
        loading.isVisible = false
        connect()
        session.setActive(!panel.isVisible)
        if (!hasPage) return
        val now = SystemClock.elapsedRealtime()
        if (recoveredAt > 0 && now - recoveredAt < 60_000) {
            // Otra vez la misma: es muy pesada, no se insiste
            url = ""
            showHome()
            toast("Esa página es muy pesada para el reloj")
        } else {
            session.loadUri(url)
        }
        recoveredAt = now
    }

    // ===== Pantallas =====

    private fun buildViews() {
        geckoView = GeckoView(this)
        loading = ProgressBar(this).apply {
            isVisible = false
            indeterminateTintList = ColorStateList.valueOf(ACCENT)
        }
        menuButton = ImageButton(this).apply {
            setImageResource(R.drawable.ic_more)
            contentDescription = "Menú"
            background = pill(Color.argb(210, 28, 30, 38))
            setOnClickListener { showMenu() }
        }
        panel = ScrollView(this).apply {
            setBackgroundColor(Color.BLACK)
            isVerticalScrollBarEnabled = false
        }
        setContentView(FrameLayout(this).apply {
            addView(geckoView, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            val bottom = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            addView(menuButton, FrameLayout.LayoutParams(dp(36), dp(28), bottom).apply { bottomMargin = dp(4) })
            addView(loading, FrameLayout.LayoutParams(dp(24), dp(24), bottom).apply { bottomMargin = dp(36) })
            addView(panel, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        })
    }

    private fun showHome(): Unit = show(HOME) {
        addView(ImageView(context).apply { setImageResource(R.mipmap.ic_launcher) }, LinearLayout.LayoutParams(dp(40), dp(40)))
        text("PulsoLink", 16f, Color.WHITE)
        row(R.drawable.ic_search, "Buscar o escribir", primary = true) { ask() }
        if (hasPage) row(R.drawable.ic_back, "Volver a la página", title.ifBlank { host(url) }) { hidePanel() }
        val favorites = pages.favorites
        if (favorites.isNotEmpty()) text("Favoritos", 12f, DIM)
        favorites.forEach { page -> row(R.drawable.ic_star, page.title, host(page.url)) { open(page.url) } }
        val recent = pages.recent
        if (recent.isNotEmpty()) {
            text("Recientes", 12f, DIM)
            recent.forEach { page -> row(null, page.title, host(page.url)) { open(page.url) } }
            row(R.drawable.ic_close, "Borrar recientes") {
                pages.clearRecent()
                showHome()
            }
        }
        text("Carlos P. Nauto Interactive", 10f, DIM)
    }

    private fun showMenu(): Unit = show(MENU) {
        text(title.ifBlank { host(url) }, 12f, DIM)
        row(R.drawable.ic_search, "Buscar o escribir", primary = true) { showEdit() }
        if (canGoBack) row(R.drawable.ic_back, "Atrás") { hidePanel(); session.goBack() }
        if (canGoForward) row(R.drawable.ic_forward, "Adelante") { hidePanel(); session.goForward() }
        // Con la dirección guardada: sirve también desde el aviso de error
        row(R.drawable.ic_refresh, "Recargar") { hidePanel(); session.loadUri(url) }
        row(R.drawable.ic_home, "Inicio") { showHome() }
        val favorite = pages.isFavorite(url)
        row(
            if (favorite) R.drawable.ic_star else R.drawable.ic_star_outline,
            if (favorite) "Quitar de favoritos" else "Guardar en favoritos"
        ) {
            pages.toggleFavorite(Page(title.ifBlank { host(url) }, url))
            hidePanel()
        }
        row(R.drawable.ic_share, "Abrir en el teléfono") { hidePanel(); openOnPhone() }
        row(null, "Letra: ${TEXT_SIZES.getValue(pages.textSize)}", "Toca para cambiarla") {
            val sizes = TEXT_SIZES.keys.toList()
            pages.textSize = sizes[(sizes.indexOf(pages.textSize) + 1) % sizes.size]
            runtime(this@BrowserActivity, pages.textSize).settings.setFontSizeFactor(pages.textSize)
            showMenu()
        }
        row(R.drawable.ic_close, "Salir") { finish() }
    }

    /** La dirección de la página, lista para cambiarle algo o borrarla y escribir otra */
    private fun showEdit() {
        val field = EditText(this).apply {
            setText(url)
            setSelection(text.length)
            textSize = 14f
            setTextColor(Color.WHITE)
            background = pill(SURFACE)
            setPadding(dp(14), dp(10), dp(14), dp(10))
            // Varias líneas a la vista, pero Enter es «Ir»
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            imeOptions = EditorInfo.IME_ACTION_GO
            setHorizontallyScrolling(false)
            maxLines = 3
        }
        fun go() {
            val text = field.text.toString()
            if (text.isNotBlank()) open(Pages.address(text))
        }
        field.setOnEditorActionListener { _, action, event ->
            // Con teclado físico, Enter llega dos veces (al bajar y al subir la tecla)
            val enter = action == EditorInfo.IME_ACTION_GO || event?.action == KeyEvent.ACTION_DOWN
            if (enter) go()
            enter
        }
        show(EDIT) {
            text("Dirección", 12f, DIM)
            addView(field, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            row(R.drawable.ic_forward, "Ir", primary = true) { go() }
            row(R.drawable.ic_close, "Borrar todo") {
                field.text.clear()
                keyboard(field)
            }
            row(R.drawable.ic_search, "Dictar o escribir otra") { ask() }
        }
        keyboard(field)
    }

    private fun keyboard(field: EditText) {
        field.requestFocus()
        field.post { getSystemService(InputMethodManager::class.java).showSoftInput(field, 0) }
    }

    private fun show(kind: String, build: LinearLayout.() -> Unit) {
        val scroll = if (panel.isVisible && panel.tag == kind) panel.scrollY else 0
        // Márgenes para que la primera y la última fila no queden cortadas por el círculo
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            val side = (resources.displayMetrics.widthPixels * 0.09f).toInt()
            setPadding(side, dp(24), side, dp(48))
            build()
        }
        hideKeyboard()
        panel.removeAllViews()
        panel.addView(list)
        panel.tag = kind
        panel.isVisible = true
        panel.post { panel.scrollTo(0, scroll) }
        session.setActive(false)
    }

    private fun hideKeyboard() =
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(panel.windowToken, 0)

    private fun hidePanel() {
        hideKeyboard()
        panel.isVisible = false
        session.setActive(true)
    }

    private fun LinearLayout.text(value: String, size: Float, color: Int) {
        addView(TextView(context).apply {
            text = value
            textSize = size
            setTextColor(color)
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(dp(16), dp(4), dp(16), dp(4))
        }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    }

    private fun LinearLayout.row(icon: Int?, label: String, detail: String = "", primary: Boolean = false, action: () -> Unit) {
        val row = LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(46)
            setPadding(dp(14), dp(6), dp(14), dp(6))
            background = pill(if (primary) ACCENT else SURFACE)
            setOnClickListener { action() }
        }
        if (icon != null) {
            row.addView(
                ImageView(context).apply { setImageResource(icon); setColorFilter(Color.WHITE) },
                LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginEnd = dp(10) }
            )
        }
        val texts = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        fun line(value: String, size: Float, color: Int) = texts.addView(TextView(context).apply {
            text = value
            textSize = size
            setTextColor(color)
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
        })
        line(label, 14f, Color.WHITE)
        if (detail.isNotEmpty()) line(detail, 11f, DIM)
        row.addView(texts, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        addView(row, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(4) })
    }

    private fun pill(color: Int) = RippleDrawable(
        ColorStateList.valueOf(Color.argb(60, 255, 255, 255)),
        GradientDrawable().apply { cornerRadius = dp(26).toFloat(); setColor(color) },
        null
    )

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
    private fun host(address: String) = Uri.parse(address).host?.removePrefix("www.") ?: address
    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()

    companion object {
        private const val INPUT = "texto"
        private const val HOME = "home"
        private const val MENU = "menu"
        private const val EDIT = "edit"
        private const val PAGE_WIDTH = 320f
        private val SCHEMES = setOf("http", "https", "about", "data", "blob")
        private val TEXT_SIZES = linkedMapOf(1f to "normal", 1.25f to "grande", 1.5f to "muy grande", 0.85f to "pequeña")
        private val ACCENT = Color.rgb(37, 99, 235)
        private val SURFACE = Color.rgb(28, 30, 38)
        private val DIM = Color.rgb(160, 166, 180)

        private var engine: GeckoRuntime? = null

        /** Un solo motor por proceso */
        private fun runtime(activity: Activity, textSize: Float): GeckoRuntime = engine ?: GeckoRuntime.create(
            activity.applicationContext,
            GeckoRuntimeSettings.Builder()
                // Las webs para teléfono esperan unos 320 puntos de ancho; el reloj tiene unos 230
                .displayDensityOverride(activity.resources.displayMetrics.widthPixels / PAGE_WIDTH)
                .automaticFontSizeAdjustment(false)
                .fontSizeFactor(textSize)
                .preferredColorScheme(GeckoRuntimeSettings.COLOR_SCHEME_DARK)
                .locales(arrayOf("es-CL", "es"))
                .contentBlocking(
                    ContentBlocking.Settings.Builder()
                        .antiTracking(ContentBlocking.AntiTracking.STRICT)
                        .cookieBehavior(ContentBlocking.CookieBehavior.ACCEPT_FIRST_PARTY_AND_ISOLATE_OTHERS)
                        .build()
                )
                .build()
        ).also { engine = it }
    }
}

/** Avisos, preguntas y listas desplegables de las páginas */
private class Prompts(private val activity: Activity, private val site: () -> String) : GeckoSession.PromptDelegate {

    override fun onAlertPrompt(
        session: GeckoSession,
        prompt: GeckoSession.PromptDelegate.AlertPrompt,
    ) = ask(prompt) { _ ->
        setMessage(prompt.message)
        setPositiveButton("Aceptar", null)
    }

    override fun onButtonPrompt(
        session: GeckoSession,
        prompt: GeckoSession.PromptDelegate.ButtonPrompt,
    ) = ask(prompt) { answer ->
        setMessage(prompt.message)
        setPositiveButton("Aceptar") { _, _ ->
            answer(prompt.confirm(GeckoSession.PromptDelegate.ButtonPrompt.Type.POSITIVE))
        }
        setNegativeButton("Cancelar") { _, _ ->
            answer(prompt.confirm(GeckoSession.PromptDelegate.ButtonPrompt.Type.NEGATIVE))
        }
    }

    override fun onTextPrompt(
        session: GeckoSession,
        prompt: GeckoSession.PromptDelegate.TextPrompt,
    ) = ask(prompt) { answer ->
        val field = EditText(activity).apply { setText(prompt.defaultValue) }
        setMessage(prompt.message)
        setView(field)
        setPositiveButton("Aceptar") { _, _ -> answer(prompt.confirm(field.text.toString())) }
    }

    override fun onChoicePrompt(
        session: GeckoSession,
        prompt: GeckoSession.PromptDelegate.ChoicePrompt,
    ): GeckoResult<GeckoSession.PromptDelegate.PromptResponse> {
        // Las opciones pueden venir en grupos
        val choices = prompt.choices.flatMap { it.items?.toList() ?: listOf(it) }.filter { !it.disabled && !it.separator }
        val labels = choices.map { it.label }.toTypedArray()
        return ask(prompt) { answer ->
            setTitle(prompt.title)
            if (prompt.type == GeckoSession.PromptDelegate.ChoicePrompt.Type.MULTIPLE) {
                val checked = BooleanArray(choices.size) { choices[it].selected }
                setMultiChoiceItems(labels, checked) { _, index, value -> checked[index] = value }
                setPositiveButton("Aceptar") { _, _ ->
                    answer(prompt.confirm(choices.filterIndexed { i, _ -> checked[i] }.map { it.id }.toTypedArray()))
                }
            } else {
                setItems(labels) { _, index -> answer(prompt.confirm(choices[index])) }
            }
        }
    }

    /** Muestra el diálogo y responde una sola vez: con lo elegido o, si se cierra, sin nada */
    private fun ask(
        prompt: GeckoSession.PromptDelegate.BasePrompt,
        build: AlertDialog.Builder.(answer: (GeckoSession.PromptDelegate.PromptResponse) -> Unit) -> Unit,
    ): GeckoResult<GeckoSession.PromptDelegate.PromptResponse> {
        val result = GeckoResult<GeckoSession.PromptDelegate.PromptResponse>()
        var answered = false
        val answer = { response: GeckoSession.PromptDelegate.PromptResponse ->
            if (!answered) {
                answered = true
                result.complete(response)
            }
        }
        AlertDialog.Builder(activity)
            .setTitle("${site()} dice:")
            .apply { build(answer) }
            .setOnDismissListener { if (!answered) answer(prompt.dismiss()) }
            .show()
        return result
    }
}
