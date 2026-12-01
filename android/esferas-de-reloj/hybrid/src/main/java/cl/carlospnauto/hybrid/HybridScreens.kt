package cl.carlospnauto.hybrid

import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorManager
import android.media.AudioManager
import android.os.Build
import android.provider.Settings
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Accessibility
import androidx.compose.material.icons.filled.AirplanemodeActive
import androidx.compose.material.icons.filled.Alarm
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.BatteryFull
import androidx.compose.material.icons.filled.BatterySaver
import androidx.compose.material.icons.filled.Bluetooth
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FitnessCenter
import androidx.compose.material.icons.filled.FlashlightOn
import androidx.compose.material.icons.filled.HourglassTop
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.PhonelinkRing
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Radio
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Shop
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.Vibration
import androidx.compose.material.icons.filled.VolumeOff
import androidx.compose.material.icons.filled.Watch
import androidx.compose.material.icons.filled.WbCloudy
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

// ===================== Cajón de aplicaciones =====================

private class DrawerApp(val name: String, val icon: ImageVector, val color: Color, val action: () -> Unit)

private fun drawerApps(u: Hybrid): List<DrawerApp> {
    val c = u.context
    val list = mutableListOf(
        DrawerApp("Salud", Icons.Filled.Favorite, Emerald500) { u.openApp(listOf("health", "salud", "fit")) { u.navigate(H.T_HEALTH) } },
        DrawerApp("Ajustes", Icons.Filled.Settings, Accent) { u.navigate(H.SETTINGS) },
        DrawerApp("Teléfono", Icons.Filled.Phone, Green500) { u.openApp(listOf("dialer", "phone", "teléfono", "telefono", "contacts")) { u.toast("Este reloj no tiene app de teléfono") } },
        DrawerApp("Mensajes", Icons.Filled.Sms, Sky500) { u.openApp(listOf("messag", "mensaj", "sms")) { u.navigate(H.NOTIF) } },
        DrawerApp("Clima", Icons.Filled.WbCloudy, Color(0xFF3B82F6)) { u.navigate(H.T_WEATHER) },
        DrawerApp("Cronómetro", Icons.Filled.Timer, Amber500) { u.navigate(H.STOPWATCH) },
        DrawerApp("Música", Icons.Filled.MusicNote, Pink500) { u.navigate(H.T_MEDIA) },
        DrawerApp("Brújula", Icons.Filled.Explore, Teal500) { u.navigate(H.COMPASS) },
        DrawerApp("Linterna", Icons.Filled.FlashlightOn, Yellow500) { u.navigate(H.FLASH) },
        DrawerApp("Buscar tel.", Icons.Filled.PhonelinkRing, Indigo500) { u.openApp(listOf("findmyphone", "find my phone", "find phone", "encontrar", "buscar")) { u.toast("Sin app para buscar el teléfono") } },
        DrawerApp("Batería", Icons.Filled.BatteryFull, Cyan500) { u.navigate(H.BATTERY) },
        DrawerApp("Esferas", Icons.Filled.Watch, Orange500) { u.navigate(H.DISPLAY) },
        DrawerApp("Ejercicio", Icons.Filled.FitnessCenter, Red500) { u.openApp(listOf("exercise", "ejercicio", "workout", "entren")) { u.toast("Sin app de ejercicio") } },
        DrawerApp("Alarma", Icons.Filled.Alarm, Violet500) { u.openApp(listOf("alarm", "alarma", "deskclock")) { u.system("android.intent.action.SHOW_ALARMS") } },
        DrawerApp("Temporizador", Icons.Filled.HourglassTop, Color(0xFFD946EF)) { u.openApp(listOf("timer", "temporizador")) { u.system("android.intent.action.SHOW_TIMERS") } },
        DrawerApp("Play Store", Icons.Filled.Shop, Color(0xFF16A34A)) { u.openApp(listOf("vending", "play store")) { u.toast("Sin Play Store") } },
    )
    if (Apps.installed(c, Apps.MUSIC)) list.add(0, DrawerApp("PulsoMusic", Icons.Filled.MusicNote, Color(0xFFDB2777)) { u.feedback(); Apps.open(c, Apps.MUSIC) })
    if (Apps.installed(c, Apps.MEDIA)) list.add(1.coerceAtMost(list.size), DrawerApp("PulsoMedia", Icons.Filled.Radio, Color(0xFF0284C7)) { u.feedback(); Apps.open(c, Apps.MEDIA) })
    list.add(DrawerApp("Todas", Icons.Filled.Apps, Z700) { u.navigate(H.ALLAPPS) })
    return list
}

