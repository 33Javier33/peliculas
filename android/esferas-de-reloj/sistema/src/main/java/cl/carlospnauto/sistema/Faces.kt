package cl.carlospnauto.sistema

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
import androidx.compose.material.icons.filled.AirplanemodeActive
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.BatteryStd
import androidx.compose.material.icons.filled.BluetoothDisabled
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.Menu
import androidx.compose.runtime.Composable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import java.time.LocalDateTime
import kotlin.math.cos
import kotlin.math.sin

/** Pantalla normal, bajo consumo completo (todo atenuado) o bajo consumo simple (lo esencial de cada esfera) */
const val AOD_NONE = 0
const val AOD_FULL = 1
const val AOD_SIMPLE = 2

@Composable
fun WatchFace(os: Os, now: LocalDateTime, d: Dp, aod: Int = AOD_NONE) {
    when (os.face) {
        Wall.FACE -> InstalledFace()
        "analog" -> AnalogFace(os, now, d, aod)
        "minimal" -> MinimalFace(os, now, d, aod)
        else -> SportFace(os, now, d, aod)
    }
}

/** Íconos de estado: avión, no molestar, ahorro y Bluetooth apagado */
@Composable
private fun StatusBadges(os: Os, size: Dp = 12.dp) {
    Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
        if (os.airplane) Icon(Icons.Filled.AirplanemodeActive, null, tint = Amber400, modifier = Modifier.size(size))
        if (os.dnd) Icon(Icons.Filled.DarkMode, null, tint = Purple400, modifier = Modifier.size(size))
        if (os.powerSave) Icon(Icons.Filled.BatteryChargingFull, null, tint = Emerald400, modifier = Modifier.size(size))
        if (!os.bluetooth && !os.airplane) Icon(Icons.Filled.BluetoothDisabled, null, tint = Z500, modifier = Modifier.size(size))
    }
}

private fun Os.batteryColor() = if (battery <= 20 && !charging) Rose400 else Emerald400

