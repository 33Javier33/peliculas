package cl.carlospnauto.hybrid

import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalDensity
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

// ===== Colores (estilo de reloj moderno, oscuro con azul) =====
val Card1 = Color(0xFF1C1C1E)
val Card2 = Color(0xFF2C2C2E)
val Z300 = Color(0xFFD4D4D8)
val Z400 = Color(0xFFA1A1AA)
val Z500 = Color(0xFF71717A)
val Z700 = Color(0xFF3F3F46)
val Z800 = Color(0xFF27272A)
val Blue400 = Color(0xFF60A5FA)
val Green500 = Color(0xFF22C55E)
val Emerald400 = Color(0xFF34D399)
val Emerald500 = Color(0xFF10B981)
val Rose400 = Color(0xFFFB7185)
val Rose500 = Color(0xFFF43F5E)
val Orange500 = Color(0xFFF97316)
val Amber400 = Color(0xFFFBBF24)
val Amber500 = Color(0xFFF59E0B)
val Sky500 = Color(0xFF0EA5E9)
val Pink500 = Color(0xFFEC4899)
val Teal500 = Color(0xFF14B8A6)
val Yellow500 = Color(0xFFEAB308)
val Indigo500 = Color(0xFF6366F1)
val Cyan500 = Color(0xFF06B6D4)
val Violet500 = Color(0xFF8B5CF6)
val Red500 = Color(0xFFEF4444)

val DAYS = listOf("DOM", "LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB")
val MONTHS = listOf("ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC")
fun dateOf(t: LocalDateTime) = "${DAYS[t.dayOfWeek.value % 7]} ${t.dayOfMonth} ${MONTHS[t.monthValue - 1]}"
fun hourOf(u: Hybrid, t: LocalDateTime) = if (u.is24) t.hour else (t.hour % 12).let { if (it == 0) 12 else it }

@Composable
fun fs(d: Dp, k: Float): TextUnit = with(LocalDensity.current) { (d * k).toSp() }

@Composable
fun HybridRoot(u: Hybrid) {
    MaterialTheme {
        var now by remember { mutableStateOf(LocalDateTime.now()) }
        var secF by remember { mutableFloatStateOf(0f) }
        val smoothLive = u.smooth && u.view == H.FACE && !u.ambient
        // Hora: cada segundo; con segundero suave, cuadro a cuadro mientras se ve la esfera
        LaunchedEffect(u.ambient, u.ambientTick, smoothLive) {
            now = LocalDateTime.now()
            while (!u.ambient) {
                if (smoothLive) {
                    withFrameMillis { }
                    val ms = System.currentTimeMillis()
                    val t = LocalDateTime.now()
                    if (t.second != now.second || t.minute != now.minute) now = t
                    secF = ((ms / 1000) % 60).toFloat() + (ms % 1000) / 1000f
                } else {
                    delay(1000L - System.currentTimeMillis() % 1000)
                    now = LocalDateTime.now()
                    secF = now.second.toFloat()
                }
                if (u.view !in FLOW && u.view != H.FLASH && !u.booting && SystemClock.uptimeMillis() - u.lastTouch > u.timeout * 1000L) u.home()
            }
        }
        LaunchedEffect(u.view, u.ambient) { u.onHealth() }
        BackHandler(enabled = u.view != H.FACE) { if (u.view in FLOW) u.home() else u.back() }

        val focus = remember { FocusRequester() }
        LaunchedEffect(u.view, u.ambient, u.booting) { runCatching { focus.requestFocus() } }

        BoxWithConstraints(
            Modifier
                .fillMaxSize()
                .background(if (u.face == Wall.FACE && (u.view == H.FACE || u.ambient)) Color.Transparent else Color.Black)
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
                if (u.face != Wall.FACE && u.aod && !u.powerSave) {
                    if (u.aodFull) Box(Modifier.fillMaxSize()) {
                        HybridFace(u, now.withSecond(0), 0f, d, AOD_FULL)
                        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.45f)))
                    } else HybridFace(u, now, 0f, d, AOD_SIMPLE)
                }
                return@BoxWithConstraints
            }

            AnimatedContent(
                targetState = u.view,
                transitionSpec = { (fadeIn(tween(180)) + scaleIn(tween(180, easing = FastOutSlowInEasing), initialScale = 0.95f)) togetherWith fadeOut(tween(80)) },
                label = "vista",
            ) { v ->
                Box(Modifier.fillMaxSize().then(gesturesFor(u, v))) {
                    when (v) {
                        H.FACE -> HybridFace(u, now, secF, d)
                        H.DRAWER -> Drawer(u)
                        H.ALLAPPS -> AllApps(u)
                        H.QUICK -> QuickPanel(u, d)
                        H.NOTIF -> Notifications(u)
                        H.T_HEALTH -> TileHealth(u, d)
                        H.T_HEART -> TileHeart(u, d)
                        H.T_WEATHER -> TileWeather(u, d)
                        H.T_MEDIA -> TileMedia(u, d)
                        H.T_AGENDA -> TileAgenda(u, d)
                        H.T_BATTERY -> TileBattery(u, d)
                        H.SETTINGS -> SettingsMain(u)
                        H.DISPLAY -> CfgDisplay(u)
                        H.CONN -> CfgConnections(u)
                        H.SOUND -> CfgSound(u)
                        H.HEALTH -> CfgHealth(u)
                        H.BATTERY -> CfgBattery(u)
                        H.ABOUT -> CfgAbout(u)
                        H.STOPWATCH -> Stopwatch(u, d)
                        H.COMPASS -> Compass(u, d)
                        H.FLASH -> Flashlight(u, d)
                    }
                }
            }
            Toast(u, d)
            if (u.booting) Boot(u)
        }
    }
}

