package cl.carlospnauto.sistema

import android.os.Build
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
import androidx.compose.material.icons.automirrored.filled.DirectionsWalk
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.AirplanemodeActive
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.BatteryStd
import androidx.compose.material.icons.filled.Bluetooth
import androidx.compose.material.icons.filled.BrightnessAuto
import androidx.compose.material.icons.filled.Contactless
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.LocalFireDepartment
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.MonitorHeart
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Radio
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Straighten
import androidx.compose.material.icons.filled.TouchApp
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.Vibration
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.Watch
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.LocalDateTime

private val FACE_NAMES = mapOf("sport" to "Deportivo", "analog" to "Analógico", "minimal" to "Minimalista")

// ===== Menú de aplicaciones =====
@Composable
fun MainMenu(os: Os, now: LocalDateTime) {
    val c = os.context
    val music = remember { Apps.installed(c, Apps.MUSIC) }
    val media = remember { Apps.installed(c, Apps.MEDIA) }
    Screen(os, now, "Aplicaciones", V.FACE) {
        if (music) item {
            MenuRow(Icons.Filled.MusicNote, grad(Color(0xFFDB2777), Color(0xFF7C3AED)), Color.White, "PulsoMusic", "Música, radios y videos") {
                os.feedback(); Apps.open(c, Apps.MUSIC)
            }
        }
        if (media) item {
            MenuRow(Icons.Filled.Radio, grad(Color(0xFF0EA5E9), Color(0xFF4F46E5)), Color.White, "PulsoMedia", "Películas, series y música") {
                os.feedback(); Apps.open(c, Apps.MEDIA)
            }
        }
        item {
            MenuRow(Icons.Filled.Notifications, grad(Amber, Color(0xFFEA580C)), Color.White, "Notificaciones", if (os.notifAccess) "${os.notifications.size} sin leer" else "Toca para permitir") {
                os.navigate(V.NOTIF)
            }
        }
        item { MenuRow(Icons.Filled.Settings, grad(Z600, Z800), Color.White, "Configuración", "Ajustes del reloj") { os.navigate(V.SETTINGS) } }
        item { MenuRow(Icons.Filled.Watch, grad(Blue600, Color(0xFF4338CA)), Color.White, "Esferas", "Cambiar carátula") { os.navigate(V.FACES) } }
        item {
            MenuRow(Icons.Filled.Favorite, grad(Rose600, Color(0xFFB91C1C)), Color.White, "Ritmo cardíaco", if (os.heartRate > 0) "${os.heartRate} BPM" else "Medir ahora") {
                os.navigate(V.HEART)
            }
        }
        item { MenuRow(Icons.Filled.MonitorHeart, grad(Amber, Color(0xFFEA580C)), Color.White, "Actividad", "%,d pasos".format(os.steps)) { os.navigate(V.ACTIVITY) } }
        item {
            MenuRow(Icons.Filled.Wifi, grad(Sky, Blue600), Color.White, "Conexiones", if (os.airplane) "Modo avión" else "Wi-Fi / Bluetooth") { os.navigate(V.CONN) }
        }
        item {
            MenuRow(Icons.Filled.BatteryChargingFull, grad(Emerald, Color(0xFF0F766E)), Color.White, "Batería", "${os.battery}% restante") { os.navigate(V.BATTERY) }
        }
        item { MenuRow(Icons.Filled.Apps, grad(Z700, Z900), Color.White, "Todas las apps", "Las apps del reloj") { os.navigate(V.APPS) } }
    }
}

// ===== Todas las apps del reloj =====
@Composable
fun AllApps(os: Os, now: LocalDateTime) {
    val c = os.context
    var apps by remember { mutableStateOf<List<AppEntry>?>(null) }
    LaunchedEffect(Unit) { apps = withContext(Dispatchers.Default) { Apps.load(c) } }
    Screen(os, now, "Todas las apps", V.MENU) {
        val list = apps
        if (list == null) item { Text("Cargando…", color = Z400, fontSize = 12.sp) }
        else items(list, key = { it.pkg + "/" + it.cls }) { a ->
            CardBox(onClick = { os.feedback(); if (!Apps.launch(c, a)) os.toast("No se pudo abrir", Rose400) }) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val icon = a.icon
                    if (icon != null) Image(icon, null, Modifier.size(30.dp).clip(CircleShape))
                    else Box(Modifier.size(30.dp).clip(CircleShape).background(Z800))
                    Spacer(Modifier.width(9.dp))
                    Text(a.label, color = Z100, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1)
                }
            }
        }
    }
}