// ===== 1. Digital deportivo =====
@Composable
private fun SportFace(os: Os, now: LocalDateTime, d: Dp, aod: Int) {
    val simple = aod == AOD_SIMPLE
    val pulse = rememberInfiniteTransition(label = "dos puntos")
    val colon by pulse.animateFloat(1f, 0.35f, infiniteRepeatable(tween(1000), RepeatMode.Reverse), label = "a")
    val stepPct = (os.steps.toFloat() / os.stepGoal).coerceIn(0f, 1f)
    Column(
        Modifier
            .fillMaxSize()
            .background(if (aod != AOD_NONE) Brush.verticalGradient(listOf(Color.Black, Color.Black)) else Brush.verticalGradient(listOf(Z950, Color.Black, Z950)))
            .padding(top = d * 0.09f, bottom = d * 0.06f),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        // Arriba: fecha, estado y batería
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(dateOf(now), color = if (simple) Z500 else Z300, fontSize = fs(d, 0.056f), fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp)
                Spacer(Modifier.width(d * 0.04f))
                Text("${os.battery}%", color = if (simple) Z500 else os.batteryColor(), fontSize = fs(d, 0.056f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                Icon(if (os.charging) Icons.Filled.BatteryChargingFull else Icons.Filled.BatteryStd, null, tint = if (simple) Z500 else os.batteryColor(), modifier = Modifier.size(d * 0.06f))
            }
            StatusBadges(os)
        }

        // Hora grande
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("%02d".format(hour(os, now)), color = if (simple) Z300 else Color.White, fontSize = fs(d, 0.25f), fontWeight = if (simple) FontWeight.Light else FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, letterSpacing = (-1).sp)
                Text(":", color = os.accent, fontSize = fs(d, 0.17f), fontWeight = FontWeight.Bold, modifier = Modifier.alpha(if (aod != AOD_NONE) 0.7f else colon))
                Text("%02d".format(now.minute), color = if (simple) os.accent.copy(alpha = 0.75f) else os.accent, fontSize = fs(d, 0.25f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, letterSpacing = (-1).sp)
            }
            if (!simple) Row(verticalAlignment = Alignment.CenterVertically) {
                Text("SEG", color = Z500, fontSize = fs(d, 0.045f), fontWeight = FontWeight.SemiBold, letterSpacing = 2.sp)
                Spacer(Modifier.width(6.dp))
                Box(
                    Modifier.clip(RoundedCornerShape(6.dp)).background(Z900).border(1.dp, Z800, RoundedCornerShape(6.dp))
                        .padding(horizontal = 7.dp, vertical = 1.dp),
                ) { Text("%02d".format(now.second), color = Z400, fontSize = fs(d, 0.055f), fontFamily = FontFamily.Monospace) }
            }
        }

        // Pasos y pulso (en bajo consumo simple quedan solo los números)
        if (simple) {
            Row(horizontalArrangement = Arrangement.spacedBy(d * 0.06f), verticalAlignment = Alignment.CenterVertically) {
                Text("%,d pasos".format(os.steps), color = Z500, fontSize = fs(d, 0.05f), fontFamily = FontFamily.Monospace)
                Text("♥ ${if (os.heartRate > 0) os.heartRate else "--"}", color = Z500, fontSize = fs(d, 0.05f), fontFamily = FontFamily.Monospace)
            }
            Spacer(Modifier.height(d * 0.08f))
        }
        if (!simple) Row(Modifier.width(d * 0.76f), horizontalArrangement = Arrangement.spacedBy(d * 0.03f)) {
            Box(
                Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(Z900).border(1.dp, Z800, RoundedCornerShape(16.dp))
                    .clickable { os.navigate(V.ACTIVITY) }.padding(horizontal = 9.dp, vertical = 7.dp),
            ) {
                Column {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("PASOS", color = Z400, fontSize = fs(d, 0.045f), modifier = Modifier.weight(1f))
                        Icon(Icons.AutoMirrored.Filled.DirectionsWalk, null, tint = Amber400, modifier = Modifier.size(d * 0.055f))
                    }
                    Text("%,d".format(os.steps), color = Color.White, fontSize = fs(d, 0.07f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, maxLines = 1)
                    Spacer(Modifier.height(4.dp))
                    Box(Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(50)).background(Z800)) {
                        Box(Modifier.fillMaxWidth(stepPct).fillMaxHeight().clip(RoundedCornerShape(50)).background(Amber400))
                    }
                }
            }
            Box(
                Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(Z900).border(1.dp, Z800, RoundedCornerShape(16.dp))
                    .clickable { os.navigate(V.HEART) }.padding(horizontal = 9.dp, vertical = 7.dp),
            ) {
                Column {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("PULSO", color = Z400, fontSize = fs(d, 0.045f), modifier = Modifier.weight(1f))
                        Icon(Icons.Filled.Favorite, null, tint = Rose, modifier = Modifier.size(d * 0.055f).beating())
                    }
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(if (os.heartRate > 0) "${os.heartRate}" else "--", color = Color.White, fontSize = fs(d, 0.07f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                        Spacer(Modifier.width(3.dp))
                        Text("BPM", color = Z400, fontSize = fs(d, 0.042f), modifier = Modifier.padding(bottom = 2.dp))
                    }
                    Text(if (os.continuousHr) "En vivo" else "Manual", color = Emerald400, fontSize = fs(d, 0.04f))
                }
            }
        }

        // Menú de apps
        if (!simple) Row(
            Modifier.width(d * 0.48f).clip(RoundedCornerShape(50)).background(Z900).border(1.dp, Z800, RoundedCornerShape(50))
                .clickable { os.navigate(V.MENU) }.padding(vertical = d * 0.025f),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.GridView, null, tint = os.accent, modifier = Modifier.size(d * 0.055f))
            Spacer(Modifier.width(5.dp))
            Text("Menú de apps", color = Z300, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Medium)
        }
    }
}