@Composable
fun Drawer(u: Hybrid) {
    val apps = remember { drawerApps(u) }
    Screen(u, "Aplicaciones", action = {
        Text(
            if (u.grid) "Lista" else "Cuadrícula", color = Blue400, fontSize = 10.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.clip(RoundedCornerShape(50)).background(Card1).clickable { u.toggle("grid") }.padding(horizontal = 8.dp, vertical = 3.dp),
        )
    }) {
        if (u.grid) {
            apps.chunked(3).forEach { row ->
                item {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                        row.forEach { a ->
                            Column(Modifier.width(56.dp).clickable(onClick = a.action), horizontalAlignment = Alignment.CenterHorizontally) {
                                Box(Modifier.size(44.dp).clip(RoundedCornerShape(16.dp)).background(a.color), contentAlignment = Alignment.Center) {
                                    Icon(a.icon, null, tint = Color.White, modifier = Modifier.size(22.dp))
                                }
                                Spacer(Modifier.height(3.dp))
                                Text(a.name, color = Color(0xFFE4E4E7), fontSize = 9.5.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        repeat(3 - row.size) { Spacer(Modifier.width(56.dp)) }
                    }
                }
            }
        } else {
            apps.forEach { a -> item { Pill(a.icon, a.color, a.name, onClick = a.action) } }
        }
    }
}

@Composable
fun AllApps(u: Hybrid) {
    val c = u.context
    var apps by remember { mutableStateOf<List<AppEntry>?>(null) }
    LaunchedEffect(Unit) { apps = withContext(Dispatchers.Default) { Apps.load(c) } }
    Screen(u, "Todas las apps") {
        val list = apps
        if (list == null) item { Text("Cargando…", color = Z400, fontSize = 12.sp) }
        else items(list, key = { it.pkg + "/" + it.cls }) { a ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(Card1)
                    .clickable { u.feedback(); if (!Apps.launch(c, a)) u.toast("No se pudo abrir") }.padding(horizontal = 10.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val icon = a.icon
                if (icon != null) Image(icon, null, Modifier.size(32.dp).clip(CircleShape)) else Box(Modifier.size(32.dp).clip(CircleShape).background(Z700))
                Spacer(Modifier.width(10.dp))
                Text(a.label, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

// ===================== Panel rápido (2 páginas) =====================

@Composable
fun QuickPanel(u: Hybrid, d: Dp) {
    class Q(val label: String, val icon: ImageVector, val on: Boolean, val action: () -> Unit)
    val soundIcon = when (u.ringer) { AudioManager.RINGER_MODE_VIBRATE -> Icons.Filled.Vibration; AudioManager.RINGER_MODE_SILENT -> Icons.Filled.VolumeOff; else -> Icons.AutoMirrored.Filled.VolumeUp }
    val page = if (u.quickPage == 0) listOf(
        Q("Ajustes", Icons.Filled.Settings, false) { u.navigate(H.SETTINGS) },
        Q("Wi-Fi", Icons.Filled.Wifi, u.wifi && !u.airplane) { u.toggle("wifi") },
        Q("Bluetooth", Icons.Filled.Bluetooth, u.bluetooth && !u.airplane) { u.toggle("bluetooth") },
        Q("No molestar", Icons.Filled.DarkMode, u.dnd) { u.toggle("dnd") },
        Q("Sonido", soundIcon, u.ringer == AudioManager.RINGER_MODE_NORMAL) { u.cycleSound() },
        Q("Brillo", Icons.Filled.LightMode, true) { u.navigate(H.DISPLAY) },
    ) else listOf(
        Q("Ahorro", Icons.Filled.BatterySaver, u.powerSave) { u.toggle("power") },
        Q("Modo avión", Icons.Filled.AirplanemodeActive, u.airplane) { u.toggle("airplane") },
        Q("Linterna", Icons.Filled.FlashlightOn, false) { u.navigate(H.FLASH) },
        Q("Siempre ON", Icons.Filled.LightMode, u.aod) { u.toggle("aod") },
        Q("Esferas", Icons.Filled.Watch, true) { u.navigate(H.DISPLAY) },
        Q("Buscar tel.", Icons.Filled.PhonelinkRing, false) { u.openApp(listOf("findmyphone", "find my phone", "find phone", "encontrar", "buscar")) { u.toast("Sin app para buscar el teléfono") } },
    )
    Column(
        Modifier.fillMaxSize().background(Color(0xFF09090B)).padding(vertical = d * 0.1f),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            "${u.battery}%  •  ${if (u.bluetooth && !u.airplane) "Teléfono conectado" else "Sin conexión"}",
            color = Z300, fontSize = fs(d, 0.045f), fontWeight = FontWeight.SemiBold,
        )
        Column(verticalArrangement = Arrangement.spacedBy(d * 0.03f)) {
            page.chunked(3).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(d * 0.05f)) {
                    row.forEach { q ->
                        Column(Modifier.width(d * 0.2f).clickable(onClick = q.action), horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(Modifier.size(d * 0.17f).clip(CircleShape).background(if (q.on) Accent else Card2), contentAlignment = Alignment.Center) {
                                Icon(q.icon, null, tint = if (q.on) Color.White else Z300, modifier = Modifier.size(d * 0.08f))
                            }
                            Text(q.label, color = Z300, fontSize = fs(d, 0.036f), fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                (0..1).forEach { p ->
                    Box(Modifier.size(7.dp).clip(CircleShape).background(if (u.quickPage == p) Color.White else Z700).clickable { u.quickPage = p })
                }
            }
            Spacer(Modifier.height(5.dp))
            Text(
                "Cerrar", color = Z400, fontSize = fs(d, 0.04f), fontWeight = FontWeight.SemiBold,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(Card1).clickable { u.home() }.padding(horizontal = 14.dp, vertical = 4.dp),
            )
        }
    }
}

// ===================== Notificaciones =====================

@Composable
fun Notifications(u: Hybrid) {
    Screen(u, "Notificaciones") {
        if (!u.notifAccess) {
            item { Pill(Icons.Filled.Notifications, Orange500, "Permitir acceso", "Para ver aquí las notificaciones") { u.askNotifications() } }
            if (u.notifHelp) item { NotifHelp(u) }
        } else if (u.notifications.isEmpty()) item {
            Column(Modifier.fillMaxWidth().padding(vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(Icons.Filled.Notifications, null, tint = Z500, modifier = Modifier.size(28.dp))
                Text("No hay notificaciones", color = Z500, fontSize = 12.sp)
            }
        } else {
            items(u.notifications, key = { it.key }) { n ->
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Card1).border(1.dp, Z800, RoundedCornerShape(24.dp))
                        .clickable { u.openNotif(n) }.padding(12.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(Accent))
                        Spacer(Modifier.width(5.dp))
                        Text(n.app, color = Z400, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.weight(1f))
                        Text(ago(n.time), color = Z500, fontSize = 9.sp)
                    }
                    if (n.title.isNotEmpty()) Text(n.title, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (n.text.isNotEmpty()) Text(n.text, color = Z300, fontSize = 11.sp, maxLines = 3, overflow = TextOverflow.Ellipsis, lineHeight = 14.sp)
                }
            }
            item { WideButton("Borrar todo", Color.White, Card2) { u.clearNotifications() } }
        }
    }
}

/** Cuando el reloj no tiene la pantalla del permiso: cómo darlo una vez desde la computadora */
@Composable
fun NotifHelp(u: Hybrid) {
    Block {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Este reloj no muestra el permiso", color = Amber400, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text(
                "Wear OS lo esconde en muchos relojes. Dalo una sola vez desde la computadora, con el reloj en depuración por Wi-Fi o ADB:",
                color = Z300, fontSize = 10.sp, lineHeight = 13.sp,
            )
            Text(MediaListener.adb(u.context), color = Blue400, fontSize = 9.sp, fontFamily = FontFamily.Monospace, lineHeight = 12.sp)
            Text("Después vuelve a abrir Pulso Hybrid.", color = Z400, fontSize = 10.sp)
        }
    }
}

private fun ago(t: Long): String {
    val m = (System.currentTimeMillis() - t) / 60000
    return when { m < 1 -> "Ahora"; m < 60 -> "Hace ${m}m"; m < 1440 -> "Hace ${m / 60}h"; else -> "Hace ${m / 1440}d" }
}

// ===================== Mosaicos =====================

@Composable
private fun TileShell(u: Hybrid, d: Dp, title: String, content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxSize().background(Color.Black).padding(vertical = d * 0.09f, horizontal = d * 0.1f),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
                FLOW.drop(1).forEach { v ->
                    val on = v == u.view
                    Box(Modifier.size(if (on) 7.dp else 5.dp).clip(CircleShape).background(if (on) Color.White else if (v == H.FACE) Z500 else Z700).clickable { u.navigate(v, false) })
                }
            }
            Spacer(Modifier.height(3.dp))
            Text(title, color = Z300, fontSize = fs(d, 0.048f), fontWeight = FontWeight.Bold)
        }
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { content() }
        Text("Inicio", color = Z500, fontSize = fs(d, 0.042f), fontWeight = FontWeight.SemiBold, modifier = Modifier.clickable { u.home() }.padding(4.dp))
    }
}

@Composable
private fun Bar(label: String, value: String, frac: Float, color: Color, d: Dp) {
    Column {
        Row {
            Text(label, color = color, fontSize = fs(d, 0.045f), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Text(value, color = Color.White, fontSize = fs(d, 0.045f), fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(3.dp))
        Box(Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(50)).background(Z800)) {
            Box(Modifier.fillMaxWidth(frac.coerceIn(0f, 1f)).height(7.dp).clip(RoundedCornerShape(50)).background(color))
        }
    }
}

@Composable
fun TileHealth(u: Hybrid, d: Dp) {
    val kmGoal = u.stepGoal * 0.00075
    TileShell(u, d, "Salud") {
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(Card1).border(1.dp, Z800, RoundedCornerShape(24.dp))
                .clickable { u.openApp(listOf("health", "salud", "fit")) {} }.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Bar("Pasos", "%,d / %dk".format(u.steps, u.stepGoal / 1000), u.steps.toFloat() / u.stepGoal, Emerald400, d)
            Bar("Distancia", "%.1f / %.1f km".format(u.km, kmGoal), (u.km / kmGoal).toFloat(), Accent, d)
            Bar("Calorías", "${u.calories} / ${(u.stepGoal * 0.042).toInt()} kcal", u.calories / (u.stepGoal * 0.042f), Pink500, d)
        }
    }
}

@Composable
fun TileHeart(u: Hybrid, d: Dp) {
    val t = rememberInfiniteTransition(label = "latido")
    val s by t.animateFloat(1f, 1f, infiniteRepeatable(keyframes { durationMillis = 1050; 1f at 0; 1.25f at 160; 0.95f at 320; 1.15f at 470; 1f at 700 }), label = "s")
    TileShell(u, d, "Frecuencia cardíaca") {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(d * 0.17f).scale(s).clip(CircleShape).background(Rose500.copy(alpha = 0.2f)), contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Favorite, null, tint = Rose500, modifier = Modifier.size(d * 0.09f))
            }
            Row(verticalAlignment = Alignment.Bottom) {
                Text(if (u.heartRate > 0) "${u.heartRate}" else "--", color = Color.White, fontSize = fs(d, 0.2f), fontWeight = FontWeight.ExtraBold)
                Spacer(Modifier.width(4.dp))
                Text("lpm", color = Rose400, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold, modifier = Modifier.padding(bottom = d * 0.04f))
            }
            Text(
                if (u.measuring) "Midiendo…" else "Medir ahora", color = Color.White, fontSize = fs(d, 0.045f), fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(Card2).clickable(enabled = !u.measuring) { u.measure() }.padding(horizontal = 18.dp, vertical = 6.dp),
            )
        }
    }
}

