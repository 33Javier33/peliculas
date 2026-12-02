package cl.carlospnauto.ultra

import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.WbSunny
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.ScalingLazyListScope
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.LocalDateTime
import kotlin.math.abs

// ===== Colores (pizarra + cian) =====
val S950 = Color(0xFF020617)
val S900 = Color(0xFF0F172A)
val S800 = Color(0xFF1E293B)
val S700 = Color(0xFF334155)
val S600 = Color(0xFF475569)
val S500 = Color(0xFF64748B)
val S400 = Color(0xFF94A3B8)
val S300 = Color(0xFFCBD5E1)
val S200 = Color(0xFFE2E8F0)
val Cyan300 = Color(0xFF67E8F9)
val Cyan400 = Color(0xFF22D3EE)
val Cyan500 = Color(0xFF06B6D4)
val Cyan600 = Color(0xFF0891B2)
val Amber300 = Color(0xFFFCD34D)
val Amber400 = Color(0xFFFBBF24)
val Amber500 = Color(0xFFF59E0B)
val Amber600 = Color(0xFFD97706)
val Rose400 = Color(0xFFFB7185)
val Rose500 = Color(0xFFF43F5E)
val Emerald400 = Color(0xFF34D399)
val Emerald500 = Color(0xFF10B981)
val Emerald600 = Color(0xFF059669)
val Purple400 = Color(0xFFC084FC)
val Purple500 = Color(0xFFA855F7)
val Purple600 = Color(0xFF9333EA)
val Indigo300 = Color(0xFFA5B4FC)
val Indigo400 = Color(0xFF818CF8)
val Indigo950 = Color(0xFF1E1B4B)
val Sky300 = Color(0xFF7DD3FC)
val Sky950 = Color(0xFF082F49)
val Blue500 = Color(0xFF3B82F6)
val Blue600 = Color(0xFF2563EB)
val FstnBg = Color(0xFF93A386)
val FstnInk = Color(0xFF111A0E)

val Display = FontFamily(Font(R.font.michroma))
val Hud = FontFamily(android.graphics.Typeface.create("sans-serif-condensed", android.graphics.Typeface.BOLD))

val DAYS = listOf("DOM", "LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB")
val MONTHS = listOf("ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC")
fun dateOf(t: LocalDateTime) = "${DAYS[t.dayOfWeek.value % 7]} ${t.dayOfMonth} ${MONTHS[t.monthValue - 1]}"
fun hourOf(u: Ultra, t: LocalDateTime) = if (u.is24) t.hour else (t.hour % 12).let { if (it == 0) 12 else it }

/** Tamaño de letra proporcional a la pantalla */
@Composable
fun fs(d: Dp, k: Float): TextUnit = with(LocalDensity.current) { (d * k).toSp() }

/** Color de acento (verde con ahorro de energía) */
val Ultra.accent get() = if (powerSave) Emerald400 else Cyan400