// ===== 2. Analógico clásico =====
@Composable
private fun AnalogFace(os: Os, now: LocalDateTime, d: Dp, aod: Int) {
    val accent = os.accentBg
    val simple = aod == AOD_SIMPLE
    Box(Modifier.fillMaxSize().background(if (aod != AOD_NONE) Color.Black else Z950), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val c = Offset(size.width / 2, size.height / 2)
            val r = size.minDimension / 2
            if (!simple) {
                drawCircle(Brush.verticalGradient(listOf(Z900, Color.Black)), r * 0.97f, c)
                drawCircle(Z800, r * 0.97f, c, style = Stroke(r * 0.015f))
            }
            // Marcas de las horas (las de 12, 3, 6 y 9 más grandes) y de los minutos
            for (i in 0 until 60) {
                val a = Math.toRadians(i * 6.0 - 90)
                val major = i % 15 == 0
                val hourMark = i % 5 == 0
                if (simple && !hourMark) continue
                val outer = r * 0.92f
                val inner = when { major -> r * 0.80f; hourMark -> r * 0.85f; else -> r * 0.89f }
                drawLine(
                    if (simple) (if (major) Z300 else Z600) else if (major) Color.White else if (hourMark) Z400 else Z700,
                    Offset(c.x + cos(a).toFloat() * inner, c.y + sin(a).toFloat() * inner),
                    Offset(c.x + cos(a).toFloat() * outer, c.y + sin(a).toFloat() * outer),
                    strokeWidth = if (major) r * 0.035f else if (hourMark) r * 0.022f else r * 0.008f,
                    cap = StrokeCap.Round,
                )
            }
        }

        // Fecha arriba y batería abajo, dentro de la esfera
        Column(Modifier.fillMaxSize().padding(vertical = d * 0.2f), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.SpaceBetween) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(dateOf(now), color = if (simple) Z500 else Z300, fontSize = fs(d, 0.05f), fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp)
                if (!simple) StatusBadges(os, 10.dp)
            }
            if (!simple) Column(horizontalAlignment = Alignment.CenterHorizontally) {
                // Sub-esfera del pulso
                Row(
                    Modifier.clip(RoundedCornerShape(50)).background(Z900.copy(alpha = 0.85f)).border(1.dp, Z800, RoundedCornerShape(50))
                        .clickable { os.navigate(V.HEART) }.padding(horizontal = 8.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.Favorite, null, tint = Rose, modifier = Modifier.size(d * 0.045f).beating())
                    Spacer(Modifier.width(3.dp))
                    Text(if (os.heartRate > 0) "${os.heartRate}" else "--", color = Z200, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                }
                Spacer(Modifier.height(4.dp))
                Text("${os.battery}%", color = os.batteryColor(), fontSize = fs(d, 0.045f), fontFamily = FontFamily.Monospace)
            }
        }

        // Manecillas
        Canvas(Modifier.fillMaxSize()) {
            val c = Offset(size.width / 2, size.height / 2)
            val r = size.minDimension / 2
            fun hand(deg: Double, len: Float, w: Float, color: Color, tail: Float = 0.1f) {
                val a = Math.toRadians(deg - 90)
                val dx = cos(a).toFloat()
                val dy = sin(a).toFloat()
                drawLine(color, Offset(c.x - dx * r * tail, c.y - dy * r * tail), Offset(c.x + dx * len, c.y + dy * len), w, StrokeCap.Round)
            }
            val h = (now.hour % 12) * 30.0 + now.minute * 0.5
            val m = now.minute * 6.0 + now.second * 0.1
            val s = now.second * 6.0
            if (simple) {
                // Bajo consumo: manecillas huecas (encienden pocos puntos) y sin segundero
                hand(h, r * 0.48f, r * 0.06f, Z300)
                hand(h, r * 0.48f, r * 0.03f, Color.Black)
                hand(m, r * 0.70f, r * 0.045f, Z300)
                hand(m, r * 0.70f, r * 0.02f, Color.Black)
                drawCircle(Z300, r * 0.045f, c)
                drawCircle(Color.Black, r * 0.02f, c)
                return@Canvas
            }
            hand(h, r * 0.48f, r * 0.06f, Color.White)
            hand(m, r * 0.70f, r * 0.04f, Z300)
            if (aod == AOD_NONE) hand(s, r * 0.82f, r * 0.016f, accent, 0.18f)
            drawCircle(Color.White, r * 0.055f, c)
            drawCircle(Z900, r * 0.025f, c)
        }

        // Aplicaciones (abajo)
        if (!simple) Row(
            Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.045f).clip(RoundedCornerShape(50)).background(Z900)
                .border(1.dp, Z800, RoundedCornerShape(50)).clickable { os.navigate(V.MENU) }.padding(horizontal = 12.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Apps, null, tint = os.accent, modifier = Modifier.size(d * 0.05f))
            Spacer(Modifier.width(4.dp))
            Text("Aplicaciones", color = Z300, fontSize = fs(d, 0.046f), fontWeight = FontWeight.Medium)
        }
    }
}

