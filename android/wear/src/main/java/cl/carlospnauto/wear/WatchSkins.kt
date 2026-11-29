package cl.carlospnauto.wear

import android.os.BatteryManager
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.ScalingLazyColumnDefaults
import androidx.wear.compose.foundation.lazy.ScalingLazyListScope
import androidx.wear.compose.foundation.lazy.ScalingLazyListState
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.PositionIndicator
import androidx.wear.compose.material.Text
import kotlinx.coroutines.delay
import java.time.LocalTime
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

// ===== Estilos de las pantallas: 0 Clásica, 1 Retro LCD, 2 Moderna, 3 Espectro =====

/** Estilo elegido (los menús y listas se ven igual que el reproductor) */
@Composable
fun skin(): Int = AppStyle.style.collectAsState().value

/** Colores del estilo Espectro: cambian con cada canción (como una carátula) */
data class SpectrumPalette(val primary: Color, val secondary: Color, val deep: Color)

val SPECTRUM = listOf(
    SpectrumPalette(Color(0xFF38BDF8), Color(0xFF818CF8), Color(0xFF090D24)),
    SpectrumPalette(Color(0xFFFB7185), Color(0xFFF59E0B), Color(0xFF230912)),
    SpectrumPalette(Color(0xFF34D399), Color(0xFF2DD4BF), Color(0xFF041C18)),
    SpectrumPalette(Color(0xFFC084FC), Color(0xFFF472B6), Color(0xFF170926)),
)

/** Paleta de la canción que suena (la misma canción, los mismos colores) */
@Composable
fun spectrumPalette(): SpectrumPalette {
    val now by PhoneLink.now.collectAsState()
    return SPECTRUM[abs((now.title + now.artist).hashCode()) % SPECTRUM.size]
}

private val ModernGreen = Color(0xFF1ED760)
/** Acento del estilo Dual (pantalla OLED) */
val DualAccent = Color(0xFF00F5A0)
private val Zinc400 = Color(0xFFA1A1AA)
private val Zinc800 = Color(0xFF27272A)
private val Zinc900 = Color(0xFF18181B)

/** Color de acento del estilo (verde en Moderna, el de la canción en Espectro) */
@Composable
fun skinAccent(): Color = when (skin()) {
    2 -> ModernGreen
    3 -> spectrumPalette().primary
    4 -> DualAccent
    else -> Color(0xFF8B5CF6)
}

/** Fondo de Espectro: color profundo con dos luces que se mueven despacio */
@Composable
fun SpectrumBackground(playing: Boolean, modifier: Modifier = Modifier) {
    val p = spectrumPalette()
    val c1 by animateColorAsState(p.primary, label = "c1")
    val c2 by animateColorAsState(p.secondary, label = "c2")
    val deep by animateColorAsState(p.deep, label = "deep")
    val anim = rememberInfiniteTransition(label = "orbes")
    val phase by anim.animateFloat(0f, (2 * Math.PI).toFloat(), infiniteRepeatable(tween(if (playing) 9000 else 30000, easing = LinearEasing), RepeatMode.Restart), label = "fase")
    Canvas(modifier.fillMaxSize()) {
        drawRect(deep)
        val s = size.minDimension
        val o1 = Offset(center.x + cos(phase) * s * 0.19f, center.y + sin(phase * 0.8f) * s * 0.19f)
        drawCircle(Brush.radialGradient(listOf(c1.copy(alpha = 0.55f), Color.Transparent), o1, s * 0.48f), s * 0.48f, o1)
        val o2 = Offset(center.x + cos(phase * 0.7f + Math.PI.toFloat()) * s * 0.22f, center.y + sin(phase * 1.1f + Math.PI.toFloat()) * s * 0.22f)
        drawCircle(Brush.radialGradient(listOf(c2.copy(alpha = 0.48f), Color.Transparent), o2, s * 0.45f), s * 0.45f, o2)
        // Viñeta para que se lea el texto
        drawCircle(Brush.radialGradient(listOf(Color(0x38060810), Color(0xB8040610)), center, s * 0.5f), s * 0.5f, center)
    }
}

