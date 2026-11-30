package cl.carlospnauto.esfera.comun

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface

/**
 * Otras formas de mostrar la hora (HH:MM), iguales en todas las esferas: se elige en Personalizar
 * («Números de la hora»). «Original» deja la de cada esfera. Cada estilo se dibuja dentro del
 * recuadro que ocupa la hora en esa esfera, centrado y del mismo tamaño.
 */
object TimeStyle {
    val CHOICE = Choice(
        "hora_estilo", "Números de la hora",
        listOf(
            "Original de la esfera" to 0,
            "Segmentos LCD (inclinados)" to 1,
            "Segmentos rectos" to 2,
            "Cuadrados" to 3,
            "Redondeados" to 4,
            "Matriz de puntos" to 5,
            "Delgados" to 6,
            "Gruesos" to 7,
            "Binario (puntos)" to 8,
        ),
    )

    fun value(c: Context) = Choices.value(c, CHOICE)

    /** ¿Se usa otro estilo distinto del de la esfera? */
    fun custom(c: Context) = value(c) != 0

    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val text = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = Path()
    private val thin = Typeface.create("sans-serif-thin", Typeface.NORMAL)
    private val heavy = Typeface.create("sans-serif-black", Typeface.NORMAL)

    /**
     * Dibuja «h:m» dentro de box. on: color; ghost: segmentos o puntos apagados (0 = sin);
     * h puede venir con espacio a la izquierda (12 horas).
     */
    fun draw(c: Context, canvas: Canvas, h: String, m: String, box: RectF, on: Int, ghost: Int = 0) {
        val st = value(c)
        val hh = h.padStart(2, ' ').takeLast(2)
        val mm = m.padStart(2, '0').takeLast(2)
        when (st) {
            1, 2 -> segments(canvas, hh, mm, box, on, ghost, if (st == 1) -0.1f else 0f)
            3, 4 -> strokes(canvas, hh, mm, box, on, ghost, rounded = st == 4)
            5 -> dots(canvas, hh, mm, box, on, ghost)
            6, 7 -> font(canvas, hh, mm, box, on, if (st == 6) thin else heavy)
            8 -> binary(canvas, hh, mm, box, on, ghost)
            else -> font(canvas, hh, mm, box, on, heavy)
        }
    }

    // ===== Segmentos (como las pantallas de cristal líquido) =====
    private fun segments(canvas: Canvas, h: String, m: String, box: RectF, on: Int, ghost: Int, skew: Float) {
        // Ancho total: 4 dígitos + 2 huecos + los dos puntos
        val dh = box.height()
        var dw = dh * 0.5f
        val gap = dw * 0.18f
        val col = dw * 0.55f
        var total = dw * 4 + gap * 2 + col
        if (total > box.width()) { val k = box.width() / total; dw *= k; total = box.width() }
        val hgt = minOf(dh, dw * 2f)
        val top = box.centerY() - hgt / 2
        var x = box.centerX() - total / 2
        val old = Lcd.skew
        Lcd.skew = skew
        for ((i, ch) in (h + m).withIndex()) {
            Lcd.digit(canvas, ch, x, top, dw, hgt, on, ghost)
            x += dw
            if (i == 1) {
                fill.color = on
                val d = dw * 0.12f
                val cx = x + col / 2
                canvas.drawRect(cx - d, top + hgt * 0.3f - d, cx + d, top + hgt * 0.3f + d, fill)
                canvas.drawRect(cx - d, top + hgt * 0.7f - d, cx + d, top + hgt * 0.7f + d, fill)
                x += col
            } else if (i != 3) x += gap
        }
        Lcd.skew = old
    }

    // ===== Trazos (cuadrados o redondeados) =====
    private const val L = -1f
    private const val R = -2f
    private const val T = -3f
    private const val B = -4f
    private const val M = -5f
    private val GLYPHS = mapOf(
        '0' to listOf(floatArrayOf(L, T, R, T, R, B, L, B, L, T)),
        '1' to listOf(floatArrayOf(0.2f, 0.22f, 0.62f, T, 0.62f, B)),
        '2' to listOf(floatArrayOf(L, T, R, T, R, M, L, M, L, B, R, B)),
        '3' to listOf(floatArrayOf(L, T, R, T, R, B, L, B), floatArrayOf(0.3f, M, R, M)),
        '4' to listOf(floatArrayOf(L, T, L, 0.6f, R, 0.6f), floatArrayOf(R, T, R, B)),
        '5' to listOf(floatArrayOf(R, T, L, T, L, M, R, M, R, B, L, B)),
        '6' to listOf(floatArrayOf(R, T, L, T, L, B, R, B, R, M, L, M)),
        '7' to listOf(floatArrayOf(L, 0.22f, L, T, R, T, R, 0.4f, 0.6f, B)),
        '8' to listOf(floatArrayOf(L, T, R, T, R, B, L, B, L, T), floatArrayOf(L, M, R, M)),
        '9' to listOf(floatArrayOf(R, M, L, M, L, T, R, T, R, B, L, B)),
    )

