package cl.carlospnauto.wear

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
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
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import kotlinx.coroutines.delay
import java.time.LocalTime
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin

private val Green = Color(0xFF1DB954)
private val GreenBright = Color(0xFF1ED760)
private val Zinc400 = Color(0xFFA1A1AA)
private val Zinc500 = Color(0xFF71717A)
private val Zinc800 = Color(0xFF27272A)
private val Zinc900 = Color(0xFF18181B)

/**
 * Estilo «Moderno» de la pantalla Sonando (pantalla AMOLED negra): arriba la hora, la app y la cola;
 * al centro la carátula en un círculo con el anillo de avance (se toca o se arrastra para ir a otro
 * segundo); el título, el artista y los tiempos; aleatorio, anterior, reproducir, siguiente y repetir;
 * y abajo el volumen del teléfono.
 */
@Composable
fun ModernNowScreen(onBrowse: () -> Unit, onQueue: () -> Unit, notice: @Composable () -> Unit) {
    val ctx = LocalContext.current
    val now by PhoneLink.now.collectAsState()
    val link by PhoneLink.link.collectAsState()
    val art by PhoneLink.art.collectAsState()
    val modes by PhoneLink.modes.collectAsState()
    val vol by PhoneLink.volume.collectAsState()
    val focus = remember { FocusRequester() }
    val tick = remember { mutableLongStateOf(System.currentTimeMillis()) }
    // Mientras se arrastra el anillo: la fracción elegida (−1 = sin arrastrar)
    val scrub = remember { mutableFloatStateOf(-1f) }
    LaunchedEffect(Unit) {
        focus.requestFocus()
        PhoneLink.askModes(ctx)
        PhoneLink.cmd(ctx, "vol")
        while (true) {
            delay(500)
            tick.longValue = System.currentTimeMillis()
        }
    }
    val pos = if (now.positionMs < 0) 0L else if (now.playing) now.positionMs + (tick.longValue - now.startedAt).coerceAtLeast(0) else now.positionMs
    val real = if (now.durationMs > 0) (pos.toFloat() / now.durationMs).coerceIn(0f, 1f) else 0f
    val progress = if (scrub.floatValue >= 0f) scrub.floatValue else real
    fun mmss(ms: Long) = "%d:%02d".format(ms / 60000, (ms / 1000) % 60)

    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            // Corona o bisel: volumen del teléfono
            .onRotaryScrollEvent {
                PhoneLink.volumeStep(ctx, it.verticalScrollPixels > 0)
                true
            }
            .focusRequester(focus)
            .focusable(),
        contentAlignment = Alignment.Center,
    ) {
        val d = maxWidth
        if (link == Link.AppClosed || link == Link.NoPhone || link == Link.NoAnswer) notice()
        else Column(
            Modifier.fillMaxSize().padding(vertical = d * 0.045f),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            // ===== Arriba: hora, de qué app suena (abre el menú) y la cola =====
            Row(Modifier.width(d * 0.56f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                val clock = remember(tick.longValue / 15000) { LocalTime.now().let { "%02d:%02d".format(it.hour, it.minute) } }
                Text(clock, color = Zinc400, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                Box(
                    Modifier
                        .clip(RoundedCornerShape(50))
                        .background(Zinc900)
                        .border(1.dp, Zinc800, RoundedCornerShape(50))
                        .clickable { onBrowse() }
                        .padding(horizontal = 7.dp, vertical = 2.dp),
                ) {
                    Text(ctx.getString(R.string.app_name).uppercase(), color = GreenBright, fontSize = 9.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                }
                Box(
                    Modifier.size(24.dp).clip(CircleShape).background(Zinc900).border(1.dp, Zinc800, CircleShape).clickable { onQueue() },
                    contentAlignment = Alignment.Center,
                ) { Icon(painterResource(R.drawable.ic_queue), contentDescription = "Cola", modifier = Modifier.size(13.dp), tint = Color.White) }
            }

            // ===== Carátula con el anillo de avance =====
            val ring = d * 0.40f
            Box(Modifier.size(ring), contentAlignment = Alignment.Center) {
                val cover = ring * 0.77f
                Box(
                    Modifier
                        .size(cover)
                        .clip(CircleShape)
                        .border(1.dp, Color.White.copy(alpha = 0.15f), CircleShape)
                        .background(Brush.linearGradient(listOf(Color(0xFF059669), Color(0xFF115E59), Color(0xFF09090B)))),
                    contentAlignment = Alignment.Center,
                ) {
                    val a = art
                    if (a != null) Image(a, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                    else Icon(painterResource(R.drawable.ic_music), contentDescription = null, modifier = Modifier.size(cover * 0.3f), tint = Color.White)
                }
                // Anillo: se toca o se arrastra para ir a otro segundo
                Canvas(
                    Modifier
                        .size(ring)
                        .pointerInput(now.durationMs) {
                            fun frac(o: Offset): Float {
                                val dx = o.x - size.width / 2f
                                val dy = o.y - size.height / 2f
                                var th = atan2(dy, dx) + (PI / 2).toFloat()
                                if (th < 0) th += (2 * PI).toFloat()
                                return (th / (2 * PI).toFloat()).coerceIn(0f, 1f)
                            }
                            detectTapGestures { o ->
                                if (now.durationMs > 0) PhoneLink.seek(ctx, (frac(o) * now.durationMs).toLong())
                            }
                        }
                        .pointerInput(now.durationMs) {
                            fun frac(o: Offset): Float {
                                val dx = o.x - size.width / 2f
                                val dy = o.y - size.height / 2f
                                var th = atan2(dy, dx) + (PI / 2).toFloat()
                                if (th < 0) th += (2 * PI).toFloat()
                                return (th / (2 * PI).toFloat()).coerceIn(0f, 1f)
                            }
                            detectDragGestures(
                                onDragStart = { o -> scrub.floatValue = frac(o) },
                                onDragEnd = {
                                    if (now.durationMs > 0 && scrub.floatValue >= 0f) PhoneLink.seek(ctx, (scrub.floatValue * now.durationMs).toLong())
                                    scrub.floatValue = -1f
                                },
                                onDragCancel = { scrub.floatValue = -1f },
                            ) { change, _ -> scrub.floatValue = frac(change.position) }
                        },
                ) {
                    val w = size.minDimension * 0.045f
                    val rad = size.minDimension / 2f - w * 1.6f
                    val topLeft = Offset(center.x - rad, center.y - rad)
                    val arcSize = Size(rad * 2, rad * 2)
                    drawArc(Color.White.copy(alpha = 0.12f), 0f, 360f, false, topLeft, arcSize, style = Stroke(w))
                    if (progress > 0f) drawArc(GreenBright, -90f, 360f * progress, false, topLeft, arcSize, style = Stroke(w, cap = StrokeCap.Round))
                    // Botoncito blanco que marca dónde va
                    val ang = progress * 2 * PI.toFloat() - PI.toFloat() / 2
                    val p = Offset(center.x + rad * cos(ang), center.y + rad * sin(ang))
                    drawCircle(Green, w * 1.25f, p)
                    drawCircle(Color.White, w * 0.9f, p)
                }
            }

            // ===== Canción, artista y tiempos =====
            Column(Modifier.width(d * 0.66f), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    now.title.ifBlank { if (link == Link.Searching) "Conectando…" else "Nada sonando" },
                    color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center,
                )
                if (now.artist.isNotBlank()) Text(now.artist, color = Zinc400, fontSize = 10.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(mmss(if (scrub.floatValue >= 0f) (scrub.floatValue * now.durationMs).toLong() else pos), color = Zinc400, fontSize = 9.sp)
                    Text(if (now.playing) "SONANDO" else "EN PAUSA", color = GreenBright, fontSize = 9.sp, fontWeight = FontWeight.SemiBold)
                    Text(if (now.durationMs > 0) mmss(now.durationMs) else "--:--", color = Zinc400, fontSize = 9.sp)
                }
            }

            // ===== Aleatorio, anterior, reproducir, siguiente y repetir =====
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Toggle(R.drawable.ic_shuffle, "Aleatorio", modes.shuffle) { PhoneLink.toggleShuffle(ctx) }
                Round(R.drawable.ic_prev, "Anterior", 30.dp) { PhoneLink.cmd(ctx, "prev") }
                Box(
                    Modifier.size(40.dp).clip(CircleShape).background(Green).clickable {
                        PhoneLink.optimistic { it.copy(playing = !it.playing, positionMs = pos, startedAt = System.currentTimeMillis()) }
                        PhoneLink.cmd(ctx, if (now.playing) "pause" else "play")
                    },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        painterResource(if (now.playing) R.drawable.ic_pause else R.drawable.ic_play),
                        contentDescription = if (now.playing) "Pausar" else "Reproducir", modifier = Modifier.size(20.dp), tint = Color.Black,
                    )
                }
                Round(R.drawable.ic_next, "Siguiente", 30.dp) { PhoneLink.cmd(ctx, "next") }
                Box {
                    Toggle(R.drawable.ic_repeat, "Repetir", modes.repeat != "off") { PhoneLink.cycleRepeat(ctx) }
                    if (modes.repeat == "one") Text("1", color = GreenBright, fontSize = 8.sp, fontWeight = FontWeight.ExtraBold, modifier = Modifier.align(Alignment.TopEnd))
                }
            }

            // ===== Volumen del teléfono (se toca la barra o se gira la corona) =====
            val (v, max) = vol ?: (0 to 0)
            Row(Modifier.width(d * 0.46f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Icon(painterResource(R.drawable.ic_volume), contentDescription = "Volumen", modifier = Modifier.size(12.dp), tint = Zinc400)
                Box(
                    Modifier
                        .weight(1f)
                        .height(14.dp)
                        .pointerInput(max) {
                            detectTapGestures { o -> if (max > 0) PhoneLink.volumeSet(ctx, ((o.x / size.width) * max + 0.5f).toInt()) }
                        },
                    contentAlignment = Alignment.CenterStart,
                ) {
                    Box(Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(50)).background(Zinc800))
                    if (max > 0) Box(Modifier.fillMaxWidth(v.toFloat() / max).height(4.dp).clip(RoundedCornerShape(50)).background(GreenBright))
                }
                Text(if (max > 0) "${v * 100 / max}%" else "…", color = Zinc400, fontSize = 9.sp, fontWeight = FontWeight.SemiBold)
            }
            Spacer(Modifier.height(0.dp))
        }
    }
}

@Composable
private fun Round(icon: Int, label: String, size: Dp, onClick: () -> Unit) {
    Box(
        Modifier.size(size).clip(CircleShape).background(Zinc900).border(1.dp, Zinc800, CircleShape).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(painterResource(icon), contentDescription = label, modifier = Modifier.size(size * 0.5f), tint = Color.White) }
}

/** Botón chico que se ve verde cuando está activo (aleatorio, repetir) */
@Composable
private fun Toggle(icon: Int, label: String, on: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.size(26.dp).clip(CircleShape).background(if (on) Color(0x261DB954) else Color.Transparent).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(painterResource(icon), contentDescription = label, modifier = Modifier.size(14.dp), tint = if (on) GreenBright else Zinc400) }
}