/** Gestos: en la esfera arriba → apps, abajo → panel, a los lados → notificaciones / mosaicos; mantener → cambiar esfera */
private fun gesturesFor(u: Hybrid, v: H): Modifier {
    val drag = Modifier.pointerInput(v) {
        var dx = 0f
        var dy = 0f
        detectDragGestures(
            onDragStart = { dx = 0f; dy = 0f },
            onDragEnd = {
                val horizontal = abs(dx) > abs(dy)
                val far = if (horizontal) abs(dx) > size.width * 0.18f else abs(dy) > size.height * 0.18f
                if (far) when {
                    v in FLOW && horizontal -> u.flow(if (dx < 0) 1 else -1)
                    v == H.FACE && dy < 0 -> u.navigate(H.DRAWER)
                    v == H.FACE && dy > 0 -> u.navigate(H.QUICK)
                    v == H.QUICK && horizontal -> { u.quickPage = if (dx < 0) 1 else 0; u.feedback("bezel") }
                    v == H.QUICK && dy < 0 -> u.home()
                    v !in FLOW && horizontal && dx > 0 -> u.back()
                }
            },
        ) { _, a -> dx += a.x; dy += a.y }
    }
    return if (v == H.FACE) drag.pointerInput(Unit) { detectTapGestures(onLongPress = { u.cycleFace() }) } else drag
}

@Composable
private fun Toast(u: Hybrid, d: Dp) {
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(u.toastId) {
        if (u.toast == null) return@LaunchedEffect
        shown = true
        delay(1600)
        shown = false
    }
    Box(Modifier.fillMaxSize().padding(top = d * 0.08f), contentAlignment = Alignment.TopCenter) {
        AnimatedVisibility(
            visible = shown,
            enter = fadeIn(tween(200)) + slideInVertically(tween(200)) { -it },
            exit = fadeOut(tween(200)) + slideOutVertically(tween(200)) { -it },
        ) {
            Text(
                u.toast ?: "", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Medium, maxLines = 1,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(Card2.copy(alpha = 0.96f)).border(1.dp, Z700, RoundedCornerShape(50))
                    .padding(horizontal = 12.dp, vertical = 5.dp),
            )
        }
    }
}