@Composable
fun UltraRoot(u: Ultra) {
    MaterialTheme {
        var now by remember { mutableStateOf(LocalDateTime.now()) }
        LaunchedEffect(u.ambient, u.ambientTick) {
            now = LocalDateTime.now()
            while (!u.ambient) {
                delay(1000L - System.currentTimeMillis() % 1000)
                now = LocalDateTime.now()
                u.tickSession()
                if (u.view != U.FACE && u.view != U.FLASH && u.booting.isEmpty() &&
                    SystemClock.uptimeMillis() - u.lastTouch > u.timeout * 1000L
                ) u.home()
            }
        }
        // Brújula y barómetro: solo con su módulo a la vista
        LaunchedEffect(u.view, u.module, u.ambient) { u.onHealth() }
        BackHandler(enabled = u.view != U.FACE || u.fstn) { u.back() }

        // Rueda o bisel: siempre llega aquí
        val focus = remember { FocusRequester() }
        LaunchedEffect(u.view, u.ambient, u.fstn, u.booting) { runCatching { focus.requestFocus() } }

        BoxWithConstraints(
            Modifier
                .fillMaxSize()
                .background(if (u.face == Wall.FACE && (u.view == U.FACE || u.ambient)) Color.Transparent else Color.Black)
                .onRotaryScrollEvent { u.rotate(it.verticalScrollPixels); true }
                .focusRequester(focus)
                .focusable()
                .pointerInput(Unit) {
                    awaitPointerEventScope {
                        while (true) {
                            awaitPointerEvent(PointerEventPass.Initial)
                            u.lastTouch = SystemClock.uptimeMillis()
                        }
                    }
                },
        ) {
            val d = maxWidth
            if (u.ambient) {
                Ambient(u, now, d)
                return@BoxWithConstraints
            }

            AnimatedContent(
                targetState = u.view,
                transitionSpec = {
                    (fadeIn(tween(180)) + scaleIn(tween(180, easing = FastOutSlowInEasing), initialScale = 0.95f)) togetherWith fadeOut(tween(80))
                },
                label = "vista",
            ) { v ->
                val gestures = if (v == U.FACE) {
                    // Esfera: abajo → panel rápido; arriba → apps; a los lados → módulo
                    Modifier.pointerInput(Unit) {
                        var dx = 0f
                        var dy = 0f
                        detectDragGestures(
                            onDragStart = { dx = 0f; dy = 0f },
                            onDragEnd = {
                                if (abs(dy) > abs(dx)) {
                                    if (dy > size.height * 0.18f) u.navigate(U.QUICK)
                                    else if (dy < -size.height * 0.18f) u.navigate(U.APPS)
                                } else if (abs(dx) > size.width * 0.18f) u.stepModule(if (dx < 0) 1 else -1)
                            },
                        ) { _, a -> dx += a.x; dy += a.y }
                    }
                } else {
                    Modifier.pointerInput(v) {
                        var dx = 0f
                        detectHorizontalDragGestures(
                            onDragStart = { dx = 0f },
                            onDragEnd = { if (dx > size.width * 0.22f) u.back() },
                        ) { _, a -> dx += a }
                    }
                }
                Box(Modifier.fillMaxSize().then(gestures)) {
                    when (v) {
                        U.FACE -> UltraFace(u, now, d)
                        U.QUICK -> QuickPanel(u)
                        U.FLASH -> Flashlight(u, d)
                        U.APPS -> AppsScreen(u)
                        U.NOTIF -> NotifScreen(u)
                        U.CFG -> CfgMain(u)
                        U.DISPLAY -> CfgDisplay(u)
                        U.NET -> CfgNetwork(u)
                        U.SOUND -> CfgSound(u)
                        U.HEALTH -> CfgHealth(u)
                        U.BATTERY -> CfgBattery(u)
                        U.SYSTEM -> CfgSystem(u)
                    }
                }
            }

            if (u.fstn) Fstn(u, now, d, ambient = false)
            Toast(u, d)
            if (u.booting.isNotEmpty()) Reboot(u)
        }
    }
}

// ===== Bajo consumo: solo la hora, la esfera completa atenuada o la pantalla FSTN =====
@Composable
private fun Ambient(u: Ultra, now: LocalDateTime, d: Dp) {
    val t = now.withSecond(0)
    when {
        u.face == Wall.FACE -> Box(Modifier.fillMaxSize())
        !u.aod || u.powerSave -> Box(Modifier.fillMaxSize().background(Color.Black))
        u.aodStyle == "fstn" -> Fstn(u, t, d, ambient = true)
        u.aodStyle == "completa" -> Box(Modifier.fillMaxSize()) {
            UltraFace(u, t, d, ambient = true)
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.45f)))
        }
        // «Hora»: lo esencial de cada esfera (la analógica sigue analógica, sin segundero)
        u.face == "chrono" -> Box(Modifier.fillMaxSize().background(Color.Black)) {
            DialMarks(full = false)
            Text(dateOf(t), color = S500, fontSize = fs(d, 0.05f), fontFamily = FontFamily.Monospace, modifier = Modifier.align(Alignment.TopCenter).padding(top = d * 0.24f))
            DialHands(u, t, seconds = false, hollow = true)
        }
        u.face == "retro" -> Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
            RetroTime(u, t, d, dim = true)
        }
        else -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("%02d:%02d".format(hourOf(u, t), t.minute), color = S400, fontSize = fs(d, 0.17f), fontFamily = Display)
                Text("PULSO ULTRA", color = S600, fontSize = fs(d, 0.04f), fontFamily = FontFamily.Monospace, letterSpacing = 2.sp)
            }
        }
    }
}

