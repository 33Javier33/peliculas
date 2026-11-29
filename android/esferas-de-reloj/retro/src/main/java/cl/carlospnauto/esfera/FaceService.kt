package cl.carlospnauto.esfera

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.RadialGradient
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.BatteryManager
import android.text.format.DateFormat
import android.view.SurfaceHolder
import androidx.core.content.ContextCompat
import androidx.wear.watchface.CanvasComplicationFactory
import androidx.wear.watchface.CanvasType
import androidx.wear.watchface.ComplicationSlot
import androidx.wear.watchface.ComplicationSlotsManager
import androidx.wear.watchface.DrawMode
import androidx.wear.watchface.Renderer
import androidx.wear.watchface.TapEvent
import androidx.wear.watchface.TapType
import androidx.wear.watchface.WatchFace
import androidx.wear.watchface.WatchFaceService
import androidx.wear.watchface.WatchFaceType
import androidx.wear.watchface.WatchState
import androidx.wear.watchface.complications.ComplicationSlotBounds
import androidx.wear.watchface.complications.DefaultComplicationDataSourcePolicy
import androidx.wear.watchface.complications.SystemDataSources
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.rendering.CanvasComplicationDrawable
import androidx.wear.watchface.complications.rendering.ComplicationDrawable
import androidx.wear.watchface.style.CurrentUserStyleRepository
import cl.carlospnauto.esfera.comun.Action
import cl.carlospnauto.esfera.comun.Brand
import cl.carlospnauto.esfera.comun.Choice
import cl.carlospnauto.esfera.comun.Choices
import cl.carlospnauto.esfera.comun.TimeStyle
import cl.carlospnauto.esfera.comun.FaceConfig
import cl.carlospnauto.esfera.comun.HeartRate
import cl.carlospnauto.esfera.comun.Indicators
import cl.carlospnauto.esfera.comun.Lcd
import cl.carlospnauto.esfera.comun.PhoneNow
import cl.carlospnauto.esfera.comun.PlayerScreen
import cl.carlospnauto.esfera.comun.Shortcuts
import cl.carlospnauto.esfera.comun.Spot
import cl.carlospnauto.esfera.comun.textOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import java.time.ZonedDateTime
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.min

private const val STEPS = 101
private const val TEMP = 102
private const val HEART = 103

private val SCREEN = Choice("pantalla", "Pantalla", listOf("Clásica gris" to 0, "Invertida" to 1, "Luz azul" to 2))
private val DIGITS = Choice(
    "digitos", "Dígitos (invertida)",
    listOf(
        "Naranja" to Color.rgb(255, 122, 26), "Blanco" to Color.rgb(235, 240, 225), "Verde" to Color.rgb(80, 240, 120),
        "Ámbar" to Color.rgb(255, 190, 40), "Cian" to Color.rgb(60, 220, 255), "Rojo" to Color.rgb(255, 50, 50),
    ),
)
private val FRONT = Choice("frente", "Frente", listOf("A color" to 0, "Blanco y negro" to 1))
private val FRAME = Choice(
    "marco", "Marco",
    listOf(
        "Blanco" to Color.rgb(225, 225, 230), "Apagado" to Color.TRANSPARENT, "Naranja" to Color.rgb(255, 130, 30),
        "Azul" to Color.rgb(50, 120, 255), "Rojo" to Color.rgb(230, 40, 40), "Dorado" to Color.rgb(220, 180, 70),
    ),
)
private val TEMPERATURE = Choice("temp", "Temperatura", listOf("Batería °C" to 0, "Batería °F" to 1, "Clima" to 2))
/** Diseño: el retro clásico o el «Gaming» (pantalla negra con dígitos de color y hora con segundos grandes) */
private val DESIGN = Choice("diseno", "Diseño", listOf("Clásico" to 0, "Gaming" to 1))
/** Color de los dígitos y rótulos del diseño Gaming */
private val GAME_COLOR = Choice(
    "gcolor", "Color (Gaming)",
    listOf(
        "Verde neón" to Color.rgb(170, 255, 60), "Cian" to Color.rgb(60, 230, 255), "Naranja" to Color.rgb(255, 140, 30),
        "Ámbar" to Color.rgb(255, 200, 50), "Rojo" to Color.rgb(255, 60, 60), "Violeta" to Color.rgb(190, 120, 255), "Blanco" to Color.rgb(235, 240, 230),
    ),
)
/** Marco del diseño Gaming: negro (sin luz alrededor) o del color elegido */
private val GAME_FRAME = Choice(
    "gmarco", "Marco (Gaming)",
    listOf("Negro" to 0, "Gris" to 1, "Del color elegido" to 2, "Sin marco" to 3),
)

object Config : FaceConfig {
    override val slots = listOf(STEPS to "Pasos", TEMP to "Clima (si eliges «Clima»)", HEART to "Ritmo cardíaco")
    override val spots = listOf(
        Spot(0f, -0.80f, Action.MEDIA, "Acceso de arriba (con ícono)", hit = 0.12f),
        Spot(-0.64f, -0.64f, Action.MUSIC, "Esquina arriba izquierda", hit = 0.15f),
        Spot(0.64f, -0.64f, Action.ALARMS, "Esquina arriba derecha", hit = 0.15f),
        Spot(-0.64f, 0.64f, Action.TIMER, "Esquina abajo izquierda", hit = 0.15f),
        Spot(0.64f, 0.64f, Action.SETTINGS, "Esquina abajo derecha", hit = 0.15f),
        Spot(-0.49f, -0.31f, Action.SETTINGS, "Ícono de la pantalla", hit = 0.08f),
        // Botones rotulados del frente (LIGHT enciende la luz de la pantalla)
        Spot(-0.545f, 0.41f, Action.ALARMS, "Botón SCH", hit = 0.08f),
        Spot(0.545f, 0.41f, Action.MUSIC, "Botón TEL", hit = 0.08f),
        Spot(-0.70f, -0.30f, Action.SETTINGS, "Botón ADJUST", hit = 0.09f),
        Spot(0.70f, 0.22f, Action.TIMER, "Botón MEMO", hit = 0.09f),
    )
    override val choices = listOf(DESIGN, SCREEN, DIGITS, FRONT, FRAME, TEMPERATURE, GAME_COLOR, GAME_FRAME, PhoneNow.CHOICE, TimeStyle.CHOICE)
    override val heartRate = true
}

