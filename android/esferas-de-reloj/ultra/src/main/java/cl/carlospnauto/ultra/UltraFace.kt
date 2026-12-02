package cl.carlospnauto.ultra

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
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.DirectionsWalk
import androidx.compose.material.icons.filled.AcUnit
import androidx.compose.material.icons.filled.Cloud
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.LocalFireDepartment
import androidx.compose.material.icons.filled.MonitorHeart
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.Thunderstorm
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.Umbrella
import androidx.compose.material.icons.filled.WbCloudy
import androidx.compose.material.icons.filled.WbSunny
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalView
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import java.time.LocalDateTime
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin

private val MODULE_ICONS = listOf(Icons.Filled.MonitorHeart, Icons.Filled.WbCloudy, Icons.Filled.MusicNote, Icons.Filled.Explore)

/** Esfera: barra de estado, la hora (3 estilos) y abajo el módulo que cambia con la rueda */
@Composable
fun UltraFace(u: Ultra, now: LocalDateTime, d: Dp, ambient: Boolean = false) {
    if (u.face == Wall.FACE) { InstalledFace(); return }
    val analog = u.face == "chrono"
    Box(Modifier.fillMaxSize().background(if (analog) S950 else Color.Black)) {
    // Analógica: esfera completa con las marcas en el borde (como un reloj de verdad)
    if (analog) DialMarks(full = !ambient)
    Column(
        Modifier
            .fillMaxSize()
            .then(if (analog) Modifier else Modifier.background(Brush.verticalGradient(listOf(S950, Color.Black, S950))))
            .padding(top = d * (if (analog) 0.17f else 0.075f), bottom = d * 0.04f),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        StatusBar(u, now, d)
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
            when (u.face) {
                "chrono" -> {}
                "cyber" -> CyberTime(u, now, d)
                "retro" -> RetroTime(u, now, d)
                else -> ModularTime(u, now, d, ambient)
            }
        }
        Column(Modifier.width(d * 0.8f), horizontalAlignment = Alignment.CenterHorizontally) {
            Tabs(u, d)
            Spacer(Modifier.height(d * 0.015f))
            when (u.module) {
                1 -> WeatherModule(u, d)
                2 -> MusicModule(u, d, ambient)
                3 -> CompassModule(u, d)
                else -> PulseModule(u, d, ambient)
            }
            Spacer(Modifier.height(d * 0.02f))
            Dock(u, d)
        }
    }
    // Las manecillas van encima de todo, de borde a borde
    if (analog) DialHands(u, now, seconds = !ambient)
    }
}

/** Marcas de la esfera analógica en el borde de la pantalla */
@Composable
fun DialMarks(full: Boolean) {
    Canvas(Modifier.fillMaxSize()) {
        val c = center
        val r = size.minDimension / 2
        if (full) {
            drawCircle(Brush.verticalGradient(listOf(S900, Color.Black)), r * 0.97f, c)
            drawCircle(S800, r * 0.97f, c, style = Stroke(r * 0.015f))
        }
        for (i in 0 until 60) {
            val major = i % 15 == 0
            val hourMark = i % 5 == 0
            if (!full && !hourMark) continue
            val ang = Math.toRadians(i * 6.0 - 90)
            val outer = r * 0.92f
            val inner = when { major -> r * 0.80f; hourMark -> r * 0.85f; else -> r * 0.89f }
            drawLine(
                if (!full) (if (major) S300 else S600) else if (major) Color.White else if (hourMark) S400 else S700,
                Offset(c.x + cos(ang).toFloat() * inner, c.y + sin(ang).toFloat() * inner),
                Offset(c.x + cos(ang).toFloat() * outer, c.y + sin(ang).toFloat() * outer),
                strokeWidth = if (major) r * 0.035f else if (hourMark) r * 0.022f else r * 0.008f,
                cap = StrokeCap.Round,
            )
        }
    }
}