// ===== Pantalla secundaria FSTN (verde monocromática, de bajo consumo) =====
@Composable
fun Fstn(u: Ultra, now: LocalDateTime, d: Dp, ambient: Boolean) {
    val pulse = rememberInfiniteTransition(label = "fstn")
    val a by pulse.animateFloat(0.4f, 0.9f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "a")
    Box(
        Modifier
            .fillMaxSize()
            .background(FstnBg)
            .then(if (!ambient) Modifier.clickable { u.fstn = false; u.feedback() } else Modifier),
    ) {
        // Puntos de la pantalla y sombra del borde
        Canvas(Modifier.fillMaxSize()) {
            val step = size.width / 70f
            var y = step / 2
            while (y < size.height) {
                var x = step / 2
                while (x < size.width) { drawCircle(FstnInk.copy(alpha = 0.08f), step * 0.18f, Offset(x, y)); x += step }
                y += step
            }
            drawCircle(Brush.radialGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.35f)), center, size.minDimension / 2), size.minDimension / 2, center)
        }
        Column(
            Modifier.fillMaxSize().padding(vertical = d * 0.12f),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            Text("FSTN ULTRA SAVER • ${u.battery}%", color = FstnInk.copy(alpha = 0.8f), fontSize = fs(d, 0.042f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, letterSpacing = 1.sp)
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(dateOf(now), color = FstnInk, fontSize = fs(d, 0.055f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, letterSpacing = 2.sp)
                Text("%02d:%02d".format(hourOf(u, now), now.minute), color = FstnInk, fontSize = fs(d, 0.24f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, letterSpacing = (-2).sp)
                Row(
                    Modifier.border(1.dp, FstnInk.copy(alpha = 0.35f), RoundedCornerShape(4.dp)).padding(horizontal = 10.dp, vertical = 3.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text("PASOS ${u.steps}", color = FstnInk, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                    Text("♥ ${if (u.heartRate > 0) u.heartRate else "--"}", color = FstnInk, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                }
            }
            Text(
                if (ambient) "BAJO CONSUMO" else "TOCA PARA VOLVER A AMOLED",
                color = FstnInk, fontSize = fs(d, 0.036f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace,
                modifier = Modifier.alpha(if (ambient) 0.7f else a),
            )
        }
    }
}

// ===== Linterna =====
@Composable
private fun Flashlight(u: Ultra, d: Dp) {
    Box(Modifier.fillMaxSize().background(Color.White).clickable { u.back() }, contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(Icons.Filled.WbSunny, null, tint = Amber500, modifier = Modifier.size(d * 0.2f))
            Text("LINTERNA", color = S900, fontSize = fs(d, 0.06f), fontFamily = Display)
            Text("Toca para apagar", color = S500, fontSize = fs(d, 0.045f))
        }
    }
}

// ===== Aviso dentro de la pantalla =====
@Composable
private fun Toast(u: Ultra, d: Dp) {
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(u.toastId) {
        if (u.toast == null) return@LaunchedEffect
        shown = true
        delay(1600)
        shown = false
    }
    Box(Modifier.fillMaxSize().padding(top = d * 0.07f), contentAlignment = Alignment.TopCenter) {
        AnimatedVisibility(
            visible = shown,
            enter = fadeIn(tween(200)) + slideInVertically(tween(200)) { -it },
            exit = fadeOut(tween(200)) + slideOutVertically(tween(200)) { -it },
        ) {
            val t = u.toast
            Row(
                Modifier.clip(RoundedCornerShape(50)).background(S800.copy(alpha = 0.96f))
                    .border(1.dp, Cyan500.copy(alpha = 0.4f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(6.dp).clip(CircleShape).background(t?.second ?: Cyan400))
                Spacer(Modifier.width(6.dp))
                Text(t?.first ?: "", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Medium, maxLines = 1)
            }
        }
    }
}

// ===== Reinicio (círculo girando) =====
@Composable
private fun Reboot(u: Ultra) {
    val spin = rememberInfiniteTransition(label = "reinicio")
    val deg by spin.animateFloat(0f, 360f, infiniteRepeatable(tween(900, easing = LinearEasing)), label = "g")
    LaunchedEffect(Unit) {
        delay(1500)
        u.refresh()
        u.booting = ""
        u.home()
        u.toast("Sistema listo")
    }
    Box(Modifier.fillMaxSize().background(Color.Black).clickable(enabled = false) {}, contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Canvas(Modifier.size(44.dp).rotate(deg)) {
                drawArc(Cyan400, 0f, 280f, false, style = Stroke(size.width * 0.08f, cap = StrokeCap.Round))
            }
            Spacer(Modifier.height(10.dp))
            Text("PULSO ULTRA", color = Color.White, fontSize = 12.sp, fontFamily = Display, letterSpacing = 2.sp)
            Text(u.booting, color = Cyan400, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
        }
    }
}

// ===================== Piezas de los menús =====================

/** Lista con rueda: cabecera «‹ TÍTULO» y el contenido */
@Composable
fun Screen(u: Ultra, title: String, content: ScalingLazyListScope.() -> Unit) {
    val state = rememberScalingLazyListState()
    val scope = rememberCoroutineScope()
    DisposableEffect(state) {
        u.rotary = { px -> scope.launch { state.scrollBy(px) } }
        onDispose { u.rotary = null }
    }
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize().background(Color.Black),
        state = state,
        verticalArrangement = Arrangement.spacedBy(6.dp),
        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 24.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.clip(RoundedCornerShape(50)).clickable { u.back() }.padding(4.dp)) {
                Box(Modifier.size(24.dp).clip(CircleShape).background(S900), contentAlignment = Alignment.Center) {
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, null, tint = Cyan400, modifier = Modifier.size(16.dp))
                }
                Spacer(Modifier.width(6.dp))
                Text(title.uppercase(), color = Color.White, fontSize = 11.sp, fontFamily = Display, letterSpacing = 1.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        content()
    }
}

/** Escala de letra de los menús (Normal o Grande) */
val Ultra.k get() = if (bigFont) 1.15f else 1f

@Composable
fun Card(modifier: Modifier = Modifier, border: Color = S800, bg: Brush = Brush.linearGradient(listOf(S900, S900)), onClick: (() -> Unit)? = null, content: @Composable () -> Unit) {
    Box(
        modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(bg).border(1.dp, border, RoundedCornerShape(18.dp))
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(10.dp),
    ) { content() }
}

@Composable
fun NavRow(u: Ultra, icon: ImageVector, color: Color, title: String, sub: String, onClick: () -> Unit) {
    Card(onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(32.dp).clip(CircleShape).background(S800), contentAlignment = Alignment.Center) {
                Icon(icon, null, tint = color, modifier = Modifier.size(17.dp))
            }
            Spacer(Modifier.width(9.dp))
            Column(Modifier.weight(1f)) {
                Text(title, color = Color.White, fontSize = (13 * u.k).sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(sub, color = S400, fontSize = (11 * u.k).sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = S500, modifier = Modifier.size(16.dp))
        }
    }
}

@Composable
fun ToggleItem(u: Ultra, title: String, sub: String?, on: Boolean, icon: ImageVector, color: Color = Cyan500, onClick: () -> Unit) {
    Card(onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(28.dp).clip(CircleShape).background(S800), contentAlignment = Alignment.Center) {
                Icon(icon, null, tint = S300, modifier = Modifier.size(15.dp))
            }
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f)) {
                Text(title, color = Color.White, fontSize = (12.5f * u.k).sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (sub != null) Text(sub, color = S400, fontSize = (10 * u.k).sp, maxLines = 2, lineHeight = (12 * u.k).sp)
            }
            Spacer(Modifier.width(6.dp))
            Switch(on, color)
        }
    }
}

