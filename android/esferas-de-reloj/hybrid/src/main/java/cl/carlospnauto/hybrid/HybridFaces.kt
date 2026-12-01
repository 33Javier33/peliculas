package cl.carlospnauto.hybrid

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Text
import java.time.LocalDateTime
import java.time.ZoneOffset
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

const val AOD_NONE = 0
const val AOD_FULL = 1
const val AOD_SIMPLE = 2

private val Amber = Color(0xFFFBBF24)
private val Emerald = Color(0xFF34D399)
private val Emerald3 = Color(0xFF6EE7B7)
private val Orange = Color(0xFFF97316)
private val Sky = Color(0xFF38BDF8)
private val Sky3 = Color(0xFF7DD3FC)
private val Lime = Color(0xFFA3E635)
private val Gold = Color(0xFFFCD34D)
private val Red = Color(0xFFDC2626)
private val DiverBg = Color(0xFF041E42)
private val DiverWave = Color(0xFF062C5E)
private val Paper = Color(0xFFF5F3EF)
private val LcdTop = Color(0xFF8DA382)
private val LcdBottom = Color(0xFF7C9371)
private val LcdInk = Color(0xFF142111)

/**
 * Las 6 esferas analógicas con hora digital. secF: segundos con fracción (segundero suave).
 * aod: pantalla normal, bajo consumo completo (atenuado, sin segundero) o simple (lo esencial).
 */