/** Manecillas grandes; en bajo consumo, huecas y sin segundero */
@Composable
fun DialHands(u: Ultra, now: LocalDateTime, seconds: Boolean, hollow: Boolean = false) {
    Canvas(Modifier.fillMaxSize()) {
        val c = center
        val r = size.minDimension / 2
        fun hand(deg: Double, len: Float, w: Float, color: Color, tail: Float = 0.1f) {
            val ang = Math.toRadians(deg - 90)
            val dx = cos(ang).toFloat()
            val dy = sin(ang).toFloat()
            drawLine(color, Offset(c.x - dx * r * tail, c.y - dy * r * tail), Offset(c.x + dx * len, c.y + dy * len), w, StrokeCap.Round)
        }
        val h = (now.hour % 12) * 30.0 + now.minute * 0.5
        val m = now.minute * 6.0 + now.second * 0.1
        if (hollow) {
            hand(h, r * 0.48f, r * 0.06f, S300); hand(h, r * 0.48f, r * 0.03f, Color.Black)
            hand(m, r * 0.70f, r * 0.045f, S300); hand(m, r * 0.70f, r * 0.02f, Color.Black)
            drawCircle(S300, r * 0.045f, c); drawCircle(Color.Black, r * 0.02f, c)
            return@Canvas
        }
        hand(h, r * 0.48f, r * 0.06f, Color.White)
        hand(m, r * 0.70f, r * 0.04f, S300)
        if (seconds) hand(now.second * 6.0, r * 0.82f, r * 0.016f, u.accent, 0.18f)
        drawCircle(Color.White, r * 0.055f, c)
        drawCircle(S900, r * 0.025f, c)
    }
}

// ===== 4. Retro LCD (como la esfera Electro) =====
val LcdBg = Color(0xFFAEBB96)
val LcdInk = Color(0xFF17200F)

