package cl.carlospnauto.sistema

import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.Remove
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import kotlinx.coroutines.launch
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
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
import java.time.LocalDateTime

// ===== Colores (zinc + acentos) =====
val Z100 = Color(0xFFF4F4F5)
val Z200 = Color(0xFFE4E4E7)
val Z300 = Color(0xFFD4D4D8)
val Z400 = Color(0xFFA1A1AA)
val Z500 = Color(0xFF71717A)
val Z600 = Color(0xFF52525B)
val Z700 = Color(0xFF3F3F46)
val Z800 = Color(0xFF27272A)
val Z900 = Color(0xFF18181B)
val Z950 = Color(0xFF09090B)
val Blue = Color(0xFF3B82F6)
val Blue400 = Color(0xFF60A5FA)
val Blue600 = Color(0xFF2563EB)
val Emerald = Color(0xFF10B981)
val Emerald400 = Color(0xFF34D399)
val Emerald600 = Color(0xFF059669)
val Amber = Color(0xFFF59E0B)
val Amber400 = Color(0xFFFBBF24)
val Amber600 = Color(0xFFD97706)
val Rose = Color(0xFFF43F5E)
val Rose400 = Color(0xFFFB7185)
val Rose600 = Color(0xFFE11D48)
val Purple = Color(0xFFA855F7)
val Purple400 = Color(0xFFC084FC)
val Purple600 = Color(0xFF9333EA)
val Indigo400 = Color(0xFF818CF8)
val Pink400 = Color(0xFFF472B6)
val Sky = Color(0xFF0EA5E9)

val DAYS = listOf("DOM", "LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB")
val MONTHS = listOf("ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC")

fun dayOf(t: LocalDateTime) = DAYS[t.dayOfWeek.value % 7]
fun dateOf(t: LocalDateTime) = "${dayOf(t)} ${t.dayOfMonth} ${MONTHS[t.monthValue - 1]}"

/** Tamaño de letra proporcional a la pantalla (igual en relojes chicos y grandes) */
@Composable
fun fs(d: Dp, k: Float): TextUnit = with(LocalDensity.current) { (d * k).toSp() }

/** Brillo del acento: azul, o verde con ahorro de energía */
val Os.accent get() = if (powerSave) Emerald400 else Blue400
val Os.accentBg get() = if (powerSave) Emerald else Blue

