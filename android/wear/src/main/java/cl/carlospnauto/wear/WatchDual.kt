package cl.carlospnauto.wear

import android.content.Context
import android.os.BatteryManager
import androidx.compose.animation.core.LinearEasing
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
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.sin

private val Oled2 = Color(0xFF1ED760)
private val OledDark = Color(0xFF059669)
private val Card = Color(0xFF12151E)
private val CardLine = Color(0x1AFFFFFF)
private val Muted = Color(0xFF71717A)
private val Soft = Color(0xFF9CA3AF)
private val FstnBg = Color(0xFF8FA394)
private val FstnLit = Color(0xFF94D8D1)
private val FstnInk = Color(0xFF16201A)
private val FstnDim = Color(0x3D16201A)

/** ¿Se ve la capa LCD de ahorro? (se recuerda) */
private fun fstnSaved(c: Context) = c.getSharedPreferences("estilo", Context.MODE_PRIVATE).getBoolean("dual_lcd", false)
private fun saveFstn(c: Context, on: Boolean) = c.getSharedPreferences("estilo", Context.MODE_PRIVATE).edit().putBoolean("dual_lcd", on).apply()

/**
 * Estilo Dual: dos pantallas en una. La capa OLED (negra, de alto contraste) con la carátula, el
 * nombre, un espectro, la barra de avance, los botones y abajo pestañas a Sonando, Menú, Volumen y la
 * Cola. La capa LCD de ahorro (gris verdosa, monocromática): hora grande, medidor de segmentos, la
 * canción, avance en bloques y botones |<<  PLAY  >>|  LUZ. Se cambia con el chip ⚡LCD / ◐OLED.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun DualNowScreen(onBrowse: () -> Unit, onVolume: () -> Unit, onQueue: () -> Unit, notice: @Composable () -> Unit) {
    val ctx = LocalContext.current
    val now by PhoneLink.now.collectAsState()
    val link by PhoneLink.link.collectAsState()
    val art by PhoneLink.art.collectAsState()
    val modes by PhoneLink.modes.collectAsState()
    val vol by PhoneLink.volume.collectAsState()
    var lcd by remember { mutableStateOf(fstnSaved(ctx)) }
    var light by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    val tick = remember { mutableLongStateOf(System.currentTimeMillis()) }
    val scrub = remember { mutableFloatStateOf(-1f) }
    val volShownAt = remember { mutableLongStateOf(0L) }
    LaunchedEffect(Unit) {
        focus.requestFocus()
        PhoneLink.askModes(ctx)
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
    fun mmss2(ms: Long) = "%02d:%02d".format(ms / 60000, (ms / 1000) % 60)
    val clock = remember(tick.longValue / 15000) { LocalTime.now().let { "%02d:%02d".format(it.hour, it.minute) } }
    val battery = remember(tick.longValue / 60000) { ctx.getSystemService(BatteryManager::class.java)?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1 }
    val (v, max) = vol ?: (0 to 0)
    val volPct = if (max > 0) v * 100 / max else 0
    val anim = rememberInfiniteTransition(label = "vu")
    val t by anim.animateFloat(0f, 1000f, infiniteRepeatable(tween(1_000_000, easing = LinearEasing)), label = "t")
    val playPause = {
        PhoneLink.optimistic { it.copy(playing = !it.playing, positionMs = pos, startedAt = System.currentTimeMillis()) }
        PhoneLink.cmd(ctx, if (now.playing) "pause" else "play")
    }
    // Nivel animado de cada barra (el reloj no recibe el audio: se mueve con el ritmo mientras suena)
    fun level(i: Int): Float = if (now.playing) {
        val a = sin(t * 4.1f + i * 0.73f) * 0.5f + 0.5f
        val b = sin(t * 7.3f + i * 1.31f) * 0.5f + 0.5f
        (0.18f + 0.82f * (a * 0.6f + b * 0.4f)).coerceIn(0f, 1f)
    } else 0.14f + 0.08f * sin(t * 0.6f + i * 0.45f)

    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .background(if (lcd) (if (light) FstnLit else FstnBg) else Color.Black)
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
        if (link == Link.AppClosed || link == Link.NoPhone || link == Link.NoAnswer) {
            notice()
        } else if (lcd) {
            // ================= Capa LCD de ahorro (monocromática) =================
            Canvas(Modifier.fillMaxSize()) {
                // Rejilla de puntitos de la pantalla
                val step = 4.dp.toPx()
                var x = 0f
                while (x < size.width) { drawLine(Color(0x0D16201A), Offset(x, 0f), Offset(x, size.height), 1f); x += step }
                var y = 0f
                while (y < size.height) { drawLine(Color(0x0D16201A), Offset(0f, y), Offset(size.width, y), 1f); y += step }
            }
            Column(
                Modifier.fillMaxSize().padding(horizontal = d * 0.13f, vertical = d * 0.09f),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                // Franja de arriba
                Row(
                    Modifier.fillMaxWidth(0.86f).clickable { lcd = false; saveFstn(ctx, false) },
                    horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("◐OLED", color = FstnInk, fontSize = 9.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, modifier = Modifier.border(1.5.dp, FstnInk).padding(horizontal = 3.dp))
                    Text("BAT ${if (battery >= 0) "$battery%" else "--"}", color = FstnInk, fontSize = 9.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                    Text(LocalDate.now().let { "%02d/%02d".format(it.dayOfMonth, it.monthValue) }, color = FstnInk, fontSize = 9.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                }
                Box(Modifier.fillMaxWidth(0.86f).height(2.dp).background(FstnInk))
                // Hora grande
                Text(clock, color = FstnInk, fontSize = 34.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, letterSpacing = (-1).sp)
                Text("VOL $volPct% • ${if (now.playing) "PLAY" else "PAUSA"}", color = FstnInk, fontSize = 9.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                // Medidor de segmentos (16 columnas × 5)
                Column(Modifier.fillMaxWidth().border(1.5.dp, FstnInk).background(Color(0x0F16201A)).padding(horizontal = 5.dp, vertical = 3.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("ESPECTRO", color = FstnInk, fontSize = 8.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                        Text("${mmss2(pos)} / ${if (now.durationMs > 0) mmss2(now.durationMs) else "--:--"}", color = FstnInk, fontSize = 8.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                    }
                    Canvas(Modifier.fillMaxWidth().height(22.dp)) {
                        val cols = 16
                        val gap = 2.dp.toPx()
                        val cw = (size.width - gap * (cols - 1)) / cols
                        val sh = (size.height - gap * 4) / 5
                        for (c in 0 until cols) {
                            val on = if (now.playing) (level(c) * 5).toInt().coerceIn(1, 5) else if (c % 4 == 0) 1 else 0
                            for (s in 0 until 5) {
                                drawRect(if (s < on) FstnInk else FstnDim, Offset(c * (cw + gap), size.height - (s + 1) * sh - s * gap), Size(cw, sh))
                            }
                        }
                    }
                }
                // Canción y avance en bloques
                Column(Modifier.fillMaxWidth()) {
                    Text(now.title.ifBlank { "SIN MÚSICA" }.uppercase(), color = FstnInk, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (now.artist.isNotBlank()) Text(now.artist.uppercase(), color = FstnInk.copy(alpha = 0.85f), fontSize = 9.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Canvas(Modifier.fillMaxWidth().height(6.dp).padding(top = 1.dp)) {
                        val n = 20
                        val gap = 2.dp.toPx()
                        val bw = (size.width - gap * (n - 1)) / n
                        val filled = (progress * n + 0.5f).toInt()
                        for (i in 0 until n) drawRect(if (i < filled) FstnInk else FstnDim, Offset(i * (bw + gap), 0f), Size(bw, size.height))
                    }
                }
                // Botones
                Row(Modifier.fillMaxWidth(0.92f), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    LcdButton("|<<", false, Modifier.weight(1f), light) { PhoneLink.cmd(ctx, "prev") }
                    LcdButton(if (now.playing) "PAUSA" else "PLAY", now.playing, Modifier.weight(1.3f), light) { playPause() }
                    LcdButton(">>|", false, Modifier.weight(1f), light) { PhoneLink.cmd(ctx, "next") }
                    LcdButton("LUZ", light, Modifier.weight(1f), light) { light = !light }
                }
            }
        } else {
            // ================= Capa OLED de alto contraste =================
            Column(
                Modifier.fillMaxSize().padding(horizontal = d * 0.10f, vertical = d * 0.075f),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                // Arriba: teléfono, hora y el chip para pasar a la pantalla de ahorro
                Row(Modifier.fillMaxWidth(0.82f), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Chip("🎧 ${ctx.getString(R.string.app_name).take(10)}") { onBrowse() }
                    Text(clock, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                    Chip("⚡LCD") { lcd = true; saveFstn(ctx, true) }
                }
                // Tarjeta: carátula, app, canción y artista
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp))
                        .background(Brush.linearGradient(listOf(Color(0xFF121620), Color(0xFF0B0D13))))
                        .border(1.dp, CardLine, RoundedCornerShape(18.dp)).padding(7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier.size(42.dp).clip(RoundedCornerShape(12.dp))
                            .background(Brush.linearGradient(listOf(OledDark, Color(0xFF064E3B))))
                            .border(1.dp, Color(0x2EFFFFFF), RoundedCornerShape(12.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        val a = art
                        if (a != null) Image(a, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                        else Icon(painterResource(R.drawable.ic_music), contentDescription = null, modifier = Modifier.size(20.dp), tint = Color.White)
                    }
                    Spacer(Modifier.width(7.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            (if (PhoneLink.now.value.title.isBlank()) "SIN MÚSICA" else if (now.playing) "SONANDO" else "EN PAUSA"),
                            color = DualAccent, fontSize = 8.sp, fontWeight = FontWeight.ExtraBold,
                            modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(DualAccent.copy(alpha = 0.12f)).padding(horizontal = 5.dp, vertical = 1.dp),
                        )
                        Text(
                            now.title.ifBlank { if (link == Link.Searching) "Conectando…" else "Nada sonando" },
                            color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1,
                            modifier = Modifier.basicMarquee(iterations = Int.MAX_VALUE),
                        )
                        if (now.artist.isNotBlank()) Text(now.artist, color = Soft, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                // Espectro
                Canvas(
                    Modifier.fillMaxWidth().height(26.dp).clip(RoundedCornerShape(10.dp)).background(Color(0xFF090B10))
                        .border(1.dp, Color(0x0FFFFFFF), RoundedCornerShape(10.dp)).padding(horizontal = 6.dp, vertical = 3.dp),
                ) {
                    val n = 24
                    val gap = 2.5.dp.toPx()
                    val bw = (size.width - gap * (n - 1)) / n
                    for (i in 0 until n) {
                        val h = level(i) * size.height
                        drawRoundRect(
                            Brush.verticalGradient(listOf(DualAccent, OledDark), startY = size.height - h, endY = size.height),
                            Offset(i * (bw + gap), size.height - h), Size(bw, h), CornerRadius(2.dp.toPx()),
                        )
                    }
                }
                // Avance (se toca o se arrastra)
                Column(Modifier.fillMaxWidth()) {
                    Canvas(
                        Modifier.fillMaxWidth().height(14.dp)
                            .pointerInput(now.durationMs) {
                                detectTapGestures { o -> if (now.durationMs > 0) PhoneLink.seek(ctx, ((o.x / size.width).coerceIn(0f, 1f) * now.durationMs).toLong()) }
                            }
                            .pointerInput(now.durationMs) {
                                detectDragGestures(
                                    onDragStart = { o -> scrub.floatValue = (o.x / size.width).coerceIn(0f, 1f) },
                                    onDragEnd = {
                                        if (now.durationMs > 0 && scrub.floatValue >= 0f) PhoneLink.seek(ctx, (scrub.floatValue * now.durationMs).toLong())
                                        scrub.floatValue = -1f
                                    },
                                    onDragCancel = { scrub.floatValue = -1f },
                                ) { change, _ -> scrub.floatValue = (change.position.x / size.width).coerceIn(0f, 1f) }
                            },
                    ) {
                        val th = 5.dp.toPx()
                        val y = size.height / 2
                        drawRoundRect(Color(0x24FFFFFF), Offset(0f, y - th / 2), Size(size.width, th), CornerRadius(th))
                        if (progress > 0f) drawRoundRect(Brush.horizontalGradient(listOf(Oled2, DualAccent)), Offset(0f, y - th / 2), Size(size.width * progress, th), CornerRadius(th))
                        val kx = size.width * progress
                        drawCircle(DualAccent, 6.dp.toPx(), Offset(kx, y))
                        drawCircle(Color.White, 4.dp.toPx(), Offset(kx, y))
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(mmss(if (scrub.floatValue >= 0f) (scrub.floatValue * now.durationMs).toLong() else pos), color = Muted, fontSize = 9.sp, fontFamily = FontFamily.Monospace)
                        Text(if (now.playing) "REPRODUCIENDO" else "EN PAUSA", color = DualAccent, fontSize = 8.sp, fontWeight = FontWeight.Bold)
                        Text(if (now.durationMs > 0) mmss(now.durationMs) else "--:--", color = Muted, fontSize = 9.sp, fontFamily = FontFamily.Monospace)
                    }
                }
                // Botones: aleatorio, anterior, reproducir, siguiente, me gusta y repetir
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    SqBtn(R.drawable.ic_shuffle, "Aleatorio", 26.dp, on = modes.shuffle) { PhoneLink.toggleShuffle(ctx) }
                    SqBtn(R.drawable.ic_prev, "Anterior", 32.dp) { PhoneLink.cmd(ctx, "prev") }
                    Box(
                        Modifier.size(width = 42.dp, height = 38.dp).clip(RoundedCornerShape(13.dp)).background(DualAccent).clickable { playPause() },
                        contentAlignment = Alignment.Center,
                    ) { Icon(painterResource(if (now.playing) R.drawable.ic_pause else R.drawable.ic_play), contentDescription = "Reproducir o pausar", modifier = Modifier.size(20.dp), tint = Color(0xFF040608)) }
                    SqBtn(R.drawable.ic_next, "Siguiente", 32.dp) { PhoneLink.cmd(ctx, "next") }
                    SqBtn(if (now.liked) R.drawable.ic_heart_filled else R.drawable.ic_heart, "Me gusta", 26.dp, liked = now.liked) {
                        PhoneLink.optimistic { it.copy(liked = !it.liked) }
                        PhoneLink.cmd(ctx, "like")
                    }
                    SqBtn(R.drawable.ic_repeat, "Repetir", 26.dp, on = modes.repeat != "off") { PhoneLink.cycleRepeat(ctx) }
                }
                // Pestañas: Sonando, Menú, Volumen y Cola
                Row(
                    Modifier.fillMaxWidth(0.8f).clip(RoundedCornerShape(12.dp)).background(Color(0xF50C0E14)).padding(2.dp),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                ) {
                    Tab(R.drawable.ic_play, "Player", true) {}
                    Tab(R.drawable.ic_library, "Menú", false) { onBrowse() }
                    Tab(R.drawable.ic_volume, "Vol", false) { onVolume() }
                    Tab(R.drawable.ic_queue, "Cola", false) { onQueue() }
                }
            }
        }

        // Volumen vertical a la derecha (al girar la corona)
        if (tick.longValue - volShownAt.longValue < 1300 && max > 0) {
            Column(
                Modifier.align(Alignment.CenterEnd).padding(end = d * 0.05f).width(24.dp).height(d * 0.42f)
                    .clip(RoundedCornerShape(12.dp)).background(Color(0xEB0A0C12)).border(1.dp, Color(0x33FFFFFF), RoundedCornerShape(12.dp))
                    .padding(vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(painterResource(R.drawable.ic_volume), contentDescription = null, modifier = Modifier.size(10.dp), tint = Color.White)
                Box(Modifier.weight(1f).padding(vertical = 4.dp).width(6.dp).clip(RoundedCornerShape(50)).background(Color(0x29FFFFFF)), contentAlignment = Alignment.BottomCenter) {
                    Box(Modifier.fillMaxWidth().fillMaxHeight(volPct / 100f).clip(RoundedCornerShape(50)).background(DualAccent))
                }
                Text("$volPct%", color = Color.White, fontSize = 8.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
            }
        }
    }
}

@Composable
private fun Chip(text: String, onClick: () -> Unit) {
    Text(
        text, color = Color(0xFFE4E4E7), fontSize = 9.sp, fontWeight = FontWeight.Bold, maxLines = 1,
        modifier = Modifier.clip(RoundedCornerShape(50)).background(Color(0xFF12151D)).border(1.dp, Color(0x1CFFFFFF), RoundedCornerShape(50))
            .clickable(onClick = onClick).padding(horizontal = 6.dp, vertical = 2.dp),
    )
}

/** Botón cuadrado redondeado (verde cuando está activo; rosa el me gusta) */
@Composable
private fun SqBtn(icon: Int, label: String, size: Dp, on: Boolean = false, liked: Boolean = false, onClick: () -> Unit) {
    val tint = when { liked -> Color(0xFFFB7185); on -> DualAccent; else -> Color(0xFFE4E4E7) }
    val line = when { liked -> Color(0x80FB7185); on -> DualAccent; else -> CardLine }
    val bg = when { liked -> Color(0x24FB7185); on -> DualAccent.copy(alpha = 0.14f); else -> Card }
    Box(
        Modifier.size(size).clip(RoundedCornerShape(size * 0.32f)).background(bg).border(1.dp, line, RoundedCornerShape(size * 0.32f)).clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(painterResource(icon), contentDescription = label, modifier = Modifier.size(size * 0.48f), tint = tint) }
}

@Composable
private fun Tab(icon: Int, label: String, active: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.clip(RoundedCornerShape(9.dp)).background(if (active) DualAccent.copy(alpha = 0.12f) else Color.Transparent).clickable(onClick = onClick).padding(horizontal = 4.dp, vertical = 2.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(painterResource(icon), contentDescription = label, modifier = Modifier.size(11.dp), tint = if (active) DualAccent else Muted)
        Text(label, color = if (active) DualAccent else Muted, fontSize = 7.sp, fontWeight = FontWeight.Bold)
    }
}

/** Botón de la pantalla LCD (contorno; relleno cuando está activo) */
@Composable
private fun LcdButton(text: String, active: Boolean, modifier: Modifier, lit: Boolean, onClick: () -> Unit) {
    Box(
        modifier.border(1.5.dp, FstnInk).background(if (active) FstnInk else Color.Transparent).clickable(onClick = onClick).padding(vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, color = if (active) (if (lit) FstnLit else FstnBg) else FstnInk, fontSize = 9.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace, maxLines = 1) }
}