    private fun strokes(canvas: Canvas, h: String, m: String, box: RectF, on: Int, ghost: Int, rounded: Boolean) {
        val dh = box.height()
        var dw = dh * 0.56f
        var hh = dh
        val gap = dw * 0.22f
        val col = dw * 0.5f
        var total = dw * 4 + gap * 2 + col
        if (total > box.width()) { val k = box.width() / total; dw *= k; hh = minOf(dh, dw / 0.56f); total = box.width() }
        val t = dw * 0.2f
        stroke.color = on
        stroke.strokeWidth = t
        stroke.strokeCap = if (rounded) Paint.Cap.ROUND else Paint.Cap.SQUARE
        stroke.strokeJoin = if (rounded) Paint.Join.ROUND else Paint.Join.MITER
        stroke.pathEffect = if (rounded) android.graphics.CornerPathEffect(t * 1.2f) else null
        val top = box.centerY() - hh / 2
        var x = box.centerX() - total / 2
        for ((i, ch) in (h + m).withIndex()) {
            val g = GLYPHS[ch]
            if (g != null) {
                fun px(v: Float) = when (v) { L -> x + t / 2; R -> x + dw - t / 2; else -> x + v * dw }
                fun py(v: Float) = when (v) { T -> top + t / 2; B -> top + hh - t / 2; M -> top + hh / 2; else -> top + v * hh }
                for (s in g) {
                    path.reset()
                    path.moveTo(px(s[0]), py(s[1]))
                    var k = 2
                    while (k < s.size) { path.lineTo(px(s[k]), py(s[k + 1])); k += 2 }
                    canvas.drawPath(path, stroke)
                }
            }
            x += dw
            if (i == 1) {
                fill.color = on
                val cx = x + col / 2
                if (rounded) {
                    canvas.drawCircle(cx, top + hh * 0.32f, t * 0.6f, fill)
                    canvas.drawCircle(cx, top + hh * 0.68f, t * 0.6f, fill)
                } else {
                    canvas.drawRect(cx - t * 0.55f, top + hh * 0.32f - t * 0.55f, cx + t * 0.55f, top + hh * 0.32f + t * 0.55f, fill)
                    canvas.drawRect(cx - t * 0.55f, top + hh * 0.68f - t * 0.55f, cx + t * 0.55f, top + hh * 0.68f + t * 0.55f, fill)
                }
                x += col
            } else if (i != 3) x += gap
        }
        stroke.pathEffect = null
    }

    // ===== Matriz de puntos (5 × 7) =====
    private val DOT = mapOf(
        '0' to intArrayOf(0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E),
        '1' to intArrayOf(0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E),
        '2' to intArrayOf(0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F),
        '3' to intArrayOf(0x1F, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0E),
        '4' to intArrayOf(0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02),
        '5' to intArrayOf(0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E),
        '6' to intArrayOf(0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E),
        '7' to intArrayOf(0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08),
        '8' to intArrayOf(0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E),
        '9' to intArrayOf(0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C),
    )

    private fun dots(canvas: Canvas, h: String, m: String, box: RectF, on: Int, ghost: Int) {
        // 4 dígitos de 5 puntos + 3 espacios de 1 punto + los dos puntos (1 columna)
        val cols = 4 * 5 + 2 * 1 + 3
        var p = minOf(box.width() / cols, box.height() / 7)
        val total = p * cols
        val left = box.centerX() - total / 2
        val top = box.centerY() - p * 7 / 2
        val rad = p * 0.40f
        var cx = left
        for ((i, ch) in (h + m).withIndex()) {
            val rows = DOT[ch]
            for (r in 0 until 7) for (k in 0 until 5) {
                val lit = rows != null && (rows[r] shr (4 - k)) and 1 == 1
                if (!lit && ghost == 0) continue
                fill.color = if (lit) on else ghost
                canvas.drawCircle(cx + k * p + p / 2, top + r * p + p / 2, rad, fill)
            }
            cx += 5 * p
            if (i == 1) {
                fill.color = on
                canvas.drawCircle(cx + p * 1.5f, top + p * 2.5f, rad, fill)
                canvas.drawCircle(cx + p * 1.5f, top + p * 4.5f, rad, fill)
                cx += 3 * p
            } else if (i != 3) cx += p
        }
    }

    // ===== Letra del sistema (delgada o gruesa) =====
    private fun font(canvas: Canvas, h: String, m: String, box: RectF, on: Int, face: Typeface) {
        val s = "${h.trim()}:$m"
        text.typeface = face
        text.color = on
        text.textAlign = Paint.Align.CENTER
        text.textSize = box.height() * 1.3f
        text.textScaleX = 1f
        val w = text.measureText(s)
        if (w > box.width()) text.textSize *= box.width() / w
        val fm = text.fontMetrics
        // Centrado vertical por la altura de los números (no de toda la letra)
        val capH = text.textSize * 0.72f
        canvas.drawText(s, box.centerX(), box.centerY() + capH / 2 - fm.descent * 0f, text)
    }

    // ===== Binario: cada dígito en una columna de puntos (8, 4, 2, 1) =====
    private fun binary(canvas: Canvas, h: String, m: String, box: RectF, on: Int, ghost: Int) {
        val digits = (h.replace(' ', '0') + m)
        val rows = 4
        val cols = 4
        val gapCol = 0.5f
        val units = cols + gapCol * 1 + 0.6f
        val p = minOf(box.width() / (units + 0.4f), box.height() / rows)
        val total = p * units
        var x = box.centerX() - total / 2
        val top = box.centerY() - p * rows / 2
        val off = if (ghost != 0) ghost else Color.argb(50, Color.red(on), Color.green(on), Color.blue(on))
        for ((i, ch) in digits.withIndex()) {
            val v = ch.digitToIntOrNull() ?: 0
            for (r in 0 until rows) {
                val bit = 3 - r
                fill.color = if ((v shr bit) and 1 == 1) on else off
                canvas.drawCircle(x + p / 2, top + r * p + p / 2, p * 0.36f, fill)
            }
            x += p
            if (i == 1) x += p * (gapCol + 0.6f)
        }
    }
}