@Composable
fun TileWeather(u: Hybrid, d: Dp) {
    val w = u.weather
    TileShell(u, d, if (w != null && w.place.isNotEmpty()) "Clima • ${w.place}" else "Clima") {
        if (w == null) Text(u.weatherNote, color = Z400, fontSize = fs(d, 0.05f), textAlign = TextAlign.Center)
        else Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(weatherIcon(w.code), null, tint = Color(0xFF38BDF8), modifier = Modifier.size(d * 0.16f))
                Spacer(Modifier.width(8.dp))
                Text("${w.temp}°", color = Color.White, fontSize = fs(d, 0.2f), fontWeight = FontWeight.ExtraBold)
            }
            Text("${weatherText(w.code)} • Máx ${w.max}° / Mín ${w.min}°", color = Z300, fontSize = fs(d, 0.045f))
            Text("Viento ${w.wind} km/h • Humedad ${w.humidity}%", color = Z500, fontSize = fs(d, 0.04f))
        }
    }
}

@Composable
fun TileMedia(u: Hybrid, d: Dp) {
    val c = u.context
    TileShell(u, d, "Multimedia") {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            if (u.trackApp.isNotEmpty()) Text(
                u.trackApp.uppercase(), color = Accent, fontSize = fs(d, 0.036f), fontWeight = FontWeight.Bold, letterSpacing = 1.sp,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(Accent.copy(alpha = 0.15f)).padding(horizontal = 8.dp, vertical = 1.dp),
            )
            Text(
                when { u.trackTitle.isNotEmpty() -> u.trackTitle; else -> "Nada sonando" },
                color = Color.White, fontSize = fs(d, 0.055f), fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.clickable {
                    // Abre la app del reloj de lo que suena (PulsoMusic o PulsoMedia)
                    if (u.trackApp == "PulsoMedia") Apps.open(c, Apps.MEDIA) else if (!Apps.open(c, Apps.MUSIC)) Apps.open(c, Apps.MEDIA)
                },
            )
            Text(u.trackArtist.ifEmpty { "PulsoMusic • PulsoMedia • otras apps" }, color = Z400, fontSize = fs(d, 0.042f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (!u.mediaAccess && u.trackTitle.isEmpty()) Text(
                "Otras apps: permite el acceso a notificaciones", color = Amber400, fontSize = fs(d, 0.034f), textAlign = TextAlign.Center,
                modifier = Modifier.clickable { u.askNotifications() },
            )
            Spacer(Modifier.height(d * 0.04f))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(d * 0.05f)) {
                MediaBtn(Icons.Filled.SkipPrevious, Card1, d * 0.14f) { u.feedback(); u.onMedia("prev") }
                MediaBtn(if (u.playing) Icons.Filled.Pause else Icons.Filled.PlayArrow, Accent, d * 0.19f) { u.feedback("toggle"); u.onMedia("play") }
                MediaBtn(Icons.Filled.SkipNext, Card1, d * 0.14f) { u.feedback(); u.onMedia("next") }
            }
        }
    }
}