// ===== Centro de control (botón lateral o deslizar hacia abajo en la esfera) =====
@Composable
fun QuickSettings(os: Os, now: LocalDateTime) {
    Screen(os, now, "Centro de control", V.FACE) {
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Tile(Icons.Filled.Wifi, "Wi-Fi", os.wifi && !os.airplane, Blue600, Modifier.weight(1f)) { os.toggle("wifi") }
                Tile(Icons.Filled.Bluetooth, "Bluetooth", os.bluetooth && !os.airplane, Blue600, Modifier.weight(1f)) { os.toggle("bluetooth") }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Tile(Icons.Filled.DarkMode, "No molestar", os.dnd, Purple600, Modifier.weight(1f)) { os.toggle("dnd") }
                Tile(Icons.Filled.AirplanemodeActive, "Modo avión", os.airplane, Amber600, Modifier.weight(1f)) { os.toggle("airplane") }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Tile(Icons.Filled.BatteryChargingFull, "Ahorro", os.powerSave, Emerald600, Modifier.weight(1f)) { os.toggle("power") }
                Tile(Icons.Filled.Settings, "Ajustes", false, Z800, Modifier.weight(1f)) { os.navigate(V.SETTINGS) }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Tile(Icons.Filled.Notifications, "Avisos (${os.notifications.size})", os.notifications.isNotEmpty(), Amber600, Modifier.weight(1f)) { os.navigate(V.NOTIF) }
                Tile(Icons.Filled.Apps, "Apps", false, Z800, Modifier.weight(1f)) { os.navigate(V.APPS) }
            }
        }
        item {
            Stepper(
                Icons.Filled.LightMode, Amber400, "Brillo", if (os.autoBrightness) "Auto" else "${os.brightness}%",
                os.brightness / 100f, Amber400,
                onMinus = { os.changeBrightness(os.brightness - 10) }, onPlus = { os.changeBrightness(os.brightness + 10) },
            )
        }
    }
}

@Composable
private fun Tile(icon: ImageVector, label: String, on: Boolean, onColor: Color, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier
            .clip(RoundedCornerShape(18.dp))
            .background(if (on) onColor else Z900)
            .border(1.dp, if (on) onColor else Z800, RoundedCornerShape(18.dp))
            .clickable(onClick = onClick)
            .padding(vertical = 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icon, null, tint = if (on) Color.White else Z400, modifier = Modifier.size(20.dp))
        Spacer(Modifier.height(4.dp))
        Text(label, color = if (on) Color.White else Z400, fontSize = 11.sp, fontWeight = FontWeight.Medium, maxLines = 1)
    }
}

// ===== Configuración =====
@Composable
fun SettingsMain(os: Os, now: LocalDateTime) {
    Screen(os, now, "Configuración", V.MENU) {
        item {
            Cat(Icons.Filled.LightMode, Amber400, "Pantalla y brillo", "${if (os.autoBrightness) "Brillo auto" else "Brillo ${os.brightness}%"} • ${os.timeout}s") { os.navigate(V.DISPLAY) }
        }
        item { Cat(Icons.Filled.Wifi, Blue400, "Conectividad", if (os.airplane) "Modo avión activo" else "BT, Wi-Fi, NFC") { os.navigate(V.CONN) } }
        item {
            Cat(Icons.AutoMirrored.Filled.VolumeUp, Rose400, "Sonido y vibración", if (os.dnd) "Silenciado" else "Vol ${os.volume}% • Vib ${os.vibration}") { os.navigate(V.SOUND) }
        }
        item { Cat(Icons.Filled.Watch, Indigo400, "Esferas", "Estilo: ${FACE_NAMES[os.face]}") { os.navigate(V.FACES) } }
        item { Cat(Icons.Filled.MonitorHeart, Pink400, "Salud y sensores", if (os.continuousHr) "Pulso continuo ON" else "Pulso manual") { os.navigate(V.HEALTH) } }
        item { Cat(Icons.Filled.BatteryStd, Emerald400, "Batería", "${os.battery}%${if (os.powerSave) " • Ahorro" else ""}") { os.navigate(V.BATTERY) } }
        item { Cat(Icons.Filled.Memory, Z300, "Sistema", "Info, reiniciar, restaurar") { os.navigate(V.SYSTEM) } }
    }
}