class FaceService : WatchFaceService() {

    override fun createComplicationSlotsManager(currentUserStyleRepository: CurrentUserStyleRepository): ComplicationSlotsManager {
        // Los datos se escriben con las letras de la esfera; el círculo solo da el valor y abre su app al tocarlo
        val factory = CanvasComplicationFactory { watchState, listener -> CanvasComplicationDrawable(ComplicationDrawable(this), watchState, listener) }
        val types = listOf(ComplicationType.SHORT_TEXT, ComplicationType.RANGED_VALUE)
        fun slot(id: Int, policy: DefaultComplicationDataSourcePolicy, b: RectF) =
            ComplicationSlot.createRoundRectComplicationSlotBuilder(id, factory, types, policy, ComplicationSlotBounds(b)).build()
        val slots = listOf(
            slot(STEPS, DefaultComplicationDataSourcePolicy(SystemDataSources.DATA_SOURCE_STEP_COUNT, ComplicationType.SHORT_TEXT), RectF(0.20f, 0.75f, 0.38f, 0.81f)),
            slot(TEMP, DefaultComplicationDataSourcePolicy(), RectF(0.39f, 0.75f, 0.54f, 0.81f)),
            slot(HEART, DefaultComplicationDataSourcePolicy(), RectF(0.68f, 0.75f, 0.80f, 0.81f)),
        )
        return ComplicationSlotsManager(slots, currentUserStyleRepository)
    }

    override suspend fun createWatchFace(
        surfaceHolder: SurfaceHolder,
        watchState: WatchState,
        complicationSlotsManager: ComplicationSlotsManager,
        currentUserStyleRepository: CurrentUserStyleRepository,
    ): WatchFace {
        val renderer = RetroRenderer(this, surfaceHolder, watchState, complicationSlotsManager, currentUserStyleRepository)
        return WatchFace(WatchFaceType.DIGITAL, renderer).setTapListener(object : WatchFace.TapListener {
            override fun onTapEvent(tapType: Int, tapEvent: TapEvent, complicationSlot: ComplicationSlot?) {
                if (tapType != TapType.UP || complicationSlot != null) return
                // Modo reproductor: los botones de la pantalla controlan la música del teléfono
                if (renderer.playerTap(tapEvent.xPos, tapEvent.yPos)) return
                // LIGHT: la luz de la pantalla por 3 segundos (como en los relojes de cristal líquido)
                if (renderer.isLight(tapEvent.xPos, tapEvent.yPos)) return renderer.light()
                val i = Shortcuts.hit(Config.spots, renderer.lastBounds, tapEvent.xPos, tapEvent.yPos)
                if (i >= 0) Shortcuts.open(this@FaceService, i, Config.spots[i])
            }
        })
    }
}

class RetroAssets : Renderer.SharedAssets {
    override fun onDestroy() {}
}