@Composable
fun RetroTime(u: Ultra, now: LocalDateTime, d: Dp, dim: Boolean = false) {
    val ink = if (dim) S400 else LcdInk
    val ghost = if (dim) Color.Transparent else LcdInk.copy(alpha = 0.07f)
    Column(
        Modifier.width(d * 0.76f).clip(RoundedCornerShape(10.dp))
            .background(if (dim) Color.Black else LcdBg)
            .border(2.dp, if (dim) S700 else S600, RoundedCornerShape(10.dp))
            .padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(DAYS[now.dayOfWeek.value % 7], color = ink, fontSize = fs(d, 0.04f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
            Text(if (u.is24) "24H" else if (now.hour < 12) "AM" else "PM", color = ink, fontSize = fs(d, 0.034f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
            Spacer(Modifier.width(6.dp))
            Text("%d-%d".format(now.monthValue, now.dayOfMonth), color = ink, fontSize = fs(d, 0.04f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
        }
        Canvas(Modifier.fillMaxWidth().height(d * 0.16f)) {
            val h = size.height * 0.92f
            val w = h * 0.5f
            val gap = w * 0.22f
            val col = w * 0.42f
            val sw = w * 0.62f
            val sh = h * 0.6f
            val total = w * 4 + gap * 2 + col + gap * 1.5f + sw * 2 + gap * 0.5f
            var x = (size.width - total) / 2
            val y = (size.height - h) / 2
            val canvas = drawContext.canvas
            canvas.save()
            canvas.translate(size.height * 0.1f, 0f)
            canvas.skew(-0.1f, 0f)
            val hh = "%02d".format(hourOf(u, now))
            val mm = "%02d".format(now.minute)
            for ((i, ch) in (hh + mm).withIndex()) {
                seg7(ch, x, y, w, h, ink, ghost)
                x += w
                if (i == 1) {
                    val dd = w * 0.13f
                    drawRect(ink, Offset(x + col / 2 - dd, y + h * 0.3f - dd), androidx.compose.ui.geometry.Size(dd * 2, dd * 2))
                    drawRect(ink, Offset(x + col / 2 - dd, y + h * 0.7f - dd), androidx.compose.ui.geometry.Size(dd * 2, dd * 2))
                    x += col
                } else x += gap
            }
            x += gap * 0.5f
            val ss = "%02d".format(now.second)
            seg7(ss[0], x, y + h - sh, sw, sh, ink, ghost)
            seg7(ss[1], x + sw + gap * 0.5f, y + h - sh, sw, sh, ink, ghost)
            canvas.restore()
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("♥ ${if (u.heartRate > 0) u.heartRate else "--"}", color = ink, fontSize = fs(d, 0.04f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
            Text("BAT ${u.battery}%", color = ink, fontSize = fs(d, 0.04f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
        }
    }
}

private val SEG = intArrayOf(0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F)

/** Dígito de 7 segmentos con sus segmentos apagados apenas visibles */
fun androidx.compose.ui.graphics.drawscope.DrawScope.seg7(ch: Char, x: Float, y: Float, w: Float, h: Float, on: Color, ghost: Color) {
    val mask = if (ch.isDigit()) SEG[ch - '0'] else 0
    val t = w * 0.2f
    val g = t * 0.12f
    fun hs(x0: Float, y0: Float, len: Float) = Path().apply {
        moveTo(x0 + g, y0); lineTo(x0 + g + t / 2, y0 - t / 2); lineTo(x0 + len - g - t / 2, y0 - t / 2)
        lineTo(x0 + len - g, y0); lineTo(x0 + len - g - t / 2, y0 + t / 2); lineTo(x0 + g + t / 2, y0 + t / 2); close()
    }
    fun vs(x0: Float, y0: Float, len: Float) = Path().apply {
        moveTo(x0, y0 + g); lineTo(x0 + t / 2, y0 + g + t / 2); lineTo(x0 + t / 2, y0 + len - g - t / 2)
        lineTo(x0, y0 + len - g); lineTo(x0 - t / 2, y0 + len - g - t / 2); lineTo(x0 - t / 2, y0 + g + t / 2); close()
    }
    val half = h / 2
    val segs = listOf(
        hs(x, y + t / 2, w), vs(x + w - t / 2, y + t / 2, half - t / 2), vs(x + w - t / 2, y + half, half - t / 2),
        hs(x, y + h - t / 2, w), vs(x + t / 2, y + half, half - t / 2), vs(x + t / 2, y + t / 2, half - t / 2), hs(x, y + half, w),
    )
    segs.forEachIndexed { i, p ->
        val lit = (mask shr i) and 1 == 1
        if (lit) drawPath(p, on) else if (ghost.alpha > 0f) drawPath(p, ghost)
    }
}

@Composable
private fun StatusBar(u: Ultra, now: LocalDateTime, d: Dp) {
    val f = fs(d, 0.042f)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Text(dateOf(now), color = S300, fontSize = f, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, letterSpacing = 1.sp)
        Text("•", color = S600, fontSize = f)
        if (u.airplane) Text("✈ AVIÓN", color = Amber400, fontSize = f, fontFamily = FontFamily.Monospace)
        else Text(if (u.gps) "GPS" else "BT", color = u.accent, fontSize = f, fontFamily = FontFamily.Monospace)
        Text("•", color = S600, fontSize = f)
        Text("${u.battery}%", color = if (u.battery <= 20 && !u.charging) Rose400 else Emerald400, fontSize = f, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
        if (u.notifications.isNotEmpty()) {
            Text("•", color = S600, fontSize = f)
            Text(
                "✉${u.notifications.size}", color = Amber400, fontSize = f, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace,
                modifier = Modifier.clickable { u.navigate(U.NOTIF) },
            )
        }
    }
}

// ===== 1. Táctica modular =====
@Composable
private fun ModularTime(u: Ultra, now: LocalDateTime, d: Dp, ambient: Boolean) {
    val blink = rememberInfiniteTransition(label = "dos puntos")
    val a by blink.animateFloat(1f, 0.3f, infiniteRepeatable(tween(1000), RepeatMode.Reverse), label = "a")
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("%02d".format(hourOf(u, now)), color = Color.White, fontSize = fs(d, 0.17f), fontFamily = Display)
        Text(":", color = u.accent, fontSize = fs(d, 0.12f), fontWeight = FontWeight.Bold, modifier = Modifier.alpha(if (ambient) 1f else a).padding(horizontal = 1.dp))
        Text("%02d".format(now.minute), color = u.accent, fontSize = fs(d, 0.17f), fontFamily = Display)
        Spacer(Modifier.width(5.dp))
        Text(
            "%02d".format(now.second), color = S400, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace,
            modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(S900).border(1.dp, S800, RoundedCornerShape(4.dp)).padding(horizontal = 5.dp, vertical = 1.dp),
        )
    }
}

// ===== 3. Cyber HUD =====
@Composable
private fun CyberTime(u: Ultra, now: LocalDateTime, d: Dp) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.width(d * 0.68f).height(1.dp).background(Cyan500.copy(alpha = 0.3f)))
        Row(
            Modifier.width(d * 0.68f).background(Cyan600.copy(alpha = 0.08f)).padding(vertical = 2.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("%02d".format(hourOf(u, now)), color = Color.White, fontSize = fs(d, 0.2f), fontFamily = Hud, letterSpacing = 4.sp)
            Column(Modifier.padding(horizontal = 6.dp)) {
                Text("HRS", color = u.accent, fontSize = fs(d, 0.04f), fontFamily = FontFamily.Monospace)
                Text("%02dS".format(now.second), color = Amber400, fontSize = fs(d, 0.04f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
            }
            Text("%02d".format(now.minute), color = u.accent, fontSize = fs(d, 0.2f), fontFamily = Hud, letterSpacing = 4.sp)
        }
        Box(Modifier.width(d * 0.68f).height(1.dp).background(Cyan500.copy(alpha = 0.3f)))
    }
}

// ===== Pestañas de los 4 módulos =====
@Composable
private fun Tabs(u: Ultra, d: Dp) {
    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        MODULES.forEachIndexed { i, (_, label) ->
            val on = u.module == i
            Row(
                Modifier.clip(RoundedCornerShape(50)).background(if (on) u.accent else S900)
                    .border(1.dp, if (on) u.accent else S800, RoundedCornerShape(50))
                    .clickable { u.selectModule(i) }.padding(horizontal = 5.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(MODULE_ICONS[i], null, tint = if (on) S950 else S400, modifier = Modifier.size(d * 0.035f))
                Spacer(Modifier.width(2.dp))
                Text(label, color = if (on) S950 else S400, fontSize = fs(d, 0.033f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, maxLines = 1)
            }
        }
    }
}

private fun cardMod(border: Color = S800, bg: Brush = Brush.linearGradient(listOf(S900, S900))) =
    Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(bg).border(1.dp, border, RoundedCornerShape(16.dp))

// ===== Módulo 1: pulso en vivo con la onda =====
@Composable
private fun PulseModule(u: Ultra, d: Dp, ambient: Boolean) {
    val wave = rememberInfiniteTransition(label = "onda")
    val beatMs = if (u.heartRate in 40..200) 60000 / u.heartRate else 850
    val phase by wave.animateFloat(0f, 1f, infiniteRepeatable(tween(beatMs * 3, easing = LinearEasing)), label = "fase")
    val dot by wave.animateFloat(1f, 0.25f, infiniteRepeatable(tween(beatMs / 2), RepeatMode.Reverse), label = "punto")
    val stepPct = (u.steps.toFloat() / u.stepGoal).coerceIn(0f, 1f)
    val waveColor = if (u.powerSave) Emerald500 else Cyan400
    Column(cardMod().clickable { u.measure() }.padding(horizontal = 8.dp, vertical = 5.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(d * 0.025f).alpha(if (ambient) 1f else dot).clip(CircleShape).background(Rose500))
            Spacer(Modifier.width(4.dp))
            Text(if (u.heartRate > 0) "${u.heartRate}" else "--", color = Color.White, fontSize = fs(d, 0.06f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
            Spacer(Modifier.width(2.dp))
            Text(if (u.measuring) "MIDIENDO" else "BPM", color = Rose400, fontSize = fs(d, 0.036f), fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
            Icon(Icons.Filled.LocalFireDepartment, null, tint = Amber400, modifier = Modifier.size(d * 0.04f))
            Text("${u.calories}", color = S300, fontSize = fs(d, 0.04f), fontFamily = FontFamily.Monospace)
            Spacer(Modifier.width(4.dp))
            Icon(Icons.AutoMirrored.Filled.DirectionsWalk, null, tint = Cyan400, modifier = Modifier.size(d * 0.04f))
            Text("${u.steps}", color = S300, fontSize = fs(d, 0.04f), fontFamily = FontFamily.Monospace)
        }
        Spacer(Modifier.height(3.dp))
        // Onda que avanza al ritmo del pulso
        Canvas(Modifier.fillMaxWidth().height(d * 0.085f).clip(RoundedCornerShape(10.dp)).background(S950).border(1.dp, S800, RoundedCornerShape(10.dp))) {
            val mid = size.height * 0.6f
            drawLine(waveColor.copy(alpha = 0.15f), Offset(0f, size.height / 2), Offset(size.width, size.height / 2), 1f)
            val path = Path()
            val n = 90
            val shift = if (ambient) 0f else phase
            for (i in 0..n) {
                val x = size.width * i / n
                // 3 latidos a lo ancho
                val t = ((i.toFloat() / n) * 3f + shift * 3f) % 1f
                val y = mid - beatShape(t) * size.height * 0.5f
                if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(path, waveColor, style = Stroke(size.height * 0.05f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
        Spacer(Modifier.height(4.dp))
        Box(Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(50)).background(S800)) {
            Box(Modifier.fillMaxWidth(stepPct).fillMaxHeight().clip(RoundedCornerShape(50)).background(Brush.horizontalGradient(listOf(Cyan400, Emerald400))))
        }
    }
}

/** Forma de un latido (P, QRS y T) entre 0 y 1 */
private fun beatShape(t: Float): Float {
    fun g(c: Float, w: Float, h: Float) = h * exp(-((t - c) * (t - c)) / (2 * w * w))
    return g(0.18f, 0.03f, 0.12f) + g(0.36f, 0.008f, -0.18f) + g(0.40f, 0.012f, 1f) + g(0.44f, 0.01f, -0.3f) + g(0.65f, 0.05f, 0.22f)
}

// ===== Módulo 2: clima y sesión =====
@Composable
private fun WeatherModule(u: Ultra, d: Dp) {
    Row(Modifier.fillMaxWidth().height(d * 0.2f), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        val w = u.weather
        Column(
            Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(16.dp))
                .background(Brush.linearGradient(listOf(Sky950, S900))).border(1.dp, Sky300.copy(alpha = 0.25f), RoundedCornerShape(16.dp))
                .padding(horizontal = 7.dp, vertical = 5.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            if (w == null) {
                Icon(Icons.Filled.WbCloudy, null, tint = S500, modifier = Modifier.size(d * 0.06f))
                Text(u.weatherNote, color = S400, fontSize = fs(d, 0.034f), lineHeight = fs(d, 0.04f), maxLines = 3)
            } else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("${w.temp}°", color = Color.White, fontSize = fs(d, 0.07f), fontFamily = Display, modifier = Modifier.weight(1f))
                    Icon(weatherIcon(w.code), null, tint = Amber400, modifier = Modifier.size(d * 0.065f))
                }
                Text("${weatherText(w.code)} • ${w.humidity}%", color = Sky300, fontSize = fs(d, 0.033f), fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(if (w.place.isNotEmpty()) w.place else "Viento ${w.wind} km/h", color = S400, fontSize = fs(d, 0.032f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        val total = u.sessionMin * 60_000f
        val left = u.sessionLeft
        Column(
            Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(16.dp)).background(S900).border(1.dp, S800, RoundedCornerShape(16.dp))
                .pointerInput(Unit) { detectTapGestures(onTap = { u.toggleSession() }, onLongPress = { u.resetSession() }) }
                .padding(horizontal = 7.dp, vertical = 5.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("SESIÓN", color = Amber400, fontSize = fs(d, 0.034f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
                Box(Modifier.size(d * 0.06f).clip(CircleShape).background(Amber500.copy(alpha = 0.2f)), contentAlignment = Alignment.Center) {
                    Icon(if (u.sessionRunning) Icons.Filled.Pause else Icons.Filled.PlayArrow, null, tint = Amber400, modifier = Modifier.size(d * 0.042f))
                }
            }
            Text("%02d:%02d".format(left / 60000, (left / 1000) % 60), color = Color.White, fontSize = fs(d, 0.066f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
            Box(Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(50)).background(S800)) {
                Box(Modifier.fillMaxWidth((1f - left / total).coerceIn(0f, 1f)).fillMaxHeight().background(Amber400))
            }
        }
    }
}

fun weatherIcon(code: Int): ImageVector = when (code) {
    0 -> Icons.Filled.WbSunny
    1, 2, 3 -> Icons.Filled.WbCloudy
    45, 48 -> Icons.Filled.Cloud
    in 71..77, 85, 86 -> Icons.Filled.AcUnit
    in 95..99 -> Icons.Filled.Thunderstorm
    else -> Icons.Filled.Umbrella
}

fun weatherText(code: Int) = when (code) {
    0 -> "Despejado"
    1, 2 -> "Parcial"
    3 -> "Nublado"
    45, 48 -> "Niebla"
    in 51..57 -> "Llovizna"
    in 61..67, in 80..82 -> "Lluvia"
    in 71..77, 85, 86 -> "Nieve"
    in 95..99 -> "Tormenta"
    else -> "Variable"
}

// ===== Módulo 3: música con ecualizador =====
@Composable
private fun MusicModule(u: Ultra, d: Dp, ambient: Boolean) {
    val eq = rememberInfiniteTransition(label = "eq")
    val bars = listOf(550, 420, 680, 480).mapIndexed { i, ms ->
        eq.animateFloat(0.22f, 0.95f, infiniteRepeatable(tween(ms), RepeatMode.Reverse), label = "b$i")
    }
    val ctx = u.context
    Row(
        cardMod(Indigo400.copy(alpha = 0.3f), Brush.horizontalGradient(listOf(Indigo950, S900, Color(0xFF3B0764)))).padding(horizontal = 7.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier.size(d * 0.11f).clip(RoundedCornerShape(10.dp)).background(Indigo400.copy(alpha = 0.2f)).padding(d * 0.018f),
            horizontalArrangement = Arrangement.spacedBy(2.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            val colors = listOf(Cyan400, Indigo400, Purple400, Cyan400)
            bars.forEachIndexed { i, b ->
                val h = if (u.playing && !ambient) b.value else listOf(0.3f, 0.5f, 0.2f, 0.4f)[i]
                Box(Modifier.weight(1f).fillMaxHeight(h).clip(RoundedCornerShape(50)).background(colors[i]))
            }
        }
        Spacer(Modifier.width(6.dp))
        Column(
            Modifier.weight(1f).clickable {
                if (u.trackTitle.isEmpty() && !u.mediaAccess) u.askMedia()
                else if (u.trackApp == "PulsoMedia") Apps.open(ctx, Apps.MEDIA)
                else if (!Apps.open(ctx, Apps.MUSIC)) Apps.open(ctx, Apps.MEDIA)
            },
        ) {
            Text(
                when { u.trackTitle.isNotEmpty() -> u.trackTitle; else -> "Nada sonando" },
                color = Color.White, fontSize = fs(d, 0.045f), fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOf(u.trackApp, u.trackArtist).filter { it.isNotEmpty() }.joinToString(" • ").ifEmpty { "PulsoMusic • PulsoMedia" }, color = Indigo300, fontSize = fs(d, 0.036f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Box(Modifier.size(d * 0.1f).clip(CircleShape).background(Cyan500).clickable { u.feedback("toggle"); u.onMedia("play") }, contentAlignment = Alignment.Center) {
            Icon(if (u.playing) Icons.Filled.Pause else Icons.Filled.PlayArrow, null, tint = S950, modifier = Modifier.size(d * 0.06f))
        }
        Spacer(Modifier.width(3.dp))
        Box(Modifier.size(d * 0.1f).clip(CircleShape).background(S800).clickable { u.feedback(); u.onMedia("next") }, contentAlignment = Alignment.Center) {
            Icon(Icons.Filled.SkipNext, null, tint = S200, modifier = Modifier.size(d * 0.06f))
        }
    }
}

// ===== Módulo 4: brújula y altitud =====
@Composable
private fun CompassModule(u: Ultra, d: Dp) {
    Row(cardMod().padding(horizontal = 7.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(d * 0.17f).clip(CircleShape).background(S950).border(1.dp, Cyan500.copy(alpha = 0.4f), CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            // La rosa gira para que la N apunte al norte de verdad
            Box(Modifier.fillMaxSize().rotate(if (u.heading >= 0) -u.heading.toFloat() else 0f), contentAlignment = Alignment.Center) {
                Text("N", color = Rose500, fontSize = fs(d, 0.03f), fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.TopCenter))
                Canvas(Modifier.fillMaxSize()) {
                    val c = center
                    val r = size.minDimension / 2
                    drawLine(Rose500, c, Offset(c.x, c.y - r * 0.62f), r * 0.1f, StrokeCap.Round)
                    drawLine(Cyan400, c, Offset(c.x, c.y + r * 0.62f), r * 0.1f, StrokeCap.Round)
                }
            }
            Box(Modifier.size(d * 0.022f).clip(CircleShape).background(Color.White))
        }
        Spacer(Modifier.width(6.dp))
        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Cell("RUMBO", if (u.heading >= 0) "${u.heading}° ${direction(u.heading)}" else "—", Cyan400, d, Modifier.weight(1f))
            Cell("ALTITUD", u.altitude?.let { "$it m" } ?: "—", Emerald400, d, Modifier.weight(1f))
        }
    }
}

@Composable
private fun Cell(label: String, value: String, color: Color, d: Dp, modifier: Modifier) {
    Column(modifier.clip(RoundedCornerShape(8.dp)).background(S950.copy(alpha = 0.8f)).border(1.dp, S800, RoundedCornerShape(8.dp)).padding(horizontal = 5.dp, vertical = 3.dp)) {
        Text(label, color = S400, fontSize = fs(d, 0.03f), fontFamily = FontFamily.Monospace)
        Text(value, color = color, fontSize = fs(d, 0.042f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, maxLines = 1)
    }
}

fun direction(deg: Int) = listOf("N", "NE", "E", "SE", "S", "SO", "O", "NO")[((deg + 22) % 360) / 45]

// ===== Accesos fijos de abajo =====
@Composable
private fun Dock(u: Ultra, d: Dp) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(d * 0.03f)) {
        DockIcon(Icons.Filled.Tune, d) { u.navigate(U.QUICK) }
        Row(
            Modifier.clip(RoundedCornerShape(50)).background(S900).border(1.dp, Cyan500.copy(alpha = 0.4f), RoundedCornerShape(50))
                .clickable { u.navigate(U.CFG) }.padding(horizontal = 9.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Settings, null, tint = Cyan300, modifier = Modifier.size(d * 0.04f))
            Spacer(Modifier.width(3.dp))
            Text("Ajustes", color = Cyan300, fontSize = fs(d, 0.04f), fontWeight = FontWeight.SemiBold)
        }
        DockIcon(Icons.Filled.Palette, d) { u.cycleFace() }
    }
}

@Composable
private fun DockIcon(icon: ImageVector, d: Dp, onClick: () -> Unit) {
    Box(
        Modifier.size(d * 0.085f).clip(CircleShape).background(S900).border(1.dp, S800, CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, null, tint = S300, modifier = Modifier.size(d * 0.045f)) }
}

/** La esfera puesta en el reloj, detrás del sistema: los toques se le pasan a ella */
@Composable
fun InstalledFace() {
    val view = LocalView.current
    Box(Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures(onTap = { Wall.tap(view, it.x, it.y) }) })
}