@Composable
private fun Cat(icon: ImageVector, color: Color, title: String, sub: String, onClick: () -> Unit) =
    MenuRow(icon, solid(color.copy(alpha = 0.15f)), color, title, sub, round = false, chevron = true, onClick = onClick)

// ----- Pantalla y brillo -----
@Composable
fun SettingsDisplay(os: Os, now: LocalDateTime) {
    Screen(os, now, "Pantalla y brillo", V.SETTINGS) {
        item {
            ToggleRow("Brillo automático", "Según la luz del lugar", os.autoBrightness, Icons.Filled.BrightnessAuto, Amber) {
                os.feedback("toggle"); os.changeAutoBrightness(!os.autoBrightness)
            }
        }
        item {
            Stepper(
                Icons.Filled.LightMode, Amber400, "Brillo", "${os.brightness}%", os.brightness / 100f, Amber400,
                note = if (os.powerSave) "Limitado al 45% por ahorro de energía" else null,
                onMinus = { os.changeBrightness(os.brightness - 5) }, onPlus = { os.changeBrightness(os.brightness + 5) },
            )
        }
        item {
            CardBox {
                Column {
                    CardTitle(Icons.Filled.Schedule, Blue400, "Suspensión de pantalla")
                    Spacer(Modifier.height(7.dp))
                    Chips(listOf("15" to "15s", "30" to "30s", "60" to "60s"), os.timeout.toString(), Blue600, 3) { os.changeTimeout(it.toInt()) }
                }
            }
        }
        item {
            ToggleRow("Siempre activa", "Muestra la hora al suspender", os.aod, Icons.Filled.Visibility, Amber) { os.toggle("aod") }
        }
        item {
            CardBox {
                Column {
                    CardTitle(Icons.Filled.Visibility, Amber400, "Bajo consumo muestra")
                    Spacer(Modifier.height(7.dp))
                    Chips(listOf("hora" to "Simple", "completa" to "Completa"), if (os.aodFull) "completa" else "hora", Amber600, 2) {
                        os.changeAodFull(it == "completa")
                    }
                }
            }
        }
        if (!os.canWrite) item {
            MenuRow(Icons.Filled.Tune, solid(Amber.copy(alpha = 0.15f)), Amber400, "Permitir ajustes del sistema", "Para cambiar el brillo y la suspensión de todo el reloj", round = false) {
                os.feedback(); os.askWrite()
            }
        }
        item {
            CardBox(onClick = { os.feedback(); os.preview = true }) {
                Text("Probar pantalla suspendida", color = Z200, fontSize = 12.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            }
        }
    }
}

// ----- Conectividad (abre el ajuste del sistema: Android no deja que otra app lo cambie) -----
@Composable
fun SettingsConnectivity(os: Os, now: LocalDateTime) {
    Screen(os, now, "Conectividad", V.SETTINGS) {
        item { ToggleRow("Modo avión", "Desactiva las conexiones", os.airplane, Icons.Filled.AirplanemodeActive, Amber) { os.toggle("airplane") } }
        item {
            ToggleRow("Bluetooth", if (os.bluetooth && !os.airplane) "Conectado al teléfono" else "Desactivado", os.bluetooth && !os.airplane, Icons.Filled.Bluetooth, Blue) {
                os.toggle("bluetooth")
            }
        }
        item {
            ToggleRow("Wi-Fi", if (os.wifi && !os.airplane) "Activado" else "Desactivado", os.wifi && !os.airplane, Icons.Filled.Wifi, Blue) { os.toggle("wifi") }
        }
        if (os.hasNfc) item {
            ToggleRow("NFC y pagos", if (os.nfc && !os.airplane) "Listo para pagar" else "Desactivado", os.nfc && !os.airplane, Icons.Filled.Contactless, Emerald) {
                os.toggle("nfc")
            }
        }
        item { Text("Toca para abrir su ajuste del reloj", color = Z500, fontSize = 10.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }
    }
}

// ----- Sonido y vibración -----
@Composable
fun SettingsSound(os: Os, now: LocalDateTime) {
    Screen(os, now, "Sonido y vib.", V.SETTINGS) {
        item {
            Stepper(
                Icons.AutoMirrored.Filled.VolumeUp, Rose400, "Volumen", "${os.volume}%", os.volume / 100f, Rose,
                onMinus = { os.changeVolume(os.volume - 10) }, onPlus = { os.changeVolume(os.volume + 10) },
            )
        }
        item { ToggleRow("No molestar", "Silencia alertas y vibración", os.dnd, Icons.Filled.DarkMode, Purple) { os.toggle("dnd") } }
        item {
            CardBox {
                Column {
                    CardTitle(Icons.Filled.Vibration, Z300, "Intensidad de vibración")
                    Spacer(Modifier.height(7.dp))
                    Chips(
                        listOf("apagada" to "Off", "suave" to "Suave", "media" to "Media", "fuerte" to "Fuerte"),
                        os.vibration, Rose600, 2,
                    ) { os.changeVibration(it) }
                }
            }
        }
        item { ToggleRow("Sonidos al tocar", "Un clic suave en los menús", os.sounds, Icons.Filled.TouchApp, Rose) { os.toggle("sounds") } }
    }
}

// ----- Esferas -----
@Composable
fun SettingsFaces(os: Os, now: LocalDateTime) {
    val scope = rememberCoroutineScope()
    val styles = listOf(
        Triple("sport", "Digital deportivo", "Hora grande, pasos en vivo y pulso cardíaco."),
        Triple("analog", "Analógico clásico", "Manecillas tradicionales con sub-esfera de salud."),
        Triple("minimal", "Minimalista OLED", "Letra limpia de alto contraste y bajo consumo."),
    )
    val tint = mapOf("sport" to Blue, "analog" to Amber, "minimal" to Emerald)
    val installed = remember { Wall.installed(os.context) }
    val current = remember { Wall.current(os.context) }
    Screen(os, now, "Esferas", V.SETTINGS) {
        item { Text("ESFERAS INSTALADAS", color = Z500, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp) }
        items(installed, key = { it.pkg + "/" + it.cls }) { f ->
            val active = os.face == Wall.FACE && current?.packageName == f.pkg && current.className == f.cls
            CardBox(border = if (active) Blue else Z800, onClick = {
                os.changeFace(Wall.FACE)
                if (!Wall.set(os.context, f)) os.toast("Elígela en la app del teléfono")
                scope.launch { delay(350); os.navigate(V.FACE) }
            }) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(f.label, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, maxLines = 1, modifier = Modifier.weight(1f))
                    if (f.ours) Text("TIENDA", color = Amber400, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                    if (active) Text("  ✓", color = Blue400, fontSize = 12.sp)
                }
            }
        }
        item {
            CardBox(border = if (os.face == Wall.FACE) Blue else Z800, onClick = { os.changeFace(Wall.FACE); scope.launch { delay(350); os.navigate(V.FACE) } }) {
                Column {
                    Text("Usar la esfera puesta en el reloj", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    Text("Con los menús, notificaciones y gestos de Pulso OS", color = Z300, fontSize = 11.sp, lineHeight = 14.sp)
                }
            }
        }
        item { Text("ESFERAS DE PULSO OS", color = Z500, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp, modifier = Modifier.padding(top = 6.dp)) }
        items(styles, key = { it.first }) { (id, name, desc) ->
            val active = os.face == id
            val c = tint.getValue(id)
            CardBox(
                border = if (active) c else Z800,
                bg = if (active) Brush.linearGradient(listOf(c.copy(alpha = 0.3f), Z900)) else Brush.linearGradient(listOf(Z900, Z950)),
                onClick = {
                    os.changeFace(id)
                    scope.launch { delay(350); os.navigate(V.FACE) }
                },
            ) {
                Column {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(name, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                        if (active) Text(
                            "Activa", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.clip(RoundedCornerShape(50)).background(Blue).padding(horizontal = 7.dp, vertical = 1.dp),
                        )
                    }
                    Spacer(Modifier.height(3.dp))
                    Text(desc, color = Z300, fontSize = 11.sp, lineHeight = 14.sp)
                }
            }
        }
    }
}

// ----- Salud y sensores -----
@Composable
fun SettingsHealth(os: Os, now: LocalDateTime) {
    Screen(os, now, "Salud y sensores", V.SETTINGS) {
        item { ToggleRow("Pulso continuo", "Medición mientras miras el reloj", os.continuousHr, Icons.Filled.Favorite, Rose) { os.toggle("hr") } }
        item { ToggleRow("Aviso de sedentarismo", "Recordar moverse cada hora", os.sedentary, Icons.AutoMirrored.Filled.DirectionsWalk, Amber) { os.toggle("sedentary") } }
        item {
            Stepper(
                Icons.Filled.MonitorHeart, Amber400, "Objetivo diario", "%,d".format(os.stepGoal),
                (os.steps.toFloat() / os.stepGoal), Amber400,
                onMinus = { os.setGoal(os.stepGoal - 500) }, onPlus = { os.setGoal(os.stepGoal + 500) },
            )
        }
    }
}

// ----- Batería -----
@Composable
fun SettingsBattery(os: Os, now: LocalDateTime) {
    val est = Math.round(os.battery * if (os.powerSave) 0.45 else 0.28)
    Screen(os, now, "Batería", V.SETTINGS) {
        item {
            CardBox {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("${os.battery}%", color = if (os.powerSave) Emerald400 else Color.White, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                    Text(if (os.charging) "Cargando" else "Autonomía aprox.: ~$est horas", color = Z400, fontSize = 10.sp)
                    Spacer(Modifier.height(8.dp))
                    Box(Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(50)).background(Z800)) {
                        Box(Modifier.fillMaxWidth(os.battery / 100f).height(7.dp).clip(RoundedCornerShape(50)).background(if (os.powerSave) Emerald else Blue))
                    }
                }
            }
        }
        item {
            ToggleRow("Ahorro de energía", "Atenúa la pantalla, apaga la siempre activa y limita el fondo", os.powerSave, Icons.Filled.BatteryChargingFull, Emerald) {
                os.toggle("power")
            }
        }
    }
}

// ----- Sistema -----
@Composable
fun SettingsSystem(os: Os, now: LocalDateTime) {
    val c = os.context
    val storage = remember { Sys.storage() }
    val version = remember { runCatching { c.packageManager.getPackageInfo(c.packageName, 0).versionName }.getOrNull() ?: "" }
    Screen(os, now, "Sistema", V.SETTINGS) {
        item {
            CardBox {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    InfoRow("Modelo", Build.MODEL ?: "Reloj")
                    InfoRow("Sistema", "Pulso OS $version")
                    InfoRow("Android", Build.VERSION.RELEASE ?: "", mono = true)
                    InfoRow("Almacenamiento", "%.1f / %.0f GB".format(storage.first, storage.second), mono = true)
                }
            }
        }
        item {
            CardBox(onClick = { os.feedback(); Sys.open(c, android.provider.Settings.ACTION_SETTINGS) }) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Settings, null, tint = Z300, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Ajustes del reloj", color = Z200, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        item {
            CardBox(onClick = { os.feedback(); os.booting = true }) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.RestartAlt, null, tint = Blue400, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Reiniciar Pulso OS", color = Blue400, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        item {
            CardBox(
                border = Color(0xFF9F1239).copy(alpha = 0.6f),
                bg = Brush.linearGradient(listOf(Color(0xFF4C0519).copy(alpha = 0.5f), Color(0xFF4C0519).copy(alpha = 0.5f))),
                onClick = { os.feedback("toggle"); os.reset(); os.booting = true },
            ) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.DeleteForever, null, tint = Rose400, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Restaurar ajustes", color = Rose400, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

@Composable
private fun InfoRow(k: String, v: String, mono: Boolean = false) {
    Row {
        Text(k, color = Z400, fontSize = 11.sp, modifier = Modifier.weight(1f))
        Text(v, color = Z200, fontSize = 11.sp, fontWeight = FontWeight.Medium, fontFamily = if (mono) FontFamily.Monospace else null, maxLines = 1)
    }
}

// ===== Ritmo cardíaco =====
@Composable
fun HeartApp(os: Os, now: LocalDateTime, d: Dp) {
    Screen(os, now, "Ritmo cardíaco", V.MENU) {
        item {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.size(d * 0.3f).clip(CircleShape).background(Rose.copy(alpha = 0.15f)), contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.Favorite, null, tint = Rose, modifier = Modifier.size(d * 0.17f).beating())
                }
                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(if (os.heartRate > 0) "${os.heartRate}" else "--", color = Color.White, fontSize = fs(d, 0.19f), fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                    Spacer(Modifier.width(4.dp))
                    Text("BPM", color = Z400, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 6.dp))
                }
                Text(
                    when {
                        os.measuring -> "Midiendo… no muevas el brazo"
                        os.continuousHr -> "Monitoreo continuo activado"
                        else -> "Sensor en modo manual"
                    },
                    color = Z400, fontSize = 11.sp, textAlign = TextAlign.Center,
                )
            }
        }
        item {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                Text(
                    if (os.measuring) "Midiendo…" else "Medir ahora",
                    color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clip(RoundedCornerShape(50)).background(if (os.measuring) Z700 else Rose600)
                        .clickable(enabled = !os.measuring) { os.feedback("toggle"); os.toast("Midiendo pulso…", Rose400); os.onMeasure() }
                        .padding(horizontal = 18.dp, vertical = 8.dp),
                )
            }
        }
    }
}