/** Reloj digital retro con pantalla de cristal líquido, marco octogonal y botones rotulados */
class RetroRenderer(
    private val context: Context,
    surfaceHolder: SurfaceHolder,
    watchState: WatchState,
    private val complications: ComplicationSlotsManager,
    currentUserStyleRepository: CurrentUserStyleRepository,
) : Renderer.CanvasRenderer2<RetroAssets>(surfaceHolder, currentUserStyleRepository, watchState, CanvasType.HARDWARE, 1000L, false) {

    override suspend fun createSharedAssets() = RetroAssets()

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeJoin = Paint.Join.ROUND; strokeCap = Paint.Cap.ROUND }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        textScaleX = 1.12f
    }
    private val path = Path()
    private val battery = context.getSystemService(BatteryManager::class.java)
    private val heart = HeartRate(context)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    var lastBounds = Rect()
        private set

    private var tempAt = 0L
    private var lightUntil = 0L

    fun isLight(x: Int, y: Int): Boolean {
        val b = lastBounds
        if (b.isEmpty) return false
        val r = min(b.width(), b.height()) / 2f
        return kotlin.math.hypot(x - (b.exactCenterX() + r * 0.70f), y - (b.exactCenterY() - r * 0.30f)) < r * 0.10f
    }

    fun light() {
        lightUntil = System.currentTimeMillis() + 3000
        invalidate()
    }
    private var batteryTemp = Float.NaN

    init {
        scope.launch {
            watchState.isAmbient.combine(watchState.isVisible) { ambient, visible -> ambient != true && visible == true }
                .collect { heart.update(it) }
        }
    }

    // ===== Modo reproductor (lo que suena en PulsoMusic del teléfono) =====
    private val redraw: () -> Unit = { invalidate() }
    private var playerLcd: RectF? = null

    init {
        PhoneNow.start(context, redraw)
    }

    /** Toque en los botones del reproductor (◄ anterior, ►‖ reproducir/pausar, ►| siguiente) */
    fun playerTap(x: Int, y: Int): Boolean {
        val lcd = playerLcd ?: return false
        if (!PhoneNow.enabled(context) || !lcd.contains(x.toFloat(), y.toFloat())) return false
        val s = PhoneNow.state ?: return false
        val b = lastBounds
        val r = min(b.width(), b.height()) / 2f
        val a = if (PhoneNow.active(context)) PlayerScreen.hit(lcd, r, x.toFloat(), y.toFloat(), s) else null
        // Botón del reproductor, o tocar la pantalla para cambiar entre la vista normal y el reproductor
        if (a != null) PhoneNow.command(context, a) else if (!PhoneNow.toggleView(context)) return false
        invalidate()
        return true
    }

    override fun onDestroy() {
        PhoneNow.stop(context, redraw)
        heart.stop()
        scope.cancel()
        super.onDestroy()
    }

    /** Temperatura de la batería (se lee cada 30 s) */
    private fun batteryTemperature(): Float {
        val now = System.currentTimeMillis()
        if (now - tempAt > 30_000) {
            tempAt = now
            val i: Intent? = runCatching {
                ContextCompat.registerReceiver(context, null, IntentFilter(Intent.ACTION_BATTERY_CHANGED), ContextCompat.RECEIVER_NOT_EXPORTED)
            }.getOrNull()
            val t = i?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
            if (t != Int.MIN_VALUE) batteryTemp = t / 10f
        }
        return batteryTemp
    }

    /**
     * Frente: recto arriba y abajo, y los costados curvos siguiendo el borde de la pantalla (como un
     * reloj redondo); las esquinas pasan suave de la recta a la curva.
     */
    private fun framePath(cx: Float, cy: Float, r: Float) {
        val side = 0.92f
        val topE = 0.65f
        val botE = 0.64f
        val sy = 0.50f
        val ang = Math.toDegrees(kotlin.math.asin((sy / side).toDouble())).toFloat()
        val sx = kotlin.math.sqrt(side * side - sy * sy)
        val th = Math.toRadians(ang.toDouble())
        fun corner(edge: Float) = sx - kotlin.math.sin(th).toFloat() * ((edge - sy) / kotlin.math.cos(th).toFloat())
        val ct = corner(topE)
        val cb = corner(botE)
        fun X(v: Float) = cx + v * r
        fun Y(v: Float) = cy + v * r
        val oval = RectF(X(-side), Y(-side), X(side), Y(side))
        path.reset()
        path.moveTo(X(-(ct - 0.09f)), Y(-topE))
        path.lineTo(X(ct - 0.09f), Y(-topE))
        path.quadTo(X(ct), Y(-topE), X(sx), Y(-sy))
        path.arcTo(oval, -ang, ang * 2, false)
        path.quadTo(X(cb), Y(botE), X(cb - 0.09f), Y(botE))
        path.lineTo(X(-(cb - 0.09f)), Y(botE))
        path.quadTo(X(-cb), Y(botE), X(-sx), Y(sy))
        path.arcTo(oval, 180f - ang, ang * 2, false)
        path.quadTo(X(-ct), Y(-topE), X(-(ct - 0.09f)), Y(-topE))
        path.close()
    }

    private fun vertical(canvas: Canvas, s: String, x: Float, y: Float, size: Float, color: Int, deg: Float) {
        canvas.save()
        canvas.rotate(deg, x, y)
        label.textSize = size
        label.color = color
        canvas.drawText(s, x, y + size * 0.36f, label)
        canvas.restore()
    }

    override fun render(canvas: Canvas, bounds: Rect, zonedDateTime: ZonedDateTime, sharedAssets: RetroAssets) {
        if (Choices.value(context, DESIGN) == 1) return renderGaming(canvas, bounds, zonedDateTime)
        val ambient = renderParameters.drawMode == DrawMode.AMBIENT
        lastBounds = Rect(bounds)
        val cx = bounds.exactCenterX()
        val cy = bounds.exactCenterY()
        val r = min(bounds.width(), bounds.height()) / 2f
        val t = zonedDateTime
        val loc = Locale.getDefault()
        val color = Choices.value(context, FRONT) == 0 && !ambient
        val yellow = if (color) Color.rgb(250, 215, 40) else Color.rgb(220, 220, 220)
        val sky = if (color) Color.rgb(90, 190, 255) else Color.rgb(220, 220, 220)
        val white = if (ambient) Color.GRAY else Color.rgb(235, 235, 235)
        canvas.drawColor(Color.BLACK)
        if (!ambient) {
            // Fondo azul muy oscuro, como la caja del reloj
            fill.shader = RadialGradient(cx, cy - r * 0.2f, r * 1.1f, Color.rgb(20, 30, 44), Color.rgb(6, 9, 14), Shader.TileMode.CLAMP)
            canvas.drawCircle(cx, cy, r, fill)
            fill.shader = null
        }

        // Marco del frente
        val frame = Choices.value(context, FRAME)
        if (Color.alpha(frame) > 0) {
            framePath(cx, cy, r)
            if (!ambient) {
                // Sombra suave por fuera para que se vea en relieve
                stroke.color = Color.argb(120, 0, 0, 0)
                stroke.strokeWidth = r * 0.045f
                canvas.drawPath(path, stroke)
            }
            stroke.color = if (ambient) Color.rgb(90, 90, 90) else frame
            stroke.strokeWidth = r * 0.02f
            canvas.drawPath(path, stroke)
        }

        // Acceso de arriba con su ícono (PulsoMedia por defecto), discreto en gris
        if (!ambient) {
            val top = Config.spots[0]
            Shortcuts.draw(canvas, context, Shortcuts.get(context, 0, top), cx + top.x * r, cy + top.y * r, r * 0.055f, Color.rgb(200, 205, 210), true)
        }

        // Rótulos del frente
        if (!ambient) {
            label.textAlign = Paint.Align.LEFT
            label.textSize = r * 0.078f
            label.color = Color.WHITE
            canvas.drawText("C.P.NAUTO", cx - r * 0.60f, cy - r * 0.50f, label)
            label.textAlign = Paint.Align.RIGHT
            label.textSize = r * 0.062f
            label.color = yellow
            canvas.drawText("DATA PULSO 50", cx + r * 0.60f, cy - r * 0.50f, label)
            label.textAlign = Paint.Align.CENTER
            label.textSize = r * 0.055f
            label.color = sky
            label.letterSpacing = 0.1f
            canvas.drawText("WATER RESIST", cx, cy - r * 0.425f, label)
            label.letterSpacing = 0f
            vertical(canvas, "ADJUST", cx - r * 0.70f, cy - r * 0.30f, r * 0.045f, white, 90f)
            vertical(canvas, "SELECT/MODE", cx - r * 0.70f, cy + r * 0.05f, r * 0.045f, yellow, 90f)
            vertical(canvas, "LIGHT", cx + r * 0.70f, cy - r * 0.30f, r * 0.045f, white, -90f)
            vertical(canvas, "◄ SET ►", cx + r * 0.70f, cy - r * 0.04f, r * 0.045f, yellow, -90f)
            vertical(canvas, "MEMO", cx + r * 0.70f, cy + r * 0.22f, r * 0.045f, white, -90f)
        }

        // Pantalla de cristal líquido
        val lit = !ambient && System.currentTimeMillis() < lightUntil
        // Siempre activa: la pantalla clásica gris, pero tenue (poca luz)
        val mode = if (ambient) 3 else if (lit) 2 else Choices.value(context, SCREEN)
        val lcd = RectF(cx - r * 0.61f, cy - r * 0.39f, cx + r * 0.61f, cy + r * 0.335f)
        val on: Int
        val ghost: Int
        when (mode) {
            0 -> {
                fill.shader = LinearGradient(lcd.left, lcd.top, lcd.left, lcd.bottom, Color.rgb(176, 186, 166), Color.rgb(140, 152, 134), Shader.TileMode.CLAMP)
                on = Color.rgb(22, 34, 40)
                ghost = Color.argb(28, 22, 34, 40)
            }
            3 -> {
                fill.shader = LinearGradient(lcd.left, lcd.top, lcd.left, lcd.bottom, Color.rgb(62, 68, 58), Color.rgb(48, 54, 46), Shader.TileMode.CLAMP)
                on = Color.rgb(8, 12, 14)
                ghost = Color.argb(18, 8, 12, 14)
            }
            2 -> {
                fill.shader = LinearGradient(lcd.left, lcd.top, lcd.left, lcd.bottom, Color.rgb(110, 220, 250), Color.rgb(60, 185, 235), Shader.TileMode.CLAMP)
                on = Color.rgb(10, 28, 42)
                ghost = Color.argb(34, 10, 28, 42)
            }
            else -> {
                fill.shader = null
                fill.color = if (ambient) Color.BLACK else Color.rgb(12, 22, 24)
                on = if (ambient) Color.rgb(170, 170, 170) else Choices.value(context, DIGITS)
                ghost = if (ambient) 0 else Color.argb(26, Color.red(on), Color.green(on), Color.blue(on))
            }
        }
        if (!ambient) {
            // Borde hundido de la pantalla
            stroke.color = Color.rgb(4, 6, 9)
            stroke.strokeWidth = r * 0.03f
            canvas.drawRoundRect(lcd, r * 0.06f, r * 0.06f, stroke)
        }
        canvas.drawRoundRect(lcd, r * 0.06f, r * 0.06f, fill)
        fill.shader = null
        if (lit) {
            // Luz encendida: brillo que sale del centro de la pantalla
            fill.shader = RadialGradient(lcd.centerX(), lcd.centerY(), lcd.width() * 0.6f, Color.argb(120, 220, 255, 255), Color.TRANSPARENT, Shader.TileMode.CLAMP)
            canvas.drawRoundRect(lcd, r * 0.06f, r * 0.06f, fill)
            fill.shader = null
        }
        if (!ambient) {
            // Reflejo del cristal: una franja de luz en diagonal
            canvas.save()
            canvas.clipRect(lcd)
            fill.shader = LinearGradient(lcd.left, lcd.top, lcd.left + lcd.width() * 0.55f, lcd.top + lcd.height() * 0.9f,
                intArrayOf(Color.TRANSPARENT, Color.argb(38, 255, 255, 255), Color.argb(10, 255, 255, 255), Color.TRANSPARENT),
                floatArrayOf(0.25f, 0.42f, 0.55f, 0.7f), Shader.TileMode.CLAMP)
            canvas.drawRect(lcd, fill)
            fill.shader = null
            canvas.restore()
            // Sombra del cristal en la parte de arriba
            fill.shader = LinearGradient(lcd.left, lcd.top, lcd.left, lcd.top + lcd.height() * 0.16f, Color.argb(70, 0, 0, 0), Color.TRANSPARENT, Shader.TileMode.CLAMP)
            canvas.drawRoundRect(lcd, r * 0.06f, r * 0.06f, fill)
            fill.shader = null
            stroke.color = Color.argb(40, 255, 255, 255)
            stroke.strokeWidth = r * 0.004f
            canvas.drawRoundRect(lcd, r * 0.06f, r * 0.06f, stroke)
        }

        // Íconos de la pantalla: nivel (barritas), «memo» y campana apagados
        val pct = battery?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        // Modo reproductor: la pantalla muestra lo que suena en el teléfono
        playerLcd = RectF(lcd)
        val playing = PhoneNow.state?.takeIf { PhoneNow.active(context) }
        if (playing != null) {
            PlayerScreen.draw(canvas, lcd, r, t, DateFormat.is24HourFormat(context), playing, on, ghost, on, Color.argb(200, Color.red(on), Color.green(on), Color.blue(on)), ambient)
        } else {
        if (!ambient) {
            for (k in 0 until 5) {
                fill.color = if (pct >= 0 && pct >= k * 20 + 10) on else ghost
                val bx = cx - r * 0.55f + k * r * 0.03f
                canvas.drawRect(bx, cy - r * 0.34f, bx + r * 0.018f, cy - r * 0.28f, fill)
            }
            label.textAlign = Paint.Align.LEFT
            label.textSize = r * 0.04f
            label.color = ghost
            canvas.drawText("memo", cx - r * 0.55f, cy - r * 0.23f, label)
        }

        // Fila 1: día de la semana y año ('25) en puntos
        val dow = t.dayOfWeek.getDisplayName(TextStyle.SHORT, loc).replace(".", "").take(3)
        val top = "$dow '${"%02d".format(t.year % 100)}"
        val p = r * 0.02f
        Lcd.dots(canvas, top, lcd.right - r * 0.05f - Lcd.dotsWidth(top, p), cy - r * 0.355f, p, on, ghost)
        stroke.color = if (mode == 1) Color.argb(60, 255, 255, 255) else Color.argb(90, 0, 0, 0)
        stroke.strokeWidth = r * 0.005f
        if (!ambient) canvas.drawLine(lcd.left + r * 0.03f, cy - r * 0.18f, lcd.right - r * 0.03f, cy - r * 0.18f, stroke)

        // Fila 2: fecha (día-mes) sobre «8» apagados
        val date = "${t.dayOfMonth}-${t.monthValue}"
        Lcd.row(canvas, date, lcd.right - r * 0.04f, cy - r * 0.155f, r * 0.08f, r * 0.12f, r * 0.025f, 8, on, ghost)

        // Fila 3: hora grande, segundos chicos e indicador P / 24
        val is24 = DateFormat.is24HourFormat(context)
        val h = if (is24) "%02d".format(t.hour) else (if (t.hour % 12 == 0) 12 else t.hour % 12).toString().padStart(2, ' ')
        val dw = r * 0.14f
        val dh = r * 0.25f
        val y3 = cy + r * 0.035f
        val x0 = cx - r * 0.44f
        val m = "%02d".format(t.minute)
        if (TimeStyle.custom(context)) TimeStyle.draw(context, canvas, h, m, RectF(x0, y3, x0 + dw * 4.95f, y3 + dh), on, ghost)
        else {
        Lcd.digit(canvas, h[0], x0, y3, dw, dh, on, ghost)
        Lcd.digit(canvas, h[1], x0 + dw * 1.2f, y3, dw, dh, on, ghost)
        Lcd.colon(canvas, x0 + dw * 2.42f, y3, dh, r * 0.018f, on)
        Lcd.digit(canvas, m[0], x0 + dw * 2.75f, y3, dw, dh, on, ghost)
        Lcd.digit(canvas, m[1], x0 + dw * 3.95f, y3, dw, dh, on, ghost)
        }
        run {
            // En bajo consumo los segundos quedan en 00 (no se borran) y vuelven a correr al encender
            val s = if (ambient) "00" else "%02d".format(t.second)
            val sw = r * 0.085f
            val sh = r * 0.16f
            Lcd.digit(canvas, s[0], cx + r * 0.33f, y3 + dh - sh, sw, sh, on, ghost)
            Lcd.digit(canvas, s[1], cx + r * 0.33f + sw * 1.25f, y3 + dh - sh, sw, sh, on, ghost)
            label.textAlign = Paint.Align.CENTER
            label.textSize = r * 0.04f
            label.color = ghost
            canvas.drawText("BATTERY", cx + r * 0.44f, y3 + r * 0.035f, label)
        }
        label.textAlign = Paint.Align.CENTER
        label.textSize = r * 0.055f
        if (is24) {
            label.color = on
            canvas.drawText("24", cx - r * 0.52f, y3 + r * 0.06f, label)
        } else {
            label.color = if (t.hour >= 12) on else ghost
            canvas.drawText("P", cx - r * 0.52f, y3 + r * 0.06f, label)
        }

        }

        if (ambient) return

        // Medidor de «SELECT/MODE»: la batería en puntos
        for (k in 0 until 8) {
            fill.color = if (pct >= 0 && pct >= (7 - k) * 12.5f) sky else Color.rgb(60, 70, 80)
            canvas.drawRect(cx - r * 0.645f, cy - r * 0.08f + k * r * 0.03f, cx - r * 0.625f, cy - r * 0.08f + k * r * 0.03f + r * 0.018f, fill)
        }

        // Botones de abajo
        val blue = if (color) Color.rgb(30, 70, 190) else Color.rgb(70, 70, 70)
        val navy = if (color) Color.rgb(28, 34, 90) else Color.rgb(45, 45, 45)
        val by0 = cy + r * 0.37f
        val by1 = cy + r * 0.45f
        fun lighter(c: Int, k: Int) = Color.rgb((Color.red(c) + k).coerceAtMost(255), (Color.green(c) + k).coerceAtMost(255), (Color.blue(c) + k).coerceAtMost(255))
        fill.shader = LinearGradient(0f, by0, 0f, by1, lighter(blue, 60), blue, Shader.TileMode.CLAMP)
        canvas.drawRoundRect(RectF(cx - r * 0.66f, by0, cx - r * 0.43f, by1), r * 0.014f, r * 0.014f, fill)
        canvas.drawRoundRect(RectF(cx + r * 0.43f, by0, cx + r * 0.66f, by1), r * 0.014f, r * 0.014f, fill)
        fill.shader = LinearGradient(0f, by0, 0f, by1, lighter(navy, 40), navy, Shader.TileMode.CLAMP)
        canvas.drawRoundRect(RectF(cx - r * 0.41f, by0, cx + r * 0.41f, by1), r * 0.008f, r * 0.008f, fill)
        fill.shader = null
        label.textAlign = Paint.Align.CENTER
        label.textSize = r * 0.05f
        label.color = Color.WHITE
        canvas.drawText("SCH", cx - r * 0.545f, cy + r * 0.43f, label)
        canvas.drawText("TEL", cx + r * 0.545f, cy + r * 0.43f, label)
        label.textSize = r * 0.065f
        label.color = yellow
        label.letterSpacing = 0.06f
        canvas.drawText("WORLD TIME", cx, cy + r * 0.435f, label)
        label.letterSpacing = 0f

        // Fila de datos: pasos · temperatura · batería · ritmo
        val steps = complications.textOf(STEPS, context.resources) ?: "--"
        val tempMode = Choices.value(context, TEMPERATURE)
        val temp = when (tempMode) {
            2 -> complications.textOf(TEMP, context.resources) ?: "--"
            else -> batteryTemperature().let { c ->
                if (c.isNaN()) "--" else if (tempMode == 1) "${(c * 9 / 5 + 32).toInt()}°F" else "${c.toInt()}°C"
            }
        }
        val hr = complications.textOf(HEART, context.resources) ?: heart.bpm.takeIf { it > 0 }?.toString() ?: "--"
        val y = cy + r * 0.56f
        label.textSize = r * 0.075f
        label.color = Color.WHITE
        label.textAlign = Paint.Align.LEFT
        // Pasos (con unas huellas de puntos)
        fill.color = Color.WHITE
        for (k in 0 until 3) canvas.drawCircle(cx - r * 0.56f + k * r * 0.022f, y - r * 0.01f - k * r * 0.012f, r * 0.007f, fill)
        canvas.drawText(steps, cx - r * 0.48f, y, label)
        // Termómetro / pila / corazón
        val tx = cx - r * 0.18f
        stroke.color = Color.WHITE
        stroke.strokeWidth = r * 0.008f
        canvas.drawRoundRect(RectF(tx, y - r * 0.06f, tx + r * 0.03f, y), r * 0.006f, r * 0.006f, stroke)
        canvas.drawText(temp, tx + r * 0.045f, y, label)
        val bxx = cx + r * 0.13f
        fill.color = Color.WHITE
        canvas.drawRect(bxx, y - r * 0.055f, bxx + r * 0.028f, y, fill)
        canvas.drawRect(bxx + r * 0.008f, y - r * 0.064f, bxx + r * 0.02f, y - r * 0.055f, fill)
        canvas.drawText(if (pct >= 0) "$pct%" else "--", bxx + r * 0.04f, y, label)
        val hx = cx + r * 0.40f
        path.reset()
        val hs = r * 0.03f
        val hy = y - r * 0.03f
        path.moveTo(hx, hy + hs * 0.9f)
        path.cubicTo(hx - hs * 1.6f, hy - hs * 0.1f, hx - hs * 0.8f, hy - hs * 1.3f, hx, hy - hs * 0.45f)
        path.cubicTo(hx + hs * 0.8f, hy - hs * 1.3f, hx + hs * 1.6f, hy - hs * 0.1f, hx, hy + hs * 0.9f)
        path.close()
        fill.color = if (color) Color.rgb(240, 70, 60) else Color.WHITE
        canvas.drawPath(path, fill)
        canvas.drawText(hr, hx + r * 0.05f, y, label)
        label.textAlign = Paint.Align.CENTER

        Brand.draw(canvas, cx, cy + r * 0.78f, r * 0.032f, Color.rgb(120, 120, 120))
    }

    private fun a(c: Int, alpha: Int) = Color.argb(alpha, Color.red(c), Color.green(c), Color.blue(c))

    private fun heartPath(x: Float, y: Float, s: Float) {
        path.reset()
        path.moveTo(x, y + s * 0.9f)
        path.cubicTo(x - s * 1.6f, y - s * 0.1f, x - s * 0.8f, y - s * 1.3f, x, y - s * 0.45f)
        path.cubicTo(x + s * 0.8f, y - s * 1.3f, x + s * 1.6f, y - s * 0.1f, x, y + s * 0.9f)
        path.close()
    }

    /**
     * Diseño «Gaming»: el mismo reloj retro, con pantalla negra y dígitos de color, ícono de señal,
     * día y año en puntos, fecha, hora con segundos grandes y los botones oscuros con letras de color.
     * Sin luz alrededor: el marco es negro (configurable).
     */
    private fun renderGaming(canvas: Canvas, bounds: Rect, t: ZonedDateTime) {
        val ambient = renderParameters.drawMode == DrawMode.AMBIENT
        lastBounds = Rect(bounds)
        val cx = bounds.exactCenterX()
        val cy = bounds.exactCenterY()
        val r = min(bounds.width(), bounds.height()) / 2f
        val loc = Locale.getDefault()
        val acc = Choices.value(context, GAME_COLOR)
        val sky = Color.rgb(120, 200, 220)
        val white = Color.rgb(225, 228, 222)
        canvas.drawColor(Color.BLACK)

        // Caja del reloj: negra, apenas más clara al centro
        fill.shader = RadialGradient(cx, cy - r * 0.2f, r * 1.1f, Color.rgb(16, 18, 16), Color.rgb(4, 5, 4), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, r, fill)
        fill.shader = null

        // Marco: negro con borde fino (sin la luz de alrededor), gris o del color elegido
        val frameMode = Choices.value(context, GAME_FRAME)
        if (frameMode != 3) {
            framePath(cx, cy, r)
            stroke.color = Color.argb(150, 0, 0, 0)
            stroke.strokeWidth = r * 0.05f
            canvas.drawPath(path, stroke)
            stroke.color = when (frameMode) {
                0 -> Color.rgb(34, 36, 34)
                1 -> Color.rgb(120, 124, 120)
                else -> acc
            }
            stroke.strokeWidth = r * 0.03f
            canvas.drawPath(path, stroke)
            stroke.color = Color.argb(50, 255, 255, 255)
            stroke.strokeWidth = r * 0.004f
            canvas.drawPath(path, stroke)
        }

        // Acceso de arriba con su ícono
        val top0 = Config.spots[0]
        Shortcuts.draw(canvas, context, Shortcuts.get(context, 0, top0), cx + top0.x * r, cy + top0.y * r, r * 0.055f, Color.rgb(200, 205, 210), true)

        // Rótulos del frente
        label.textAlign = Paint.Align.LEFT
        label.textSize = r * 0.078f
        label.color = Color.WHITE
        canvas.drawText("C.P.NAUTO", cx - r * 0.60f, cy - r * 0.50f, label)
        label.textAlign = Paint.Align.RIGHT
        label.textSize = r * 0.064f
        label.color = acc
        canvas.drawText("GAMING TIMER", cx + r * 0.60f, cy - r * 0.50f, label)
        label.textAlign = Paint.Align.CENTER
        label.textSize = r * 0.055f
        label.color = sky
        label.letterSpacing = 0.1f
        canvas.drawText("WATER RESIST", cx, cy - r * 0.425f, label)
        label.letterSpacing = 0f
        vertical(canvas, "ADJUST", cx - r * 0.70f, cy - r * 0.30f, r * 0.045f, white, 90f)
        vertical(canvas, "SELECT/MODE", cx - r * 0.70f, cy + r * 0.07f, r * 0.045f, acc, 90f)
        vertical(canvas, "LIGHT", cx + r * 0.70f, cy - r * 0.30f, r * 0.045f, white, -90f)
        vertical(canvas, "◄ SET ►", cx + r * 0.70f, cy - r * 0.04f, r * 0.045f, acc, -90f)
        vertical(canvas, "MEMO", cx + r * 0.70f, cy + r * 0.22f, r * 0.045f, white, -90f)

        // Pantalla negra
        val lit = !ambient && System.currentTimeMillis() < lightUntil
        val lcd = RectF(cx - r * 0.61f, cy - r * 0.39f, cx + r * 0.61f, cy + r * 0.335f)
        stroke.color = Color.rgb(2, 3, 2)
        stroke.strokeWidth = r * 0.03f
        canvas.drawRoundRect(lcd, r * 0.05f, r * 0.05f, stroke)
        fill.color = Color.rgb(6, 9, 6)
        canvas.drawRoundRect(lcd, r * 0.05f, r * 0.05f, fill)
        if (lit) {
            fill.shader = RadialGradient(lcd.centerX(), lcd.centerY(), lcd.width() * 0.6f, a(acc, 70), Color.TRANSPARENT, Shader.TileMode.CLAMP)
            canvas.drawRoundRect(lcd, r * 0.05f, r * 0.05f, fill)
            fill.shader = null
        }
        stroke.color = Color.argb(45, 255, 255, 255)
        stroke.strokeWidth = r * 0.004f
        canvas.drawRoundRect(lcd, r * 0.05f, r * 0.05f, stroke)
        val on = acc
        val ghost = a(acc, 22)
        // Los dígitos brillan un poco, como en la foto
        fun glowOn() { if (!ambient) fill.setShadowLayer(r * 0.02f, 0f, 0f, a(acc, 160)) }

        playerLcd = RectF(lcd)
        val playingNow = PhoneNow.state?.takeIf { PhoneNow.active(context) }
        if (playingNow != null) {
            PlayerScreen.draw(canvas, lcd, r, t, DateFormat.is24HourFormat(context), playingNow, on, ghost, acc, white, ambient)
        } else {
        // Ícono de señal: barra y ondas (encendido con conexión)
        val online = Indicators.online(context)
        val sigC = if (online) on else ghost
        fill.color = sigC
        canvas.drawRoundRect(RectF(cx - r * 0.55f, cy - r * 0.335f, cx - r * 0.52f, cy - r * 0.285f), r * 0.006f, r * 0.006f, fill)
        stroke.color = sigC
        stroke.strokeWidth = r * 0.011f
        stroke.strokeCap = Paint.Cap.BUTT
        for (k in 0 until 4) {
            val rad = r * (0.03f + k * 0.018f)
            canvas.drawArc(RectF(cx - r * 0.51f - rad, cy - r * 0.31f - rad, cx - r * 0.51f + rad, cy - r * 0.31f + rad), -35f, 70f, false, stroke)
        }
        stroke.strokeCap = Paint.Cap.ROUND

        // Fila 1: día y año en puntos
        val dow = t.dayOfWeek.getDisplayName(TextStyle.SHORT, loc).replace(".", "").take(3)
        val top = "$dow '${"%02d".format(t.year % 100)}"
        val p = r * 0.021f
        Lcd.dots(canvas, top, lcd.right - r * 0.05f - Lcd.dotsWidth(top, p), cy - r * 0.355f, p, on, ghost)

        // Fila 2: fecha (día-mes)
        Lcd.row(canvas, "${t.dayOfMonth}-${t.monthValue}", lcd.right - r * 0.05f, cy - r * 0.16f, r * 0.075f, r * 0.12f, r * 0.03f, 5, on, ghost)

        // Fila 3: hora con segundos, todos grandes (00:00:00) y P / 24
        val is24 = DateFormat.is24HourFormat(context)
        val h = if (is24) "%02d".format(t.hour) else (if (t.hour % 12 == 0) 12 else t.hour % 12).toString().padStart(2, ' ')
        val m = "%02d".format(t.minute)
        val sec = if (ambient) "00" else "%02d".format(t.second)
        val dw = r * 0.115f
        val dh = r * 0.235f
        val y3 = cy + r * 0.045f
        var x = cx - r * 0.47f
        val step = dw * 1.22f
        val colonGap = dw * 0.62f
        fill.color = on
        glowOn()
        Lcd.digit(canvas, h[0], x, y3, dw, dh, on, ghost); x += step
        Lcd.digit(canvas, h[1], x, y3, dw, dh, on, ghost); x += step
        Lcd.colon(canvas, x + colonGap * 0.25f, y3, dh, r * 0.016f, on); x += colonGap
        Lcd.digit(canvas, m[0], x, y3, dw, dh, on, ghost); x += step
        Lcd.digit(canvas, m[1], x, y3, dw, dh, on, ghost); x += step
        if (!ambient) Lcd.colon(canvas, x + colonGap * 0.25f, y3, dh, r * 0.016f, on)
        x += colonGap
        val sw = dw * 0.88f
        val sh = dh * 0.88f
        Lcd.digit(canvas, sec[0], x, y3 + dh - sh, sw, sh, on, ghost); x += sw * 1.22f
        Lcd.digit(canvas, sec[1], x, y3 + dh - sh, sw, sh, on, ghost)
        fill.clearShadowLayer()
        label.textAlign = Paint.Align.CENTER
        label.textSize = r * 0.055f
        label.color = if (is24 || t.hour >= 12) on else ghost
        canvas.drawText(if (is24) "24" else "P", cx - r * 0.53f, y3 + r * 0.05f, label)

        }

        // Medidor de «SELECT/MODE»: la batería en cuadritos
        val pct = battery?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        for (k in 0 until 9) {
            fill.color = if (pct >= 0 && pct >= (8 - k) * 11.1f) on else a(acc, 50)
            canvas.drawRect(cx - r * 0.655f, cy - r * 0.10f + k * r * 0.03f, cx - r * 0.633f, cy - r * 0.10f + k * r * 0.03f + r * 0.019f, fill)
        }

        // Botones de abajo: oscuros con letras de color
        val by0 = cy + r * 0.37f
        val by1 = cy + r * 0.45f
        fill.color = Color.rgb(20, 26, 30)
        canvas.drawRoundRect(RectF(cx - r * 0.66f, by0, cx - r * 0.43f, by1), r * 0.012f, r * 0.012f, fill)
        canvas.drawRoundRect(RectF(cx + r * 0.43f, by0, cx + r * 0.66f, by1), r * 0.012f, r * 0.012f, fill)
        canvas.drawRoundRect(RectF(cx - r * 0.41f, by0, cx + r * 0.41f, by1), r * 0.008f, r * 0.008f, fill)
        label.textAlign = Paint.Align.CENTER
        label.textSize = r * 0.05f
        label.color = on
        canvas.drawText("SCH", cx - r * 0.545f, cy + r * 0.43f, label)
        canvas.drawText("TEL", cx + r * 0.545f, cy + r * 0.43f, label)
        label.textSize = r * 0.065f
        label.letterSpacing = 0.06f
        canvas.drawText("WORLD TIME", cx, cy + r * 0.435f, label)
        label.letterSpacing = 0f

        // Fila de datos en color: pasos · temperatura · batería · ritmo
        val steps = complications.textOf(STEPS, context.resources) ?: "--"
        val tempMode = Choices.value(context, TEMPERATURE)
        val temp = when (tempMode) {
            2 -> complications.textOf(TEMP, context.resources) ?: "--"
            else -> batteryTemperature().let { c ->
                if (c.isNaN()) "--" else if (tempMode == 1) "${(c * 9 / 5 + 32).toInt()}°F" else "${c.toInt()}°C"
            }
        }
        val hr = complications.textOf(HEART, context.resources) ?: heart.bpm.takeIf { it > 0 }?.toString() ?: "--"
        val y = cy + r * 0.56f
        label.typeface = Typeface.create("sans-serif-condensed", Typeface.BOLD)
        label.textSize = r * 0.08f
        label.color = on
        label.textAlign = Paint.Align.LEFT
        fill.color = on
        for (k in 0 until 3) canvas.drawCircle(cx - r * 0.57f + k * r * 0.022f, y - r * 0.01f - k * r * 0.012f, r * 0.007f, fill)
        canvas.drawText(steps, cx - r * 0.49f, y, label)
        val tx = cx - r * 0.19f
        stroke.color = on
        stroke.strokeWidth = r * 0.008f
        canvas.drawRoundRect(RectF(tx, y - r * 0.06f, tx + r * 0.03f, y), r * 0.006f, r * 0.006f, stroke)
        canvas.drawText(temp, tx + r * 0.045f, y, label)
        val bxx = cx + r * 0.13f
        canvas.drawRect(bxx, y - r * 0.055f, bxx + r * 0.028f, y, fill)
        canvas.drawRect(bxx + r * 0.008f, y - r * 0.064f, bxx + r * 0.02f, y - r * 0.055f, fill)
        canvas.drawText(if (pct >= 0) "$pct%" else "--", bxx + r * 0.04f, y, label)
        val hx = cx + r * 0.41f
        heartPath(hx, y - r * 0.03f, r * 0.03f)
        canvas.drawPath(path, fill)
        canvas.drawText(hr, hx + r * 0.05f, y, label)
        label.typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        label.textAlign = Paint.Align.CENTER

        Brand.draw(canvas, cx, cy + r * 0.78f, r * 0.032f, Color.rgb(110, 110, 110))
        // Siempre activa: la esfera completa, más tenue
        if (ambient) canvas.drawColor(Color.argb(170, 0, 0, 0))
    }

    override fun renderHighlightLayer(canvas: Canvas, bounds: Rect, zonedDateTime: ZonedDateTime, sharedAssets: RetroAssets) {
        renderParameters.highlightLayer?.let { canvas.drawColor(it.backgroundTint) }
        for ((_, slot) in complications.complicationSlots) {
            if (slot.enabled) slot.renderHighlightLayer(canvas, zonedDateTime, renderParameters)
        }
    }
}