@Composable
fun TileAgenda(u: Hybrid, d: Dp) {
    TileShell(u, d, "Agenda") {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Card1)
                    .clickable { u.openApp(listOf("alarm", "alarma", "deskclock")) { u.system("android.intent.action.SHOW_ALARMS") } }.padding(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Filled.Alarm, null, tint = Violet500, modifier = Modifier.size(d * 0.08f))
                Spacer(Modifier.width(8.dp))
                Column {
                    Text("Próxima alarma", color = Z400, fontSize = fs(d, 0.036f))
                    Text(u.nextAlarm.ifEmpty { "Sin alarmas" }, color = Color.White, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold)
                }
            }
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Card1)
                    .clickable { u.openApp(listOf("calendar", "calendario", "agenda")) { u.toast("Sin app de calendario") } }.padding(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Filled.DateRange, null, tint = Accent, modifier = Modifier.size(d * 0.08f))
                Spacer(Modifier.width(8.dp))
                Column {
                    Text(u.nextEventTime.ifEmpty { "Próximo evento" }, color = Z400, fontSize = fs(d, 0.036f))
                    Text(u.nextEvent.ifEmpty { "Sin eventos" }, color = Color.White, fontSize = fs(d, 0.048f), fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

@Composable
fun TileBattery(u: Hybrid, d: Dp) {
    TileShell(u, d, "Batería") {
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.clickable { u.navigate(H.BATTERY) }) {
            Box(contentAlignment = Alignment.Center) {
                Canvas(Modifier.size(d * 0.42f)) {
                    val sw = size.width * 0.09f
                    drawArc(Z800, 135f, 270f, false, topLeft = Offset(sw / 2, sw / 2), size = androidx.compose.ui.geometry.Size(size.width - sw, size.height - sw), style = androidx.compose.ui.graphics.drawscope.Stroke(sw, cap = StrokeCap.Round))
                    drawArc(if (u.battery <= 20) Rose500 else Emerald400, 135f, 270f * u.battery / 100f, false, topLeft = Offset(sw / 2, sw / 2), size = androidx.compose.ui.geometry.Size(size.width - sw, size.height - sw), style = androidx.compose.ui.graphics.drawscope.Stroke(sw, cap = StrokeCap.Round))
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("${u.battery}%", color = Color.White, fontSize = fs(d, 0.11f), fontWeight = FontWeight.ExtraBold)
                    Text(if (u.charging) "Cargando" else if (u.powerSave) "Ahorro" else "Normal", color = Z400, fontSize = fs(d, 0.038f))
                }
            }
        }
    }
}

@Composable
private fun MediaBtn(icon: ImageVector, bg: Color, size: Dp, onClick: () -> Unit) {
    Box(Modifier.size(size).clip(CircleShape).background(bg).clickable(onClick = onClick), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = Color.White, modifier = Modifier.size(size * 0.5f))
    }
}