@Composable
private fun Boot(u: Hybrid) {
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        progress.animateTo(1f, tween(1000))
        delay(300)
        u.refresh()
        u.booting = false
        u.home()
        u.toast("Pulso Hybrid listo")
    }
    Box(Modifier.fillMaxSize().background(Color.Black).clickable(enabled = false) {}, contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text("PULSO", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold, letterSpacing = 4.sp)
            Text("Hybrid", color = Blue400, fontSize = 11.sp, fontWeight = FontWeight.Medium)
            Spacer(Modifier.height(12.dp))
            Box(Modifier.width(90.dp).height(4.dp).clip(RoundedCornerShape(50)).background(Z800)) {
                Box(Modifier.fillMaxWidth(progress.value).height(4.dp).background(Accent))
            }
        }
    }
}

// ===================== Piezas de los menús =====================

@Composable
fun Screen(u: Hybrid, title: String, action: (@Composable () -> Unit)? = null, content: ScalingLazyListScope.() -> Unit) {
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
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(28.dp).clip(CircleShape).background(Card1).clickable { u.back() }, contentAlignment = Alignment.Center) {
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, null, tint = Color.White, modifier = Modifier.size(18.dp))
                }
                Spacer(Modifier.width(8.dp))
                Text(title, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (action != null) { Spacer(Modifier.width(8.dp)); action() }
            }
        }
        content()
    }
}

/** Fila redonda con ícono en círculo de color */
@Composable
fun Pill(icon: ImageVector, color: Color, title: String, sub: String? = null, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(Card1).clickable(onClick = onClick).padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(32.dp).clip(CircleShape).background(color), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = Color.White, modifier = Modifier.size(17.dp))
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (sub != null) Text(sub, color = Z400, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
fun SwitchRow(title: String, sub: String?, on: Boolean, color: Color = Accent, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(Card1).clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (sub != null) Text(sub, color = Z400, fontSize = 10.sp, maxLines = 2)
        }
        Spacer(Modifier.width(6.dp))
        val x = remember { Animatable(if (on) 1f else 0f) }
        LaunchedEffect(on) { x.animateTo(if (on) 1f else 0f, tween(180)) }
        Box(Modifier.width(40.dp).height(22.dp).clip(RoundedCornerShape(50)).background(if (on) color else Z700).padding(2.dp)) {
            Box(Modifier.offset(x = 18.dp * x.value).size(18.dp).clip(CircleShape).background(Color.White))
        }
    }
}

@Composable
fun Block(content: @Composable () -> Unit) {
    Box(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Card1).padding(12.dp)) { content() }
}

@Composable
fun Stepper(label: String, value: String, fraction: Float, onMinus: () -> Unit, onPlus: () -> Unit) {
    Block {
        Column {
            Row {
                Text(label, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text(value, color = Blue400, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                RoundBtn(Icons.Filled.Remove, onMinus)
                Box(Modifier.weight(1f).padding(horizontal = 8.dp).height(6.dp).clip(RoundedCornerShape(50)).background(Z700)) {
                    Box(Modifier.fillMaxWidth(fraction.coerceIn(0f, 1f)).height(6.dp).clip(RoundedCornerShape(50)).background(Accent))
                }
                RoundBtn(Icons.Filled.Add, onPlus)
            }
        }
    }
}

@Composable
fun RoundBtn(icon: ImageVector, onClick: () -> Unit) {
    Box(Modifier.size(30.dp).clip(CircleShape).background(Card2).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = Color.White, modifier = Modifier.size(16.dp))
    }
}

@Composable
fun Segmented(title: String, options: List<Pair<String, String>>, selected: String, color: Color = Accent, onSelect: (String) -> Unit) {
    Block {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                options.forEach { (id, label) ->
                    val sel = id == selected
                    Box(
                        Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(if (sel) color else Card2).clickable { onSelect(id) }.padding(vertical = 7.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text(label, color = if (sel) Color.White else Z300, fontSize = 11.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 1) }
                }
            }
        }
    }
}

@Composable
fun WideButton(text: String, color: Color, bg: Color = Card1, onClick: () -> Unit) {
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(bg).clickable(onClick = onClick).padding(vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, color = color, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
}

@Composable
fun KeyValue(k: String, v: String, color: Color = Color.White) {
    Row {
        Text(k, color = Z400, fontSize = 12.sp, modifier = Modifier.weight(1f))
        Text(v, color = color, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}