@Composable
fun Switch(on: Boolean, color: Color) {
    val x = remember { Animatable(if (on) 1f else 0f) }
    LaunchedEffect(on) { x.animateTo(if (on) 1f else 0f, tween(180)) }
    Box(Modifier.width(36.dp).height(20.dp).clip(RoundedCornerShape(50)).background(if (on) color else S700).padding(2.dp)) {
        Box(Modifier.offset(x = 16.dp * x.value).size(16.dp).clip(CircleShape).background(Color.White))
    }
}

@Composable
fun Stepper(u: Ultra, label: String, value: String, valueColor: Color, fraction: Float, bar: Color, note: String? = null, onMinus: () -> Unit, onPlus: () -> Unit) {
    Card {
        Column {
            Row {
                Text(label, color = S200, fontSize = (12.5f * u.k).sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                Text(value, color = valueColor, fontSize = (12.5f * u.k).sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                RoundBtn(Icons.Filled.Remove, onMinus)
                Box(Modifier.weight(1f).padding(horizontal = 8.dp).height(6.dp).clip(RoundedCornerShape(50)).background(S700)) {
                    Box(Modifier.fillMaxWidth(fraction.coerceIn(0f, 1f)).height(6.dp).clip(RoundedCornerShape(50)).background(bar))
                }
                RoundBtn(Icons.Filled.Add, onPlus)
            }
            if (note != null) { Spacer(Modifier.height(5.dp)); Text(note, color = Emerald400, fontSize = 10.sp) }
        }
    }
}

@Composable
fun RoundBtn(icon: ImageVector, onClick: () -> Unit) {
    Box(Modifier.size(30.dp).clip(CircleShape).background(S800).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = S200, modifier = Modifier.size(16.dp))
    }
}

@Composable
fun Choices(u: Ultra, title: String, titleColor: Color, options: List<Pair<String, String>>, selected: String, on: Color, onText: Color, columns: Int, onSelect: (String) -> Unit) {
    Card {
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Text(title, color = titleColor, fontSize = (12.5f * u.k).sp, fontWeight = FontWeight.Medium)
            options.chunked(columns).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    row.forEach { (id, label) ->
                        val sel = id == selected
                        Box(
                            Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(if (sel) on else S800)
                                .clickable { onSelect(id) }.padding(vertical = 7.dp, horizontal = 2.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(label, color = if (sel) onText else S400, fontSize = (11 * u.k).sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 1)
                        }
                    }
                    repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

@Composable
fun ActionButton(text: String, icon: ImageVector, color: Color, border: Color = S700, bg: Color = S900, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(bg).border(1.dp, border, RoundedCornerShape(18.dp))
            .clickable(onClick = onClick).padding(vertical = 10.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, null, tint = color, modifier = Modifier.size(15.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, color = color, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun InfoRow(k: String, v: String, color: Color = Color.White) {
    Row {
        Text(k, color = S400, fontSize = 11.sp, fontFamily = FontFamily.Monospace, modifier = Modifier.weight(1f))
        Text(v, color = color, fontSize = 11.sp, fontFamily = FontFamily.Monospace, maxLines = 1)
    }
}