fun weatherIcon(code: Int): ImageVector = Icons.Filled.WbCloudy.let { cloud ->
    when (code) { 0 -> Icons.Filled.LightMode; else -> cloud }
}

fun weatherText(code: Int) = when (code) {
    0 -> "Despejado"; 1, 2 -> "Parcial"; 3 -> "Nublado"; 45, 48 -> "Niebla"; in 51..57 -> "Llovizna"
    in 61..67, in 80..82 -> "Lluvia"; in 71..77, 85, 86 -> "Nieve"; in 95..99 -> "Tormenta"; else -> "Variable"
}

// ===================== Ajustes =====================

@Composable
fun SettingsMain(u: Hybrid) {
    Screen(u, "Ajustes") {
        item { Pill(Icons.Filled.LightMode, Amber500, "Pantalla y esferas", FACES[u.face]) { u.navigate(H.DISPLAY) } }
        item { Pill(Icons.Filled.Wifi, Accent, "Conexiones", if (u.airplane) "Modo avión" else "Wi-Fi, Bluetooth, NFC") { u.navigate(H.CONN) } }
        item {
            Pill(Icons.AutoMirrored.Filled.VolumeUp, Orange500, "Sonidos y vibración", "Modo ${soundName(u.ringer)} • Vol ${u.volume}%") { u.navigate(H.SOUND) }
        }
        item { Pill(Icons.Filled.Favorite, Emerald500, "Salud", "Pulso ${if (u.continuousHr) "continuo" else "manual"} • %,d pasos".format(u.stepGoal)) { u.navigate(H.HEALTH) } }
        item { Pill(Icons.Filled.BatteryFull, Cyan500, "Batería", "${u.battery}% restante") { u.navigate(H.BATTERY) } }
        item { Pill(Icons.Filled.Notifications, Orange500, "Notificaciones", "${u.notifications.size} sin leer") { u.navigate(H.NOTIF) } }
        item { Pill(Icons.Filled.Info, Z700, "Acerca del reloj", "Pulso Hybrid • Software") { u.navigate(H.ABOUT) } }
        // Los menús del propio reloj (los mismos de su sistema)
        item { Text("AJUSTES DEL RELOJ", color = Z500, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp, modifier = Modifier.padding(top = 6.dp)) }
        item { Pill(Icons.Filled.LightMode, Z700, "Pantalla del sistema") { u.system(Settings.ACTION_DISPLAY_SETTINGS) } }
        item { Pill(Icons.AutoMirrored.Filled.VolumeUp, Z700, "Sonido del sistema") { u.system(Settings.ACTION_SOUND_SETTINGS) } }
        item { Pill(Icons.Filled.Wifi, Z700, "Conectividad") { u.system(Settings.ACTION_WIRELESS_SETTINGS) } }
        item { Pill(Icons.Filled.Apps, Z700, "Aplicaciones") { u.system(Settings.ACTION_APPLICATION_SETTINGS) } }
        item { Pill(Icons.Filled.LocationOn, Z700, "Ubicación") { u.system(Settings.ACTION_LOCATION_SOURCE_SETTINGS) } }
        item { Pill(Icons.Filled.Lock, Z700, "Seguridad") { u.system(Settings.ACTION_SECURITY_SETTINGS) } }
        item { Pill(Icons.Filled.Accessibility, Z700, "Accesibilidad") { u.system(Settings.ACTION_ACCESSIBILITY_SETTINGS) } }
        item { Pill(Icons.Filled.DateRange, Z700, "Fecha y hora") { u.system(Settings.ACTION_DATE_SETTINGS) } }
        item { Pill(Icons.Filled.Language, Z700, "Idioma") { u.system(Settings.ACTION_LOCALE_SETTINGS) } }
        item { Pill(Icons.Filled.Info, Z700, "Información del sistema") { u.system(Settings.ACTION_DEVICE_INFO_SETTINGS) } }
        item { Pill(Icons.Filled.Settings, Z700, "Todos los ajustes") { u.system(Settings.ACTION_SETTINGS) } }
    }
}