// ===== 3. Minimalista OLED =====
@Composable
private fun MinimalFace(os: Os, now: LocalDateTime, d: Dp, aod: Int) {
    val simple = aod == AOD_SIMPLE
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        Column(
            Modifier.fillMaxSize().padding(start = d * 0.2f, end = d * 0.14f, top = d * 0.12f, bottom = d * 0.1f),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(dateOf(now), color = Z400, fontSize = fs(d, 0.055f), fontWeight = FontWeight.Light, letterSpacing = 3.sp, modifier = Modifier.weight(1f))
                StatusBadges(os, 10.dp)
            }
            Row(Modifier.padding(start = d * 0.02f)) {
                Box(Modifier.width(2.dp).height(d * 0.5f).background(if (simple) os.accentBg.copy(alpha = 0.5f) else os.accentBg))
                Column(Modifier.padding(start = d * 0.04f)) {
                    Text("%02d".format(hour(os, now)), color = if (simple) Z400 else Color.White, fontSize = fs(d, 0.27f), fontWeight = FontWeight.Light, letterSpacing = (-2).sp, lineHeight = fs(d, 0.25f))
                    Text("%02d".format(now.minute), color = if (simple) os.accent.copy(alpha = 0.7f) else os.accent, fontSize = fs(d, 0.27f), fontWeight = FontWeight.Bold, letterSpacing = (-2).sp, lineHeight = fs(d, 0.25f))
                }
            }
            Column {
                Box(Modifier.fillMaxWidth().height(1.dp).background(Z900))
                Spacer(Modifier.height(5.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Favorite, null, tint = Rose, modifier = Modifier.size(d * 0.05f))
                    Spacer(Modifier.width(3.dp))
                    Text(if (os.heartRate > 0) "${os.heartRate}" else "--", color = Z400, fontSize = fs(d, 0.052f), fontFamily = FontFamily.Monospace)
                    Spacer(Modifier.width(10.dp))
                    Icon(Icons.Filled.BatteryStd, null, tint = Emerald400, modifier = Modifier.size(d * 0.05f))
                    Text("${os.battery}%", color = Z400, fontSize = fs(d, 0.052f), fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
                    if (!simple) Box(
                        Modifier.size(d * 0.13f).clip(CircleShape).background(Z900).clickable { os.navigate(V.MENU) },
                        contentAlignment = Alignment.Center,
                    ) { Icon(Icons.Filled.Menu, null, tint = Z200, modifier = Modifier.size(d * 0.065f)) }
                }
            }
        }
    }
}

/** La esfera puesta en el reloj, detrás del sistema: los toques se le pasan a ella */
@Composable
fun InstalledFace() {
    val view = LocalView.current
    Box(Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures(onTap = { Wall.tap(view, it.x, it.y) }) })
}