@Composable
fun HybridFace(u: Hybrid, now: LocalDateTime, secF: Float, d: Dp, aod: Int = AOD_NONE) {
    if (u.face == Wall.FACE) { InstalledFace(); return }
    val simple = aod == AOD_SIMPLE
    val live = aod == AOD_NONE
    val hhmm = "%02d:%02d".format(hourOf(u, now), now.minute)
    val ss = "%02d".format(if (live) now.second else 0)
    val date = dateOf(now)
    val f = u.face
    Box(Modifier.fillMaxSize().background(if (simple) Brush.verticalGradient(listOf(Color.Black, Color.Black)) else faceBg(f)), contentAlignment = Alignment.Center) {
        // Fondo propio de cada esfera
        if (!simple) when (f) {
            "diver" -> Canvas(Modifier.fillMaxSize()) { waves() }
            "skeleton" -> Gears(spin = live)
            else -> {}
        }
        Canvas(Modifier.fillMaxSize()) { ticks(f, simple) }

        if (simple) {
            // Bajo consumo: la ventana digital en gris y las manecillas huecas
            Column(Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.16f), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(hhmm, color = Color(0xFF71717A), fontSize = fs(d, 0.07f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                Text(date, color = Color(0xFF52525B), fontSize = fs(d, 0.04f), fontFamily = FontFamily.Monospace)
            }
        } else when (f) {
            "chrono" -> ChronoParts(u, hhmm, ss, date, d)
            "aviator" -> AviatorParts(u, now, hhmm, ss, date, d)
            "diver" -> DiverParts(u, hhmm, ss, date, d)
            "skeleton" -> SkeletonParts(hhmm, date, d)
            "bauhaus" -> BauhausParts(hhmm, ss, date, d)
            else -> TacticalParts(u, hhmm, ss, date, d)
        }

        // Punto de notificaciones a la izquierda
        if (live && u.notifications.isNotEmpty()) NotifDot(u, d)

        // Manecillas
        Canvas(Modifier.fillMaxSize()) {
            val r = size.minDimension / 2
            val sec = if (live) (if (u.smooth) secF else now.second.toFloat()) else 0f
            val min = now.minute + sec / 60f
            val hour = (now.hour % 12) + min / 60f
            hands(f, u, hour * 30f, min * 6f, sec * 6f, gmt(now) * 15f, r, simple, live)
        }
    }
}

private fun faceBg(f: String): Brush = when (f) {
    "aviator" -> Brush.verticalGradient(listOf(Color(0xFF020617), Color(0xFF09090B), Color.Black))
    "diver" -> Brush.verticalGradient(listOf(DiverBg, DiverBg))
    "skeleton", "tactical" -> Brush.verticalGradient(listOf(Color(0xFF09090B), Color(0xFF09090B)))
    "bauhaus" -> Brush.verticalGradient(listOf(Paper, Paper))
    else -> Brush.radialGradient(listOf(Color(0xFF18181B), Color.Black, Color.Black))
}

private fun gmt(now: LocalDateTime): Float {
    val utc = java.time.ZonedDateTime.now(ZoneOffset.UTC)
    return utc.hour + now.minute / 60f
}

// ===== Marcas de cada esfera =====
private fun DrawScope.ticks(f: String, simple: Boolean) {
    val r = size.minDimension / 2
    for (i in 0 until 60) {
        val major = i % 5 == 0
        val card = i % 15 == 0
        if (simple && !major) continue
        rotate(i * 6f) {
            val top = center.y - r * 0.94f
            if (simple) {
                val c = if (card) Color(0xFFA1A1AA) else Color(0xFF52525B)
                drawLine(c, Offset(center.x, top), Offset(center.x, top + r * (if (card) 0.09f else 0.06f)), r * 0.02f, StrokeCap.Round)
                return@rotate
            }
            when (f) {
                "bauhaus" -> drawLine(
                    if (card) Color(0xFF18181B) else if (major) Color(0xFF27272A) else Color(0xFFA1A1AA),
                    Offset(center.x, top), Offset(center.x, top + r * (if (card) 0.1f else if (major) 0.075f else 0.035f)),
                    r * (if (card) 0.022f else if (major) 0.012f else 0.006f),
                )
                "diver" -> when {
                    card -> drawRoundRect(Emerald3, Offset(center.x - r * 0.04f, top), Size(r * 0.08f, r * 0.09f), CornerRadius(r * 0.01f))
                    major -> drawCircle(Color.White, r * 0.035f, Offset(center.x, top + r * 0.04f))
                    else -> drawLine(Sky3.copy(alpha = 0.4f), Offset(center.x, top), Offset(center.x, top + r * 0.035f), r * 0.006f)
                }
                "aviator" -> drawLine(
                    if (card) Emerald else if (major) Emerald3.copy(alpha = 0.9f) else Color(0xFF52525B),
                    Offset(center.x, top), Offset(center.x, top + r * (if (card) 0.1f else if (major) 0.075f else 0.035f)),
                    r * (if (card) 0.032f else if (major) 0.02f else 0.006f),
                )
                else -> drawLine(
                    if (card) Amber else if (major) Color(0xFFD4D4D8) else Color(0xFF3F3F46),
                    Offset(center.x, top), Offset(center.x, top + r * (if (card) 0.09f else if (major) 0.065f else 0.035f)),
                    r * (if (card) 0.022f else if (major) 0.012f else 0.006f),
                )
            }
        }
    }
}

// ===== Manecillas de cada esfera =====
// En bajo consumo (o) se dibujan las mismas manecillas de la esfera, pero solo su contorno y sin segundero.
private fun DrawScope.hands(f: String, u: Hybrid, hDeg: Float, mDeg: Float, sDeg: Float, gmtDeg: Float, r: Float, o: Boolean, live: Boolean) {
    val c = center
    fun k(col: Color) = if (o) Color(0xFFB4B4BB) else col
    when (f) {
        "aviator" -> {
            rotate(gmtDeg) {
                drawLine(if (o) Color(0xFF9A3412) else Orange, c, Offset(c.x, c.y - r * 0.72f), r * 0.012f)
                val tip = Path().apply { moveTo(c.x, c.y - r * 0.8f); lineTo(c.x + r * 0.04f, c.y - r * 0.72f); lineTo(c.x, c.y - r * 0.64f); lineTo(c.x - r * 0.04f, c.y - r * 0.72f); close() }
                if (o) drawPath(tip, Color(0xFF9A3412), style = Stroke(r * 0.012f)) else drawPath(tip, Orange)
            }
            sword(hDeg, r * 0.5f, r * 0.09f, k(Emerald), Color(0xFF18181B), o)
            sword(mDeg, r * 0.72f, r * 0.06f, k(Emerald3), Color(0xFF18181B), o)
            if (live) secondHand(sDeg, r * 0.82f, r * 0.012f, Color.White)
            hub(r * 0.05f, k(Color(0xFFE4E4E7)), k(Emerald), o)
        }
        "diver" -> {
            diverHand(hDeg, r * 0.5f, r * 0.1f, k(Emerald), o)
            diverHand(mDeg, r * 0.72f, r * 0.07f, k(Orange), o)
            if (live) {
                secondHand(sDeg, r * 0.82f, r * 0.012f, Color(0xFFFDE047))
                rotate(sDeg) { drawCircle(Color(0xFFFDE047), r * 0.035f, Offset(c.x, c.y - r * 0.62f)) }
            }
            hub(r * 0.05f, k(Sky), Color(0xFF020617), o)
        }
        "skeleton" -> {
            dauphine(hDeg, r * 0.5f, r * 0.075f, Brush.verticalGradient(listOf(Color(0xFFFEF9C3), Gold, Color(0xFFD97706))), o, Color(0xFFB08A2E))
            dauphine(mDeg, r * 0.72f, r * 0.05f, Brush.verticalGradient(listOf(Color.White, Color(0xFFFDE68A), Color(0xFFF59E0B))), o, Color(0xFFB08A2E))
            if (live) secondHand(sDeg, r * 0.82f, r * 0.012f, Color(0xFFF43F5E))
            hub(r * 0.05f, if (o) Color(0xFFB08A2E) else Gold, Color(0xFF18181B), o)
        }
        "bauhaus" -> {
            baton(hDeg, r * 0.5f, r * 0.055f, k(Color(0xFF18181B)), o)
            baton(mDeg, r * 0.72f, r * 0.04f, k(Color(0xFF27272A)), o)
            if (live) {
                secondHand(sDeg, r * 0.82f, r * 0.012f, Red)
                rotate(sDeg) { drawCircle(Red, r * 0.03f, Offset(c.x, c.y - r * 0.6f)) }
            }
            hub(r * 0.045f, k(Color(0xFF18181B)), if (o) Color(0xFF7F1D1D) else Red, o)
        }
        "tactical" -> {
            skeletonHand(hDeg, r * 0.52f, r * 0.08f, if (o) Color(0xFF65A30D) else Lime)
            skeletonHand(mDeg, r * 0.74f, r * 0.06f, if (o) Color(0xFF65A30D) else Color(0xFFBEF264))
            if (live) secondHand(sDeg, r * 0.82f, r * 0.012f, Orange)
            hub(r * 0.05f, Color(0xFF27272A), if (o) Color(0xFF65A30D) else Lime, o)
        }
        else -> {
            dauphine(hDeg, r * 0.5f, r * 0.075f, Brush.verticalGradient(listOf(Color(0xFFFDE68A), Color.White, Color(0xFFD4D4D8))), o, Color(0xFFB4B4BB))
            dauphine(mDeg, r * 0.72f, r * 0.05f, Brush.verticalGradient(listOf(Color.White, Color(0xFFE4E4E7))), o, Color(0xFFB4B4BB))
            if (live) secondHand(sDeg, r * 0.82f, r * 0.01f, Color(0xFFF59E0B))
            hub(r * 0.045f, if (o) Color(0xFF92700E) else Amber, Color(0xFF09090B), o)
        }
    }
}

/** Eje central (en bajo consumo, solo el aro) */
private fun DrawScope.hub(rad: Float, fill: Color, ring: Color, o: Boolean) {
    if (o) { drawCircle(fill, rad, center, style = Stroke(rad * 0.35f)); return }
    drawCircle(fill, rad, center)
    drawCircle(ring, rad, center, style = Stroke(rad * 0.3f))
}

private fun DrawScope.secondHand(deg: Float, len: Float, w: Float, color: Color) = rotate(deg) {
    drawLine(color, Offset(center.x, center.y + len * 0.18f), Offset(center.x, center.y - len), w, StrokeCap.Round)
}

private fun DrawScope.baton(deg: Float, len: Float, w: Float, color: Color, o: Boolean) = rotate(deg) {
    if (o) {
        drawRoundRect(color, Offset(center.x - w / 2, center.y - len), Size(w, len * 1.12f), CornerRadius(w / 2), style = Stroke(w * 0.22f))
    } else drawLine(color, Offset(center.x, center.y + len * 0.12f), Offset(center.x, center.y - len), w, StrokeCap.Round)
}

/** Manecilla dauphine (triángulo largo y afilado) */
private fun DrawScope.dauphine(deg: Float, len: Float, w: Float, brush: Brush, o: Boolean, line: Color) = rotate(deg) {
    val c = center
    val p = Path().apply {
        moveTo(c.x, c.y - len); lineTo(c.x + w / 2, c.y - len * 0.12f); lineTo(c.x, c.y + len * 0.12f); lineTo(c.x - w / 2, c.y - len * 0.12f); close()
    }
    if (o) drawPath(p, line, style = Stroke(w * 0.14f)) else drawPath(p, brush)
}

/** Manecilla espada con borde oscuro */
private fun DrawScope.sword(deg: Float, len: Float, w: Float, fill: Color, edge: Color, o: Boolean) = rotate(deg) {
    val c = center
    val p = Path().apply {
        moveTo(c.x - w / 2, c.y + len * 0.1f); lineTo(c.x - w / 2, c.y - len * 0.85f); lineTo(c.x, c.y - len)
        lineTo(c.x + w / 2, c.y - len * 0.85f); lineTo(c.x + w / 2, c.y + len * 0.1f); close()
    }
    if (o) { drawPath(p, fill, style = Stroke(w * 0.16f)); return@rotate }
    drawPath(p, fill)
    drawPath(p, edge, style = Stroke(w * 0.12f))
}

/** Manecilla de buceo: blanca con borde y una franja luminosa (en bajo consumo, contorno y franja) */
private fun DrawScope.diverHand(deg: Float, len: Float, w: Float, lume: Color, o: Boolean) = rotate(deg) {
    val c = center
    if (o) {
        drawRoundRect(Color(0xFFB4B4BB), Offset(c.x - w / 2, c.y - len), Size(w, len * 1.12f), CornerRadius(w * 0.35f), style = Stroke(w * 0.14f))
        drawRoundRect(lume, Offset(c.x - w * 0.15f, c.y - len * 0.88f), Size(w * 0.3f, len * 0.6f), CornerRadius(w * 0.15f))
        return@rotate
    }
    drawRoundRect(Color(0xFF0F172A), Offset(c.x - w / 2 - w * 0.12f, c.y - len - w * 0.12f), Size(w * 1.24f, len * 1.12f + w * 0.24f), CornerRadius(w * 0.4f))
    drawRoundRect(Color.White, Offset(c.x - w / 2, c.y - len), Size(w, len * 1.12f), CornerRadius(w * 0.35f))
    drawRoundRect(lume, Offset(c.x - w * 0.22f, c.y - len * 0.9f), Size(w * 0.44f, len * 0.62f), CornerRadius(w * 0.22f))
}

/** Manecilla calada (solo el contorno) */
private fun DrawScope.skeletonHand(deg: Float, len: Float, w: Float, color: Color) = rotate(deg) {
    val c = center
    drawLine(Color(0xFFA1A1AA), Offset(c.x, c.y), Offset(c.x, c.y - len * 0.32f), w * 0.3f)
    drawRoundRect(Color.Black.copy(alpha = 0.3f), Offset(c.x - w / 2, c.y - len), Size(w, len * 0.68f), CornerRadius(w * 0.3f))
    drawRoundRect(color, Offset(c.x - w / 2, c.y - len), Size(w, len * 0.68f), CornerRadius(w * 0.3f), style = Stroke(w * 0.22f))
}

/** Olas del fondo de la esfera de buceo */
private fun DrawScope.waves() {
    val step = size.width / 11f
    var row = 0
    var y = 0f
    while (y < size.height + step) {
        var x = if (row % 2 == 0) 0f else step / 2
        while (x < size.width + step) {
            for (k in 1..2) drawArc(DiverWave, 180f, 180f, false, Offset(x - step * k * 0.3f, y - step * k * 0.3f), Size(step * k * 0.6f, step * k * 0.6f), style = Stroke(step * 0.07f))
            x += step
        }
        y += step * 0.5f
        row++
    }
}

/** Engranajes que giran (esfera esqueleto) */
@Composable
private fun Gears(spin: Boolean) {
    val t = rememberInfiniteTransition(label = "engranajes")
    val a by t.animateFloat(0f, 360f, infiniteRepeatable(tween(24000, easing = LinearEasing)), label = "a")
    val ang = if (spin) a else 0f
    Canvas(Modifier.fillMaxSize()) {
        val s = size.minDimension / 300f
        val c = center
        drawLine(Color(0xFFD4AF37).copy(alpha = 0.22f), Offset(c.x - 95 * s, c.y - 35 * s), Offset(c.x + 95 * s, c.y + 35 * s), 10 * s)
        gear(Offset(c.x - 44 * s, c.y - 36 * s), 46 * s, 39 * s, 18, ang * 0.7f, Color(0xFF78716C), Color(0xFFA8A29E))
        gear(Offset(c.x + 44 * s, c.y - 26 * s), 36 * s, 30 * s, 14, -ang * 0.9f, Color(0xFFB45309), Color(0xFFF59E0B))
        gear(Offset(c.x - 34 * s, c.y + 46 * s), 32 * s, 26 * s, 12, -ang * 1.1f, Color(0xFF57534E), Color(0xFFD6D3D1))
        gear(Offset(c.x + 32 * s, c.y + 44 * s), 42 * s, 35 * s, 16, ang * 1.6f, Color(0xFFD97706), Color(0xFFFDE047))
    }
}

private fun DrawScope.gear(at: Offset, outer: Float, inner: Float, teeth: Int, deg: Float, fill: Color, edge: Color) {
    rotate(deg, at) {
        val p = Path()
        val step = (2 * PI / teeth).toFloat()
        for (i in 0 until teeth) {
            val a0 = i * step
            listOf(a0 to inner, a0 + step * 0.25f to outer, a0 + step * 0.5f to outer, a0 + step * 0.75f to inner).forEachIndexed { k, (a, rr) ->
                val x = at.x + cos(a) * rr
                val y = at.y + sin(a) * rr
                if (i == 0 && k == 0) p.moveTo(x, y) else p.lineTo(x, y)
            }
        }
        p.close()
        drawPath(p, fill)
        drawPath(p, edge, style = Stroke(1.5f))
        // Radios calados y el rubí del eje
        val hole = inner * 0.58f
        for (sIdx in 0 until 4) {
            val sa = sIdx * (PI / 2).toFloat()
            drawCircle(Color(0xFF09090B), hole * 0.35f, Offset(at.x + cos(sa) * hole * 0.65f, at.y + sin(sa) * hole * 0.65f))
        }
        drawCircle(Color(0xFFE11D48), inner * 0.09f, at)
    }
}

// ===================== Partes digitales de cada esfera =====================

@Composable
private fun BoxScope.ChronoParts(u: Hybrid, hhmm: String, ss: String, date: String, d: Dp) {
    Column(Modifier.align(Alignment.TopCenter).padding(top = d * 0.14f), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("PULSO CHRONO", color = Amber, fontSize = fs(d, 0.03f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, letterSpacing = 3.sp)
        Text(date, color = Color(0xFFD4D4D8), fontSize = fs(d, 0.042f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
    }
    SubDial(Modifier.align(Alignment.CenterStart).padding(start = d * 0.12f), d, "PULSO", if (u.heartRate > 0) "${u.heartRate}" else "--", "LPM", Color(0xFFFB7185)) { u.navigate(H.T_HEART) }
    SubDial(Modifier.align(Alignment.CenterEnd).padding(end = d * 0.12f), d, "PASOS", "%.1fk".format(u.steps / 1000f), "META", Emerald) { u.navigate(H.T_HEALTH) }
    Row(
        Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.14f).clip(RoundedCornerShape(10.dp)).background(Color(0xFF09090B).copy(alpha = 0.95f))
            .border(1.dp, Color(0xFFF59E0B).copy(alpha = 0.4f), RoundedCornerShape(10.dp)).padding(horizontal = 9.dp, vertical = 2.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        Text(hhmm, color = Amber, fontSize = fs(d, 0.07f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, letterSpacing = 1.sp)
        Spacer(Modifier.width(3.dp))
        Text(ss, color = Color(0xFFA1A1AA), fontSize = fs(d, 0.04f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun SubDial(modifier: Modifier, d: Dp, label: String, value: String, unit: String, color: Color, onClick: () -> Unit) {
    Column(
        modifier.size(d * 0.22f).clip(CircleShape).background(Color(0xFF09090B)).border(1.dp, Color(0xFF3F3F46), CircleShape).clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(label, color = color, fontSize = fs(d, 0.03f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
        Text(value, color = Color.White, fontSize = fs(d, 0.055f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
        Text(unit, color = Color(0xFF71717A), fontSize = fs(d, 0.028f))
    }
}

@Composable
private fun BoxScope.AviatorParts(u: Hybrid, now: LocalDateTime, hhmm: String, ss: String, date: String, d: Dp) {
    Text("▼", color = Emerald, fontSize = fs(d, 0.045f), modifier = Modifier.align(Alignment.TopCenter).padding(top = d * 0.1f))
    Text("12", color = Emerald3, fontSize = fs(d, 0.065f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, modifier = Modifier.align(Alignment.TopCenter).padding(top = d * 0.16f))
    Text("3", color = Emerald3, fontSize = fs(d, 0.065f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, modifier = Modifier.align(Alignment.CenterEnd).padding(end = d * 0.14f))
    Text("9", color = Emerald3, fontSize = fs(d, 0.065f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, modifier = Modifier.align(Alignment.CenterStart).padding(start = d * 0.14f))
    val utc = java.time.ZonedDateTime.now(ZoneOffset.UTC)
    Column(
        Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.13f).clip(RoundedCornerShape(10.dp)).background(Color(0xFF022C22).copy(alpha = 0.85f))
            .border(1.dp, Emerald.copy(alpha = 0.5f), RoundedCornerShape(10.dp)).padding(horizontal = 10.dp, vertical = 3.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(hhmm, color = Emerald3, fontSize = fs(d, 0.075f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, letterSpacing = 2.sp)
            Spacer(Modifier.width(4.dp))
            Text(ss, color = Emerald, fontSize = fs(d, 0.04f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
        }
        Text("UTC %02d:%02d • %s".format(utc.hour, now.minute, date), color = Orange, fontSize = fs(d, 0.032f), fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun BoxScope.DiverParts(u: Hybrid, hhmm: String, ss: String, date: String, d: Dp) {
    Column(Modifier.align(Alignment.TopCenter).padding(top = d * 0.14f), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("DIVER 300M", color = Sky3, fontSize = fs(d, 0.032f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, letterSpacing = 3.sp)
        Spacer(Modifier.size(3.dp))
        Row(
            Modifier.clip(RoundedCornerShape(8.dp)).background(Color(0xFF020617).copy(alpha = 0.9f)).border(1.dp, Sky.copy(alpha = 0.5f), RoundedCornerShape(8.dp))
                .padding(horizontal = 8.dp, vertical = 1.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            Text(hhmm, color = Color.White, fontSize = fs(d, 0.06f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
            Spacer(Modifier.width(3.dp))
            Text(ss, color = Sky, fontSize = fs(d, 0.036f), fontFamily = FontFamily.Monospace)
        }
    }
    Row(
        Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.14f).clip(RoundedCornerShape(8.dp)).background(Color(0xFF020617).copy(alpha = 0.9f))
            .border(1.dp, Sky.copy(alpha = 0.4f), RoundedCornerShape(8.dp)).padding(horizontal = 9.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(date, color = Emerald3, fontSize = fs(d, 0.036f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
        Text("  |  ", color = Color(0xFF475569), fontSize = fs(d, 0.036f))
        Text("${u.weather?.temp?.let { "$it°C • " } ?: ""}${u.battery}%", color = Sky3, fontSize = fs(d, 0.036f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun BoxScope.SkeletonParts(hhmm: String, date: String, d: Dp) {
    val roman = Modifier
    Text("XII", color = Amber, fontSize = fs(d, 0.06f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif, modifier = roman.align(Alignment.TopCenter).padding(top = d * 0.12f))
    Text("III", color = Amber, fontSize = fs(d, 0.06f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif, modifier = roman.align(Alignment.CenterEnd).padding(end = d * 0.12f))
    Text("IX", color = Amber, fontSize = fs(d, 0.06f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Serif, modifier = roman.align(Alignment.CenterStart).padding(start = d * 0.12f))
    Row(
        Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.14f).clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = 0.85f))
            .border(1.dp, Amber.copy(alpha = 0.5f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(hhmm, color = Gold, fontSize = fs(d, 0.06f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
        Text("  •  ", color = Color(0xFF52525B), fontSize = fs(d, 0.04f))
        Text(date, color = Color(0xFFD4D4D8), fontSize = fs(d, 0.036f), fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun BoxScope.BauhausParts(hhmm: String, ss: String, date: String, d: Dp) {
    val ink = Color(0xFF27272A)
    Text("12", color = ink, fontSize = fs(d, 0.07f), fontWeight = FontWeight.Light, modifier = Modifier.align(Alignment.TopCenter).padding(top = d * 0.13f))
    Text("3", color = ink, fontSize = fs(d, 0.07f), fontWeight = FontWeight.Light, modifier = Modifier.align(Alignment.CenterEnd).padding(end = d * 0.14f))
    Text("9", color = ink, fontSize = fs(d, 0.07f), fontWeight = FontWeight.Light, modifier = Modifier.align(Alignment.CenterStart).padding(start = d * 0.14f))
    Column(Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.13f), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(
            Modifier.clip(RoundedCornerShape(5.dp)).background(Color.White.copy(alpha = 0.9f)).border(1.dp, Color(0xFF18181B).copy(alpha = 0.8f), RoundedCornerShape(5.dp))
                .padding(horizontal = 9.dp, vertical = 1.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            Text(hhmm, color = Color(0xFF18181B), fontSize = fs(d, 0.06f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
            Spacer(Modifier.width(3.dp))
            Text(ss, color = Red, fontSize = fs(d, 0.036f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
        }
        Text(date, color = Color(0xFF71717A), fontSize = fs(d, 0.036f), fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun BoxScope.TacticalParts(u: Hybrid, hhmm: String, ss: String, date: String, d: Dp) {
    val lcd = Brush.verticalGradient(listOf(LcdTop, LcdBottom))
    Row(
        Modifier.align(Alignment.TopCenter).padding(top = d * 0.15f).clip(RoundedCornerShape(8.dp)).background(lcd)
            .border(2.dp, Color(0xFF3F3F46), RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 1.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        Text(hhmm, color = LcdInk, fontSize = fs(d, 0.085f), fontWeight = FontWeight.Black, fontFamily = FontFamily.Monospace, letterSpacing = 1.sp)
        Spacer(Modifier.width(4.dp))
        Text(ss, color = LcdInk, fontSize = fs(d, 0.045f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
    }
    Column(
        Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.15f).clip(RoundedCornerShape(8.dp)).background(lcd)
            .border(2.dp, Color(0xFF3F3F46), RoundedCornerShape(8.dp)).padding(horizontal = 9.dp, vertical = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(date, color = LcdInk, fontSize = fs(d, 0.04f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
        Text("${u.steps} STP • ${u.battery}%", color = LcdInk.copy(alpha = 0.85f), fontSize = fs(d, 0.034f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun BoxScope.NotifDot(u: Hybrid, d: Dp) {
    val t = rememberInfiniteTransition(label = "aviso")
    val a by t.animateFloat(1f, 0.35f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "a")
    Box(
        Modifier.align(Alignment.CenterStart).padding(start = d * 0.025f).size(d * 0.07f).clip(CircleShape).clickable { u.flow(-1) },
        contentAlignment = Alignment.Center,
    ) { Box(Modifier.size(d * 0.03f).alpha(a).clip(CircleShape).background(Orange)) }
}

/** La esfera puesta en el reloj, detrás del sistema: los toques se le pasan a ella */
@Composable
fun InstalledFace() {
    val view = LocalView.current
    Box(Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures(onTap = { Wall.tap(view, it.x, it.y) }) })
}