private fun soundName(r: Int) = when (r) { AudioManager.RINGER_MODE_VIBRATE -> "vibrar"; AudioManager.RINGER_MODE_SILENT -> "silencio"; else -> "sonido" }

@Composable
fun CfgDisplay(u: Hybrid) {
    Screen(u, "Pantalla y esferas") {
        item {
            Block {
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text("6 esferas analógico-digitales", color = Amber400, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    FACES.forEach { (id, name) ->
                        val sel = u.face == id
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(if (sel) Accent else Card2).clickable { u.changeFace(id) }
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                        ) {
                            Text(name, color = if (sel) Color.White else Z300, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            if (sel) Text("✓", color = Color.White, fontSize = 12.sp)
                        }
                    }
                    Text("Mantén presionada la esfera para cambiarla", color = Z500, fontSize = 10.sp)
                }
            }
        }
        item { Text("ESFERAS INSTALADAS", color = Z500, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp, modifier = Modifier.padding(top = 4.dp)) }
        val current = Wall.current(u.context)
        Wall.installed(u.context).forEach { f ->
            item {
                val active = u.face == Wall.FACE && current?.packageName == f.pkg && current.className == f.cls
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp)).background(if (active) Accent else Card1).clickable {
                        u.changeFace(Wall.FACE)
                        if (!Wall.set(u.context, f)) u.toast("Elígela en la app del teléfono")
                        u.home()
                    }.padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(f.label, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.weight(1f))
                    if (f.ours) Text("TIENDA", color = Amber400, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        item { SwitchRow("Brillo automático", "Según la luz del lugar", u.autoBrightness) { u.changeAutoBrightness(!u.autoBrightness) } }
        item { Stepper("Brillo", "${u.brightness}%", u.brightness / 100f, { u.changeBrightness(u.brightness - 5) }, { u.changeBrightness(u.brightness + 5) }) }
        item { Segmented("Pantalla apagada tras", listOf("15" to "15s", "30" to "30s", "60" to "60s"), u.timeout.toString()) { u.changeTimeout(it.toInt()) } }
        item { SwitchRow("Pantalla siempre activa", "Always On Display", u.aod) { u.toggle("aod") } }
        item { SwitchRow("Siempre activa completa", "Toda la esfera atenuada; si no, la esfera simple sin segundero", u.aodFull) { u.toggle("aodFull") } }
        item { SwitchRow("Segundero suave", "Barrido continuo; si no, salta cada segundo", u.smooth) { u.toggle("smooth") } }
        if (!u.canWrite) item { Pill(Icons.Filled.Tune, Amber500, "Permitir ajustes del sistema", "Brillo y suspensión de todo el reloj") { u.askWrite() } }
    }
}

@Composable
fun CfgConnections(u: Hybrid) {
    Screen(u, "Conexiones") {
        item { SwitchRow("Wi-Fi", if (u.wifi && !u.airplane) "Activado" else "Desactivado", u.wifi && !u.airplane) { u.toggle("wifi") } }
        item { SwitchRow("Bluetooth", if (u.bluetooth && !u.airplane) "Teléfono conectado" else "Desactivado", u.bluetooth && !u.airplane) { u.toggle("bluetooth") } }
        item { SwitchRow("Modo avión", "Desactiva radios inalámbricas", u.airplane, Orange500) { u.toggle("airplane") } }
        if (u.hasNfc) item { SwitchRow("NFC y pagos", if (u.nfc) "Listo para pagar" else "Desactivado", u.nfc) { u.toggle("nfc") } }
        item { Text("Toca para abrir su ajuste del reloj", color = Z500, fontSize = 10.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }
    }
}

@Composable
fun CfgSound(u: Hybrid) {
    Screen(u, "Sonidos y vibración") {
        item {
            Segmented(
                "Modo de sonido",
                listOf("${AudioManager.RINGER_MODE_NORMAL}" to "Sonido", "${AudioManager.RINGER_MODE_VIBRATE}" to "Vibrar", "${AudioManager.RINGER_MODE_SILENT}" to "Silencio"),
                u.ringer.toString(),
            ) { u.changeSound(it.toInt()) }
        }
        item { Stepper("Volumen", "${u.volume}%", u.volume / 100f, { u.changeVolume(u.volume - 10) }, { u.changeVolume(u.volume + 10) }) }
        item { SwitchRow("No molestar", "Silencia alertas y vibración", u.dnd) { u.toggle("dnd") } }
        item { SwitchRow("Sonidos al tocar", "Clic en menús y bisel", u.sounds) { u.toggle("sounds") } }
    }
}

@Composable
fun CfgHealth(u: Hybrid) {
    Screen(u, "Salud") {
        item { SwitchRow("Pulso continuo", "Medición mientras miras el reloj", u.continuousHr, Emerald500) { u.toggle("hr") } }
        item { Segmented("Objetivo diario de pasos", listOf("6000" to "6k", "10000" to "10k", "12000" to "12k"), u.stepGoal.toString(), Emerald500) { u.changeGoal(it.toInt()) } }
        item { Pill(Icons.Filled.Favorite, Emerald500, "App de salud del reloj", "Ejercicio, sueño, oxígeno y más") { u.openApp(listOf("health", "salud", "fit")) { u.toast("Sin app de salud") } } }
    }
}

@Composable
fun CfgBattery(u: Hybrid) {
    val hours = Math.round(u.battery * if (u.powerSave) 0.65 else 0.44)
    Screen(u, "Batería") {
        item {
            Block {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("${u.battery}%", color = Emerald400, fontSize = 34.sp, fontWeight = FontWeight.ExtraBold)
                    Text(if (u.charging) "Cargando" else "Autonomía aprox.: ${hours / 24} d y ${hours % 24} h", color = Z400, fontSize = 11.sp)
                }
            }
        }
        item { SwitchRow("Ahorro de energía", "Optimiza brillo y procesos", u.powerSave, Emerald500) { u.toggle("power") } }
        item { Pill(Icons.Filled.BatteryFull, Z700, "Uso de batería del reloj") { u.system(Intent.ACTION_POWER_USAGE_SUMMARY) } }
    }
}

@Composable
fun CfgAbout(u: Hybrid) {
    val c = u.context
    val storage = remember { Sys.storage() }
    val version = remember { runCatching { c.packageManager.getPackageInfo(c.packageName, 0).versionName }.getOrNull() ?: "" }
    Screen(u, "Acerca del reloj") {
        item {
            Block {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    KeyValue("Modelo", Build.MODEL ?: "Reloj")
                    KeyValue("Android", Build.VERSION.RELEASE ?: "", Blue400)
                    KeyValue("Pulso Hybrid", version)
                    KeyValue("Esferas", "6 híbridas", Amber400)
                    KeyValue("Almacenamiento", "%.1f / %.0f GB".format(storage.first, storage.second))
                }
            }
        }
        item {
            WideButton("Diagnóstico de sensores", Emerald400) {
                val sm = c.getSystemService(SensorManager::class.java)
                fun has(t: Int) = if (sm?.getDefaultSensor(t) != null) "✓" else "✗"
                u.toast("Pulso ${has(Sensor.TYPE_HEART_RATE)} Pasos ${has(Sensor.TYPE_STEP_COUNTER)} Brújula ${has(Sensor.TYPE_ROTATION_VECTOR)}")
            }
        }
        item { WideButton("Reiniciar Pulso Hybrid", Blue400) { u.feedback(); u.booting = true } }
        item { WideButton("Restablecer ajustes", Rose400, Color(0xFF4C0519).copy(alpha = 0.6f)) { u.reset(); u.booting = true } }
    }
}