@Composable
fun OsRoot(os: Os) {
    MaterialTheme {
        // Hora: cada segundo con la pantalla activa; cada minuto en bajo consumo
        var now by remember { mutableStateOf(LocalDateTime.now()) }
        LaunchedEffect(os.ambient, os.ambientTick) {
            now = LocalDateTime.now()
            while (!os.ambient) {
                delay(1000L - System.currentTimeMillis() % 1000)
                now = LocalDateTime.now()
                // Sin tocar: vuelve a la esfera (como al suspenderse la pantalla)
                if (os.view != V.FACE && !os.booting && SystemClock.uptimeMillis() - os.lastTouch > os.timeout * 1000L) os.view = V.FACE
            }
        }
        BackHandler(enabled = os.view != V.FACE || os.preview) {
            if (os.preview) os.preview = false else os.back()
        }

        // La rueda o el bisel llega siempre a la pantalla de inicio (y de ahí a la lista abierta)
        val focus = remember { FocusRequester() }
        LaunchedEffect(os.view, os.ambient, os.preview, os.booting) { runCatching { focus.requestFocus() } }
        BoxWithConstraints(
            Modifier
                .fillMaxSize()
                // Con «Esfera del reloj» la esfera instalada se ve detrás (transparente)
                .background(if (os.face == Wall.FACE && (os.view == V.FACE || os.ambient)) Color.Transparent else Color.Black)
                .onRotaryScrollEvent { os.rotate(it.verticalScrollPixels); true }
                .focusRequester(focus)
                .focusable()
                .pointerInput(Unit) {
                    awaitPointerEventScope {
                        while (true) {
                            awaitPointerEvent(PointerEventPass.Initial)
                            os.lastTouch = SystemClock.uptimeMillis()
                        }
                    }
                },
        ) {
            val d = maxWidth
            if (os.ambient) {
                Aod(os, now, d, preview = false)
                return@BoxWithConstraints
            }

            AnimatedContent(
                targetState = os.view,
                transitionSpec = {
                    (fadeIn(tween(220)) + scaleIn(tween(220, easing = FastOutSlowInEasing), initialScale = 0.95f)) togetherWith fadeOut(tween(90))
                },
                label = "vista",
            ) { v ->
                val gestures = if (v == V.FACE) {
                    // En la esfera: deslizar hacia abajo abre el centro de control; hacia arriba, las apps
                    Modifier.pointerInput(Unit) {
                        var dy = 0f
                        detectVerticalDragGestures(
                            onDragStart = { dy = 0f },
                            onDragEnd = {
                                if (dy > size.height * 0.18f) os.navigate(V.QUICK)
                                else if (dy < -size.height * 0.18f) os.navigate(V.MENU)
                            },
                        ) { _, amount -> dy += amount }
                    }.pointerInput("lados") {
                        // A la derecha: notificaciones
                        var dx = 0f
                        detectHorizontalDragGestures(
                            onDragStart = { dx = 0f },
                            onDragEnd = { if (dx > size.width * 0.2f) os.navigate(V.NOTIF) },
                        ) { _, amount -> dx += amount }
                    }
                } else {
                    // En las demás: deslizar a la derecha vuelve atrás
                    Modifier.pointerInput(v) {
                        var dx = 0f
                        detectHorizontalDragGestures(
                            onDragStart = { dx = 0f },
                            onDragEnd = { if (dx > size.width * 0.22f) os.back() },
                        ) { _, amount -> dx += amount }
                    }
                }
                Box(Modifier.fillMaxSize().then(gestures)) {
                    when (v) {
                        V.FACE -> WatchFace(os, now, d)
                        V.MENU -> MainMenu(os, now)
                        V.QUICK -> QuickSettings(os, now)
                        V.NOTIF -> NotifScreen(os, now)
                        V.SETTINGS -> SettingsMain(os, now)
                        V.DISPLAY -> SettingsDisplay(os, now)
                        V.CONN -> SettingsConnectivity(os, now)
                        V.SOUND -> SettingsSound(os, now)
                        V.FACES -> SettingsFaces(os, now)
                        V.HEALTH -> SettingsHealth(os, now)
                        V.BATTERY -> SettingsBattery(os, now)
                        V.SYSTEM -> SettingsSystem(os, now)
                        V.HEART -> HeartApp(os, now, d)
                        V.ACTIVITY -> ActivityApp(os, now)
                        V.APPS -> AllApps(os, now)
                    }
                }
            }

            ToastPill(os, d)
            if (os.preview) Aod(os, now, d, preview = true)
            if (os.booting) Boot(os)
        }
    }
}

// ===== Aviso dentro de la pantalla =====
@Composable
private fun ToastPill(os: Os, d: Dp) {
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(os.toastId) {
        if (os.toast == null) return@LaunchedEffect
        shown = true
        delay(1800)
        shown = false
    }
    Box(Modifier.fillMaxSize().padding(top = d * 0.06f), contentAlignment = Alignment.TopCenter) {
        AnimatedVisibility(
            visible = shown,
            enter = fadeIn(tween(200)) + slideInVertically(tween(200)) { -it },
            exit = fadeOut(tween(200)) + slideOutVertically(tween(200)) { -it },
        ) {
            val t = os.toast
            Row(
                Modifier
                    .clip(RoundedCornerShape(50))
                    .background(Z800.copy(alpha = 0.96f))
                    .border(1.dp, Z700, RoundedCornerShape(50))
                    .padding(horizontal = 10.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(6.dp).clip(CircleShape).background(t?.second ?: Blue400))
                Spacer(Modifier.width(6.dp))
                Text(t?.first ?: "", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Medium, maxLines = 1)
            }
        }
    }
}

// ===== Pantalla siempre activa (o la prueba desde Pantalla y brillo) =====
@Composable
fun Aod(os: Os, now: LocalDateTime, d: Dp, preview: Boolean) {
    // Esfera instalada: su propio bajo consumo se ve detrás
    if (os.face == Wall.FACE && !preview) { Box(Modifier.fillMaxSize()); return }
    val pulse = rememberInfiniteTransition(label = "aod")
    val a by pulse.animateFloat(0.3f, 1f, infiniteRepeatable(tween(1000), RepeatMode.Reverse), label = "toca")
    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .then(if (preview) Modifier.clickable { os.preview = false; os.feedback() } else Modifier),
        contentAlignment = Alignment.Center,
    ) {
        // Cada esfera tiene su propia pantalla de bajo consumo (la analógica sigue analógica, sin segundero)
        if (os.aod && !os.powerSave) {
            if (os.aodFull) {
                // Esfera completa, atenuada y con los segundos en 00
                Box(Modifier.fillMaxSize()) {
                    WatchFace(os, now.withSecond(0), d, aod = AOD_FULL)
                    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.45f)))
                }
            } else WatchFace(os, now.withSecond(0), d, aod = AOD_SIMPLE)
        }
        if (preview) {
            Text(
                "Toca para activar", color = Z600, fontSize = 10.sp,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = d * 0.1f).alpha(a),
            )
        }
    }
}