// ===== Actividad =====
@Composable
fun ActivityApp(os: Os, now: LocalDateTime) {
    val pct = ((os.steps.toFloat() / os.stepGoal) * 100).toInt().coerceIn(0, 100)
    val kcal = Math.round(os.steps * 0.042)
    Screen(os, now, "Actividad", V.MENU) {
        item {
            CardBox {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("PASOS HOY", color = Amber400, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
                    Text("%,d".format(os.steps), color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
                    Text("Meta: %,d (%d%%)".format(os.stepGoal, pct), color = Z400, fontSize = 10.sp)
                    Spacer(Modifier.height(7.dp))
                    Box(Modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(50)).background(Z800)) {
                        Box(Modifier.fillMaxWidth(pct / 100f).height(7.dp).clip(RoundedCornerShape(50)).background(Amber400))
                    }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Stat(Icons.Filled.LocalFireDepartment, "Calorías", "$kcal kcal", Rose400, Modifier.weight(1f))
                Stat(Icons.Filled.Straighten, "Distancia", "%.2f km".format(os.steps * 0.00075), Blue400, Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun Stat(icon: ImageVector, label: String, value: String, color: Color, modifier: Modifier) {
    Column(
        modifier.clip(RoundedCornerShape(16.dp)).background(Z900).border(1.dp, Z800, RoundedCornerShape(16.dp)).padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(icon, null, tint = color, modifier = Modifier.size(14.dp))
        Text(label, color = Z400, fontSize = 10.sp)
        Text(value, color = color, fontSize = 13.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, maxLines = 1)
    }
}

// ===== Notificaciones (deslizar a la derecha en la esfera) =====
@Composable
fun NotifScreen(os: Os, now: LocalDateTime) {
    Screen(os, now, "Notificaciones", V.FACE) {
        if (!os.notifAccess) {
            item { MenuRow(Icons.Filled.Notifications, grad(Amber, Color(0xFFEA580C)), Color.White, "Permitir acceso", "Para ver aquí las notificaciones") { os.askNotifications() } }
            if (os.notifHelp) item {
                CardBox {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Este reloj no muestra el permiso", color = Amber400, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        Text("Wear OS lo esconde en muchos relojes. Dalo una sola vez desde la computadora (depuración ADB):", color = Z300, fontSize = 10.sp, lineHeight = 13.sp)
                        Text(MediaListener.adb(os.context), color = Blue400, fontSize = 9.sp, fontFamily = FontFamily.Monospace, lineHeight = 12.sp)
                        Text("Después vuelve a abrir Pulso OS.", color = Z400, fontSize = 10.sp)
                    }
                }
            }
        } else if (os.notifications.isEmpty()) item {
            Text("No hay notificaciones", color = Z500, fontSize = 12.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 18.dp))
        } else {
            items(os.notifications, key = { it.key }) { n ->
                CardBox(onClick = { os.openNotif(n) }) {
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(7.dp).clip(CircleShape).background(Blue400))
                            Spacer(Modifier.width(5.dp))
                            Text(n.app, color = Z400, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.weight(1f))
                            Text(agoText(n.time), color = Z500, fontSize = 9.sp)
                        }
                        if (n.title.isNotEmpty()) Text(n.title, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                        if (n.text.isNotEmpty()) Text(n.text, color = Z300, fontSize = 11.sp, maxLines = 3, lineHeight = 14.sp)
                    }
                }
            }
            item {
                CardBox(onClick = { os.clearNotifications() }) {
                    Text("Borrar todo", color = Rose400, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                }
            }
        }
    }
}

private fun agoText(t: Long): String {
    val m = (System.currentTimeMillis() - t) / 60000
    return when { m < 1 -> "Ahora"; m < 60 -> "Hace ${m}m"; m < 1440 -> "Hace ${m / 60}h"; else -> "Hace ${m / 1440}d" }
}