/** Página de lista con el estilo elegido (Moderna: negra y verde; Espectro: fondo de color y vidrio) */
@Composable
fun SkinListPage(header: String, state: ScalingLazyListState, content: ScalingLazyListScope.() -> Unit) {
    val s = skin()
    val acc = skinAccent()
    val now by PhoneLink.now.collectAsState()
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        if (s == 3) SpectrumBackground(now.playing)
        ScalingLazyColumn(
            state = state,
            modifier = Modifier.fillMaxSize(),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 14.dp, vertical = 28.dp),
            scalingParams = ScalingLazyColumnDefaults.scalingParams(edgeScale = 0.9f, edgeAlpha = 0.6f),
        ) {
            item {
                Text(
                    header.uppercase(), color = if (s == 3) Color.White else acc, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold,
                    maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(bottom = 2.dp),
                )
            }
            content()
        }
        PositionIndicator(state)
    }
}

/** Título de sección dentro de una lista */
@Composable
fun SkinSection(text: String) {
    Text(text.uppercase(), color = if (skin() == 3) Color.White.copy(alpha = 0.75f) else skinAccent(), fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.fillMaxWidth().padding(top = 6.dp), textAlign = TextAlign.Center)
}

/** Fila de lista con el estilo elegido */
@Composable
fun SkinRow(title: String, sub: String?, accent: Boolean, leading: (@Composable () -> Unit)?, onClick: () -> Unit) {
    val s = skin()
    val acc = skinAccent()
    val shape = RoundedCornerShape(if (s == 3) 16.dp else 14.dp)
    val bg = if (s == 3) Color.White.copy(alpha = if (accent) 0.16f else 0.07f) else if (accent) acc.copy(alpha = 0.18f) else Zinc900
    val line = if (s == 3) Color.White.copy(alpha = if (accent) 0.32f else 0.13f) else if (accent) acc.copy(alpha = 0.6f) else Zinc800
    Row(
        Modifier.fillMaxWidth().clip(shape).background(bg).border(1.dp, line, shape).clickable(onClick = onClick).padding(horizontal = 10.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (leading != null) {
            leading()
            Spacer(Modifier.width(8.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, color = if (accent && s == 2) acc else Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, lineHeight = 15.sp)
            if (!sub.isNullOrBlank()) Text(sub, color = Zinc400, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Botón redondo de arriba de las listas (reproducir, aleatorio…) con el estilo elegido */
@Composable
fun SkinPill(icon: Int, label: String, main: Boolean, onClick: () -> Unit) {
    val s = skin()
    val acc = skinAccent()
    val bg = when {
        main -> acc
        s == 3 -> Color.White.copy(alpha = 0.10f)
        else -> Zinc900
    }
    Box(
        Modifier.size(width = 60.dp, height = 40.dp).clip(RoundedCornerShape(50)).background(bg)
            .border(1.dp, if (main) Color.Transparent else if (s == 3) Color.White.copy(alpha = 0.16f) else Zinc800, RoundedCornerShape(50))
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(painterResource(icon), contentDescription = label, modifier = Modifier.size(20.dp), tint = if (main) Color.Black else Color.White) }
}

/** Ícono a la izquierda de una fila (en su círculo, con el color del estilo) */
@Composable
fun SkinIcon(icon: Int, accent: Boolean) {
    val acc = skinAccent()
    Box(Modifier.size(30.dp).clip(CircleShape).background(if (skin() == 3) Color.White.copy(alpha = 0.10f) else Zinc800), contentAlignment = Alignment.Center) {
        Icon(painterResource(icon), contentDescription = null, modifier = Modifier.size(16.dp), tint = if (accent) acc else Color.White)
    }
}

// ===== Estilo Espectro: la pantalla Sonando =====

/**
 * Espectro: fondo de color que cambia con cada canción, un espectro de 48 barras alrededor del borde
 * (se mueve mientras suena), arriba el teléfono, la hora y la batería; la canción con su nombre que se
 * desliza si es largo; anterior, reproducir y siguiente grandes; me gusta, video, volumen y la cola;
 * y abajo la barra curva de avance (se toca o se arrastra). La corona muestra el volumen en un arco.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun SpectrumNowScreen(onBrowse: () -> Unit, onVolume: () -> Unit, onQueue: () -> Unit, onVideo: () -> Unit, notice: @Composable () -> Unit) {
    val ctx = LocalContext.current
    val now by PhoneLink.now.collectAsState()
    val link by PhoneLink.link.collectAsState()
    val vol by PhoneLink.volume.collectAsState()
    val p = spectrumPalette()
    val acc by animateColorAsState(p.primary, label = "acento")
    val focus = remember { FocusRequester() }
    val tick = remember { mutableLongStateOf(System.currentTimeMillis()) }
    val scrub = remember { mutableFloatStateOf(-1f) }
    // Arco de volumen a la derecha: se ve un rato al girar la corona
    val volShownAt = remember { mutableLongStateOf(0L) }
    LaunchedEffect(Unit) {
        focus.requestFocus()
        PhoneLink.cmd(ctx, "vol")
        while (true) {
            delay(250)
            tick.longValue = System.currentTimeMillis()
        }
    }
    val pos = if (now.positionMs < 0) 0L else if (now.playing) now.positionMs + (tick.longValue - now.startedAt).coerceAtLeast(0) else now.positionMs
    val real = if (now.durationMs > 0) (pos.toFloat() / now.durationMs).coerceIn(0f, 1f) else 0f
    val progress = if (scrub.floatValue >= 0f) scrub.floatValue else real
    fun mmss(ms: Long) = "%d:%02d".format(ms / 60000, (ms / 1000) % 60)
    val battery = remember(tick.longValue / 60000) { ctx.getSystemService(BatteryManager::class.java)?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1 }

    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .onRotaryScrollEvent {
                PhoneLink.volumeStep(ctx, it.verticalScrollPixels > 0)
                volShownAt.longValue = System.currentTimeMillis()
                true
            }
            .focusRequester(focus)
            .focusable(),
        contentAlignment = Alignment.Center,
    ) {
        val d = maxWidth
        SpectrumBackground(now.playing)
        // Espectro de 48 barras alrededor del borde (se mueve con la música)
        val anim = rememberInfiniteTransition(label = "espectro")
        val t by anim.animateFloat(0f, 1000f, infiniteRepeatable(tween(1_000_000, easing = LinearEasing)), label = "t")
        Canvas(Modifier.fillMaxSize()) {
            val s = size.minDimension
            val inner = s * 0.425f
            val maxLen = s * 0.058f
            for (i in 0 until 48) {
                val ang = (i / 48f) * 2 * Math.PI.toFloat() - Math.PI.toFloat() / 2
                val v = if (now.playing) {
                    val a = sin(t * 0.9f + i * 0.73f) * 0.5f + 0.5f
                    val b = sin(t * 1.7f + i * 1.31f) * 0.5f + 0.5f
                    (0.14f + 0.86f * (a * 0.6f + b * 0.4f) * (if (i % 6 < 3) 1f else 0.75f))
                } else 0.12f + 0.06f * sin(t * 0.25f + i * 0.4f)
                val len = v * maxLen
                drawLine(
                    if (i % 2 == 0) p.primary else p.secondary,
                    Offset(center.x + cos(ang) * inner, center.y + sin(ang) * inner),
                    Offset(center.x + cos(ang) * (inner + len), center.y + sin(ang) * (inner + len)),
                    strokeWidth = s * 0.0075f, cap = StrokeCap.Round,
                )
            }
        }
        if (link == Link.AppClosed || link == Link.NoPhone || link == Link.NoAnswer) notice()
        else Column(
            Modifier.fillMaxSize().padding(vertical = d * 0.06f),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            // ===== Arriba: teléfono (abre el menú), hora y batería =====
            Row(Modifier.width(d * 0.62f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Glass(Modifier.clickable { onBrowse() }) {
                    Icon(painterResource(R.drawable.ic_phone), contentDescription = "Menú", modifier = Modifier.size(10.dp), tint = acc)
                    Spacer(Modifier.width(3.dp))
                    Text("Menú", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.SemiBold)
                }
                val clock = remember(tick.longValue / 15000) { LocalTime.now().let { "%02d:%02d".format(it.hour, it.minute) } }
                Text(clock, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Glass {
                    Text(if (battery >= 0) "$battery%" else "--", color = Color(0xFF6EE7B7), fontSize = 9.sp, fontWeight = FontWeight.SemiBold)
                }
            }

            // ===== Canción =====
            Column(Modifier.width(d * 0.66f), horizontalAlignment = Alignment.CenterHorizontally) {
                Glass {
                    Text(ctx.getString(R.string.app_name), color = Color.White.copy(alpha = 0.9f), fontSize = 9.sp, fontWeight = FontWeight.SemiBold)
                    Text("  •  ", color = Color.White.copy(alpha = 0.3f), fontSize = 9.sp)
                    Text(if (now.playing) "Sonando" else "En pausa", color = acc, fontSize = 9.sp, fontWeight = FontWeight.SemiBold)
                }
                Spacer(Modifier.height(3.dp))
                Text(
                    now.title.ifBlank { if (link == Link.Searching) "Conectando…" else "Nada sonando" },
                    color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1,
                    modifier = Modifier.basicMarquee(iterations = Int.MAX_VALUE),
                )
                if (now.artist.isNotBlank()) Text(now.artist, color = Color.White.copy(alpha = 0.85f), fontSize = 11.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }

            // ===== Anterior, reproducir y siguiente =====
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                GlassRound(R.drawable.ic_prev, "Anterior", 38.dp) { PhoneLink.cmd(ctx, "prev") }
                Box(
                    Modifier.size(50.dp).clip(CircleShape).background(acc).clickable {
                        PhoneLink.optimistic { it.copy(playing = !it.playing, positionMs = pos, startedAt = System.currentTimeMillis()) }
                        PhoneLink.cmd(ctx, if (now.playing) "pause" else "play")
                    },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(painterResource(if (now.playing) R.drawable.ic_pause else R.drawable.ic_play), contentDescription = "Reproducir o pausar", modifier = Modifier.size(24.dp), tint = Color(0xFF09090B))
                }
                GlassRound(R.drawable.ic_next, "Siguiente", 38.dp) { PhoneLink.cmd(ctx, "next") }
            }

            // ===== Me gusta, video, volumen y la cola =====
            Row(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                GlassRound(if (now.liked) R.drawable.ic_heart_filled else R.drawable.ic_heart, "Me gusta", 30.dp, tint = if (now.liked) Color(0xFFFB7185) else Color.White) {
                    PhoneLink.optimistic { it.copy(liked = !it.liked) }
                    PhoneLink.cmd(ctx, "like")
                }
                GlassRound(R.drawable.ic_video, "Ver el video", 30.dp) { onVideo() }
                GlassRound(R.drawable.ic_volume, "Volumen", 30.dp) { onVolume() }
                GlassRound(R.drawable.ic_queue, "Cola", 30.dp) { onQueue() }
            }

            // ===== Barra curva de avance (se toca o se arrastra) =====
            Box(Modifier.width(d * 0.70f).height(d * 0.13f)) {
                Canvas(
                    Modifier
                        .fillMaxSize()
                        .pointerInput(now.durationMs) {
                            fun frac(x: Float) = ((x / size.width - 0.145f) / 0.71f).coerceIn(0f, 1f)
                            detectTapGestures { o -> if (now.durationMs > 0) PhoneLink.seek(ctx, (frac(o.x) * now.durationMs).toLong()) }
                        }
                        .pointerInput(now.durationMs) {
                            fun frac(x: Float) = ((x / size.width - 0.145f) / 0.71f).coerceIn(0f, 1f)
                            detectDragGestures(
                                onDragStart = { o -> scrub.floatValue = frac(o.x) },
                                onDragEnd = {
                                    if (now.durationMs > 0 && scrub.floatValue >= 0f) PhoneLink.seek(ctx, (scrub.floatValue * now.durationMs).toLong())
                                    scrub.floatValue = -1f
                                },
                                onDragCancel = { scrub.floatValue = -1f },
                            ) { change, _ -> scrub.floatValue = frac(change.position.x) }
                        },
                ) {
                    val w = size.width
                    val h = size.height
                    val path = Path().apply {
                        moveTo(w * 0.145f, h * 0.30f)
                        quadraticBezierTo(w * 0.5f, h * 1.0f, w * 0.855f, h * 0.30f)
                    }
                    val sw = h * 0.11f
                    drawPath(path, Color.White.copy(alpha = 0.22f), style = Stroke(sw, cap = StrokeCap.Round))
                    val pm = PathMeasure().apply { setPath(path, false) }
                    val part = Path()
                    pm.getSegment(0f, pm.length * progress, part, true)
                    if (progress > 0f) drawPath(part, acc, style = Stroke(sw, cap = StrokeCap.Round))
                    val pt = pm.getPosition(pm.length * progress)
                    drawCircle(acc, sw * 1.15f, pt)
                    drawCircle(Color.White, sw * 0.8f, pt)
                }
                Text(mmss(if (scrub.floatValue >= 0f) (scrub.floatValue * now.durationMs).toLong() else pos), color = Color.White.copy(alpha = 0.85f), fontSize = 9.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.align(Alignment.TopStart))
                Text(if (now.durationMs > 0) mmss(now.durationMs) else "--:--", color = Color.White.copy(alpha = 0.75f), fontSize = 9.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.align(Alignment.TopEnd))
            }
        }

        // Arco de volumen en el borde derecho (al girar la corona)
        val showVol = tick.longValue - volShownAt.longValue < 1300
        if (showVol && vol != null) {
            val (v, max) = vol!!
            val f = if (max > 0) v.toFloat() / max else 0f
            Canvas(Modifier.fillMaxSize()) {
                val s = size.minDimension
                val r = s * 0.46f
                val box = androidx.compose.ui.geometry.Rect(center.x - r, center.y - r, center.x + r, center.y + r)
                drawArc(Color.White.copy(alpha = 0.18f), -38f, 76f, false, box.topLeft, box.size, style = Stroke(s * 0.018f, cap = StrokeCap.Round))
                drawArc(acc, 38f, -76f * f, false, box.topLeft, box.size, style = Stroke(s * 0.018f, cap = StrokeCap.Round))
            }
            Glass(Modifier.align(Alignment.CenterEnd).padding(end = d * 0.10f)) {
                Text("VOL ${if (max > 0) v * 100 / max else 0}%", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

/** Pastilla de vidrio (fondo translúcido con borde claro) */
@Composable
private fun Glass(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Row(
        modifier.clip(RoundedCornerShape(50)).background(Color(0x8F0E1016)).border(1.dp, Color.White.copy(alpha = 0.14f), RoundedCornerShape(50)).padding(horizontal = 7.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) { content() }
}

@Composable
private fun GlassRound(icon: Int, label: String, size: Dp, tint: Color = Color.White, onClick: () -> Unit) {
    Box(
        Modifier.size(size).clip(CircleShape).background(Color(0x8F0E1016)).border(1.dp, Color.White.copy(alpha = 0.14f), CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(painterResource(icon), contentDescription = label, modifier = Modifier.size(size * 0.46f), tint = tint) }
}