/** Hora en 12 o 24 h según el reloj */
fun hour(os: Os, t: LocalDateTime): Int = if (os.is24) t.hour else (t.hour % 12).let { if (it == 0) 12 else it }

// ===== Reinicio (logo y barra) =====
@Composable
private fun Boot(os: Os) {
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        progress.animateTo(1f, tween(1100))
        delay(400)
        os.view = V.FACE
        os.refresh()
        os.booting = false
        os.toast("Sistema reiniciado")
    }
    val pulse = rememberInfiniteTransition(label = "boot")
    val a by pulse.animateFloat(0.6f, 1f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "logo")
    Box(Modifier.fillMaxSize().background(Color.Black).clickable(enabled = false) {}, contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier
                    .size(46.dp)
                    .alpha(a)
                    .clip(RoundedCornerShape(14.dp))
                    .background(Brush.linearGradient(listOf(Blue600, Color(0xFF22D3EE)))),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.Filled.Memory, null, tint = Color.White, modifier = Modifier.size(26.dp)) }
            Spacer(Modifier.height(12.dp))
            Text("PULSO OS", color = Z300, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 3.sp)
            Spacer(Modifier.height(10.dp))
            Box(Modifier.width(100.dp).height(4.dp).clip(RoundedCornerShape(50)).background(Z800)) {
                Box(Modifier.fillMaxWidth(progress.value).height(4.dp).background(Blue))
            }
        }
    }
}

// ===================== Piezas de las pantallas =====================

/** Lista con corona: cabecera con «‹ título» y la hora, y debajo el contenido */
@Composable
fun Screen(os: Os, now: LocalDateTime, title: String, back: V, content: ScalingLazyListScope.() -> Unit) {
    val state = rememberScalingLazyListState()
    val scope = rememberCoroutineScope()
    DisposableEffect(state) {
        os.rotary = { px -> scope.launch { state.scrollBy(px) } }
        onDispose { os.rotary = null }
    }
    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize().background(Color.Black),
        state = state,
        verticalArrangement = Arrangement.spacedBy(6.dp),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 10.dp, vertical = 24.dp),
    ) {
        item { Header(os, now, title, back) }
        content()
    }
}