// ===================== Apps propias =====================

@Composable
fun Stopwatch(u: Hybrid, d: Dp) {
    var t by remember { mutableStateOf(0L) }
    LaunchedEffect(u.swRunning) {
        t = u.swElapsed
        while (u.swRunning) { delay(50); t = u.swElapsed }
    }
    Column(Modifier.fillMaxSize().background(Color.Black), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Text("Cronómetro", color = Z400, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold)
        Row(verticalAlignment = Alignment.Bottom) {
            Text("%02d:%02d".format(t / 60000, (t / 1000) % 60), color = Amber400, fontSize = fs(d, 0.2f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
            Text(".%d".format((t / 100) % 10), color = Amber500, fontSize = fs(d, 0.08f), fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, modifier = Modifier.padding(bottom = d * 0.03f))
        }
        Spacer(Modifier.height(d * 0.05f))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                if (u.swRunning) "Detener" else "Iniciar", color = Color.White, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(if (u.swRunning) Color(0xFFEA580C) else Accent).clickable { u.toggleStopwatch() }.padding(horizontal = 18.dp, vertical = 8.dp),
            )
            Text(
                "Cero", color = Z300, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(50)).background(Card2).clickable { u.resetStopwatch(); t = 0 }.padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }
    }
}

@Composable
fun Compass(u: Hybrid, d: Dp) {
    Column(Modifier.fillMaxSize().background(Color.Black), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Text("Brújula", color = Z400, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        Box(Modifier.size(d * 0.48f).clip(CircleShape).background(Card1).border(2.dp, Teal500.copy(alpha = 0.4f), CircleShape), contentAlignment = Alignment.Center) {
            Box(Modifier.fillMaxSize().rotate(if (u.heading >= 0) -u.heading.toFloat() else 0f), contentAlignment = Alignment.Center) {
                Text("N", color = Rose500, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.TopCenter).padding(top = 4.dp))
                Text("S", color = Z400, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold, modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 4.dp))
                Text("E", color = Z400, fontSize = fs(d, 0.045f), modifier = Modifier.align(Alignment.CenterEnd).padding(end = 6.dp))
                Text("O", color = Z400, fontSize = fs(d, 0.045f), modifier = Modifier.align(Alignment.CenterStart).padding(start = 6.dp))
                Canvas(Modifier.fillMaxSize()) {
                    val r = size.minDimension / 2
                    drawLine(Rose500, center, Offset(center.x, center.y - r * 0.6f), r * 0.07f, StrokeCap.Round)
                    drawLine(Teal500, center, Offset(center.x, center.y + r * 0.6f), r * 0.07f, StrokeCap.Round)
                    drawCircle(Color.White, r * 0.06f, center)
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            if (u.heading >= 0) "${u.heading}° ${direction(u.heading)}${u.altitude?.let { " • $it m" } ?: ""}" else "Calibrando…",
            color = Teal500, fontSize = fs(d, 0.05f), fontWeight = FontWeight.Bold,
        )
        if (u.compassAccuracy < 2) Text("Mueve el reloj formando un 8", color = Z500, fontSize = fs(d, 0.038f))
    }
}

fun direction(deg: Int) = listOf("N", "NE", "E", "SE", "S", "SO", "O", "NO")[((deg + 22) % 360) / 45]

@Composable
fun Flashlight(u: Hybrid, d: Dp) {
    Column(Modifier.fillMaxSize().background(Color.White).clickable { u.back() }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Icon(Icons.Filled.FlashlightOn, null, tint = Amber500, modifier = Modifier.size(d * 0.18f))
        Text("Linterna activada", color = Color.Black, fontSize = fs(d, 0.06f), fontWeight = FontWeight.Bold)
        Text("Toca para apagar", color = Z500, fontSize = fs(d, 0.045f))
    }
}