@Composable
fun Header(os: Os, now: LocalDateTime, title: String, back: V) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("%02d:%02d".format(hour(os, now), now.minute), color = Z400, fontSize = 11.sp, fontFamily = FontFamily.Monospace)
        Row(
            Modifier.clip(RoundedCornerShape(50)).clickable { os.navigate(back) }.padding(horizontal = 8.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, null, tint = Blue400, modifier = Modifier.size(16.dp))
            Text(title, color = Blue400, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Tarjeta base (gris con borde) */
@Composable
fun CardBox(modifier: Modifier = Modifier, border: Color = Z800, bg: Brush = Brush.linearGradient(listOf(Z900, Z900)), onClick: (() -> Unit)? = null, content: @Composable () -> Unit) {
    Box(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(bg)
            .border(1.dp, border, RoundedCornerShape(18.dp))
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(10.dp),
    ) { content() }
}

/** Fila de menú: ícono en círculo o cuadrado de color, título, detalle y flecha */
@Composable
fun MenuRow(icon: ImageVector, iconBg: Brush, iconTint: Color, title: String, sub: String, round: Boolean = true, chevron: Boolean = false, onClick: () -> Unit) {
    CardBox(onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(32.dp).clip(if (round) CircleShape else RoundedCornerShape(10.dp)).background(iconBg),
                contentAlignment = Alignment.Center,
            ) { Icon(icon, null, tint = iconTint, modifier = Modifier.size(17.dp)) }
            Spacer(Modifier.width(9.dp))
            Column(Modifier.weight(1f)) {
                Text(title, color = Z100, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(sub, color = Z400, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (chevron) Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = Z500, modifier = Modifier.size(16.dp))
        }
    }
}

fun solid(c: Color) = Brush.linearGradient(listOf(c, c))
fun grad(a: Color, b: Color) = Brush.linearGradient(listOf(a, b))

/** Interruptor con ícono, texto y detalle */
@Composable
fun ToggleRow(label: String, sub: String?, checked: Boolean, icon: ImageVector?, accent: Color = Blue, onClick: () -> Unit) {
    CardBox(onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (icon != null) {
                Box(Modifier.size(28.dp).clip(CircleShape).background(Z800), contentAlignment = Alignment.Center) {
                    Icon(icon, null, tint = Z300, modifier = Modifier.size(15.dp))
                }
                Spacer(Modifier.width(8.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(label, color = Z100, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (sub != null) Text(sub, color = Z400, fontSize = 10.sp, maxLines = 2, lineHeight = 12.sp)
            }
            Spacer(Modifier.width(6.dp))
            Switch(checked, accent)
        }
    }
}

@Composable
fun Switch(on: Boolean, accent: Color) {
    val x = remember { Animatable(if (on) 1f else 0f) }
    LaunchedEffect(on) { x.animateTo(if (on) 1f else 0f, tween(200)) }
    Box(
        Modifier.width(38.dp).height(22.dp).clip(RoundedCornerShape(50)).background(if (on) accent else Z700).padding(2.dp),
    ) {
        Box(Modifier.offset(x = 16.dp * x.value).size(18.dp).clip(CircleShape).background(Color.White))
    }
}

/** Valor con − y + y su barra (brillo, volumen, meta) */
@Composable
fun Stepper(icon: ImageVector, iconColor: Color, label: String, value: String, fraction: Float, bar: Color, note: String? = null, onMinus: () -> Unit, onPlus: () -> Unit) {
    CardBox {
        Column {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(icon, null, tint = iconColor, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(6.dp))
                Text(label, color = Z200, fontSize = 13.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                Text(value, color = iconColor, fontSize = 13.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                RoundButton(Icons.Filled.Remove, onMinus)
                Box(Modifier.weight(1f).padding(horizontal = 8.dp).height(6.dp).clip(RoundedCornerShape(50)).background(Z700)) {
                    Box(Modifier.fillMaxWidth(fraction.coerceIn(0f, 1f)).height(6.dp).clip(RoundedCornerShape(50)).background(bar))
                }
                RoundButton(Icons.Filled.Add, onPlus)
            }
            if (note != null) {
                Spacer(Modifier.height(5.dp))
                Text(note, color = Emerald400, fontSize = 10.sp)
            }
        }
    }
}

@Composable
fun RoundButton(icon: ImageVector, onClick: () -> Unit) {
    Box(Modifier.size(30.dp).clip(CircleShape).background(Z800).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = Z200, modifier = Modifier.size(16.dp))
    }
}

/** Opciones en grilla (suspensión, vibración) */
@Composable
fun Chips(options: List<Pair<String, String>>, selected: String, color: Color, columns: Int, onSelect: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        options.chunked(columns).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                row.forEach { (id, label) ->
                    val on = id == selected
                    Box(
                        Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(if (on) color else Z800)
                            .clickable { onSelect(id) }.padding(vertical = 7.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text(label, color = if (on) Color.White else Z400, fontSize = 12.sp, fontWeight = FontWeight.SemiBold) }
                }
                repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
    }
}

/** Título chico de una tarjeta */
@Composable
fun CardTitle(icon: ImageVector, color: Color, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = color, modifier = Modifier.size(15.dp))
        Spacer(Modifier.width(6.dp))
        Text(text, color = Z200, fontSize = 13.sp, fontWeight = FontWeight.Medium)
    }
}

/** Corazón que late */
@Composable
fun beat(): Float {
    val t = rememberInfiniteTransition(label = "latido")
    val s by t.animateFloat(
        1f, 1f,
        infiniteRepeatable(
            keyframes {
                durationMillis = 1200
                1f at 0
                1.25f at 180
                1f at 360
                1.15f at 540
                1f at 800
            },
        ),
        label = "s",
    )
    return s
}

@Composable
fun Modifier.beating(): Modifier = this.scale(beat())

@Composable
fun Label(text: String, color: Color, size: TextUnit, weight: FontWeight = FontWeight.Normal, mono: Boolean = false, align: TextAlign? = null, modifier: Modifier = Modifier) {
    Text(
        text, modifier = modifier, color = color, fontSize = size, fontWeight = weight,
        fontFamily = if (mono) FontFamily.Monospace else null, textAlign = align, maxLines = 1,
    )
}
