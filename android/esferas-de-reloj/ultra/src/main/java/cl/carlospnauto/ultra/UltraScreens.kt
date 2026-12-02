package cl.carlospnauto.ultra

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.Sensor
import android.hardware.SensorManager
import android.os.BatteryManager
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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.AirplanemodeActive
import androidx.compose.material.icons.filled.Apps
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.Bluetooth
import androidx.compose.material.icons.filled.BrightnessAuto
import androidx.compose.material.icons.filled.Contactless
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.DeleteForever
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FlashlightOn
import androidx.compose.material.icons.filled.Layers
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.MonitorHeart
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Radio
import androidx.compose.material.icons.filled.RestartAlt
import androidx.compose.material.icons.filled.SatelliteAlt
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.TouchApp
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.WbSunny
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// ===== Control rápido =====
@Composable
fun QuickPanel(u: Ultra) {
    class T(val label: String, val icon: ImageVector, val on: Boolean, val color: Color, val action: () -> Unit)
    val tiles = listOf(
        T("Pantalla FSTN", Icons.Filled.Layers, u.fstn, Amber600) { u.fstn = true; u.feedback("toggle") },
        T("Wi-Fi", Icons.Filled.Wifi, u.wifi && !u.airplane, Cyan600) { u.toggle("wifi") },
        T("Bluetooth", Icons.Filled.Bluetooth, u.bluetooth && !u.airplane, Blue600) { u.toggle("bluetooth") },
        T("No molestar", Icons.Filled.DarkMode, u.dnd, Purple600) { u.toggle("dnd") },
        T("Modo avión", Icons.Filled.AirplanemodeActive, u.airplane, Amber600) { u.toggle("airplane") },
        T("Linterna", Icons.Filled.FlashlightOn, false, Color.White) { u.navigate(U.FLASH) },
        T("Ahorro", Icons.Filled.BatteryChargingFull, u.powerSave, Emerald600) { u.toggle("power") },
        T("Aplicaciones", Icons.Filled.Apps, false, Cyan600) { u.navigate(U.APPS) },
        T("Avisos (${u.notifications.size})", Icons.Filled.NotificationsActive, u.notifications.isNotEmpty(), Amber600) { u.navigate(U.NOTIF) },
        T("Configuración", Icons.Filled.Settings, false, Cyan600) { u.navigate(U.CFG) },
        T("Brújula", Icons.Filled.Explore, false, Cyan600) { u.home(); u.selectModule(3) },
    )
    Screen(u, "Control rápido") {
        tiles.chunked(2).forEach { pair ->
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    pair.forEach { t ->
                        Column(
                            Modifier.weight(1f).clip(RoundedCornerShape(18.dp)).background(if (t.on) t.color else S900)
                                .border(1.dp, if (t.on) t.color else S800, RoundedCornerShape(18.dp))
                                .clickable(onClick = t.action).padding(vertical = 9.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Icon(t.icon, null, tint = if (t.on) Color.White else S300, modifier = Modifier.size(19.dp))
                            Spacer(Modifier.height(3.dp))
                            Text(t.label, color = if (t.on) Color.White else S300, fontSize = (10.5f * u.k).sp, fontWeight = FontWeight.Medium, maxLines = 1)
                        }
                    }
                }
            }
        }
        item {
            Stepper(
                u, "Brillo", if (u.autoBrightness) "Auto" else "${u.brightness}%", Amber400, u.brightness / 100f, Amber400,
                onMinus = { u.changeBrightness(u.brightness - 10) }, onPlus = { u.changeBrightness(u.brightness + 10) },
            )
        }
    }
}

// ===== Aplicaciones =====
@Composable
fun AppsScreen(u: Ultra) {
    val c = u.context
    var apps by remember { mutableStateOf<List<AppEntry>?>(null) }
    LaunchedEffect(Unit) { apps = withContext(Dispatchers.Default) { Apps.load(c) } }
    Screen(u, "Aplicaciones") {
        if (Apps.installed(c, Apps.MUSIC)) item {
            NavRow(u, Icons.Filled.MusicNote, Color(0xFFF472B6), "PulsoMusic", "Música, radios y videos") { u.feedback(); Apps.open(c, Apps.MUSIC) }
        }
        if (Apps.installed(c, Apps.MEDIA)) item {
            NavRow(u, Icons.Filled.Radio, Sky300, "PulsoMedia", "Películas, series y música") { u.feedback(); Apps.open(c, Apps.MEDIA) }
        }
        val list = apps
        if (list == null) item { Text("Cargando…", color = S400, fontSize = 12.sp) }
        else items(list, key = { it.pkg + "/" + it.cls }) { a ->
            Card(onClick = { u.feedback(); if (!Apps.launch(c, a)) u.toast("No se pudo abrir", Rose400) }) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val icon = a.icon
                    if (icon != null) Image(icon, null, Modifier.size(30.dp).clip(CircleShape))
                    else Box(Modifier.size(30.dp).clip(CircleShape).background(S800))
                    Spacer(Modifier.width(9.dp))
                    Text(a.label, color = Color.White, fontSize = (12.5f * u.k).sp, fontWeight = FontWeight.Medium, maxLines = 1)
                }
            }
        }
    }
}

// ===== Configuración =====
@Composable
fun CfgMain(u: Ultra) {
    Screen(u, "Configuración") {
        item { NavRow(u, Icons.Filled.Apps, Cyan400, "Aplicaciones", "PulsoMusic, PulsoMedia y más") { u.navigate(U.APPS) } }
        item { NavRow(u, Icons.Filled.NotificationsActive, Amber400, "Notificaciones", if (u.notifAccess) "${u.notifications.size} sin leer" else "Toca para permitir") { u.navigate(U.NOTIF) } }
        item {
            NavRow(u, Icons.Filled.WbSunny, Amber400, "Pantalla y esfera", "${if (u.autoBrightness) "Brillo auto" else "Brillo ${u.brightness}%"} • ${FACE_NAMES[u.face]}") { u.navigate(U.DISPLAY) }
        }
        item { NavRow(u, Icons.Filled.Wifi, Cyan400, "Red y conectividad", if (u.airplane) "Modo avión activo" else "Wi-Fi • BT • GPS") { u.navigate(U.NET) } }
        item {
            NavRow(u, Icons.AutoMirrored.Filled.VolumeUp, Purple400, "Sonido, vibración y botón", "Vol ${u.volume}% • Vib ${u.vibration}") { u.navigate(U.SOUND) }
        }
        item { NavRow(u, Icons.Filled.MonitorHeart, Rose400, "Salud y sensores", if (u.continuousHr) "Pulso continuo • alerta ${if (u.highHrAlert) "ON" else "OFF"}" else "Pulso manual") { u.navigate(U.HEALTH) } }
        item { NavRow(u, Icons.Filled.BatteryChargingFull, Emerald400, "Batería y energía", "${u.battery}% • ${if (u.powerSave) "Ahorro" else "Normal"}") { u.navigate(U.BATTERY) } }
        item { NavRow(u, Icons.Filled.Memory, S300, "Sistema e información", "Pulso Ultra • Diagnóstico") { u.navigate(U.SYSTEM) } }
    }
}

// ----- Pantalla y esfera -----
@Composable
fun CfgDisplay(u: Ultra) {
    Screen(u, "Pantalla y esfera") {
        item { ToggleItem(u, "Brillo automático", "Según la luz del lugar", u.autoBrightness, Icons.Filled.BrightnessAuto, Amber500) { u.changeAutoBrightness(!u.autoBrightness) } }
        item {
            Stepper(
                u, "Brillo de pantalla", "${u.brightness}%", Amber400, u.brightness / 100f, Cyan400,
                note = if (u.powerSave) "Máximo 45% con ahorro de energía" else null,
                onMinus = { u.changeBrightness(u.brightness - 5) }, onPlus = { u.changeBrightness(u.brightness + 5) },
            )
        }
        item {
            Choices(u, "Estilo de carátula", S200, FACE_NAMES.map { it.key to it.value }, u.face, Cyan500, S950, 2) { u.changeFace(it) }
        }
        item { Text("ESFERAS INSTALADAS", color = S500, fontSize = 10.sp, fontFamily = FontFamily.Monospace, modifier = Modifier.padding(top = 4.dp)) }
        val current = Wall.current(u.context)
        Wall.installed(u.context).forEach { f ->
            item {
                val active = u.face == Wall.FACE && current?.packageName == f.pkg && current.className == f.cls
                Card(border = if (active) Cyan500 else S800, onClick = {
                    u.changeFace(Wall.FACE)
                    if (!Wall.set(u.context, f)) u.toast("Elígela en la app del teléfono", Amber400)
                    u.home()
                }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(f.label, color = Color.White, fontSize = (12.5f * u.k).sp, fontWeight = FontWeight.SemiBold, maxLines = 1, modifier = Modifier.weight(1f))
                        if (f.ours) Text("TIENDA", color = Amber400, fontSize = 9.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                        if (active) Text(" ✓", color = Cyan400, fontSize = 12.sp)
                    }
                }
            }
        }
        item {
            Choices(u, "Suspensión automática", S200, listOf("15" to "15s", "30" to "30s", "60" to "60s"), u.timeout.toString(), Cyan500, S950, 3) { u.changeTimeout(it.toInt()) }
        }
        item {
            Choices(u, "Tamaño de letra", S200, listOf("normal" to "Normal", "grande" to "Grande"), if (u.bigFont) "grande" else "normal", Cyan500, S950, 2) { u.changeFont(it == "grande") }
        }
        item { ToggleItem(u, "Siempre activa", "Reloj tenue en reposo", u.aod, Icons.Filled.Visibility) { u.toggle("aod") } }
        item {
            Choices(
                u, "Bajo consumo muestra", Amber400,
                listOf("hora" to "Hora", "completa" to "Todo", "fstn" to "FSTN"), u.aodStyle, Amber500, S950, 3,
            ) { u.changeAodStyle(it) }
        }
        if (!u.canWrite) item {
            NavRow(u, Icons.Filled.Tune, Amber400, "Permitir ajustes del sistema", "Brillo y suspensión de todo el reloj") { u.askWrite() }
        }
        item {
            ActionButton("Activar pantalla FSTN", Icons.Filled.Layers, Amber300, Amber500.copy(alpha = 0.4f), Amber600.copy(alpha = 0.2f)) {
                u.fstn = true; u.feedback("toggle")
            }
        }
    }
}

// ----- Red y conectividad (Android no deja que otra app los cambie: se abre su ajuste) -----
@Composable
fun CfgNetwork(u: Ultra) {
    Screen(u, "Red y conectividad") {
        item { ToggleItem(u, "Modo avión", "Apaga todas las radios", u.airplane, Icons.Filled.AirplanemodeActive, Amber500) { u.toggle("airplane") } }
        item { ToggleItem(u, "Wi-Fi", if (u.wifi && !u.airplane) "Activado" else "Desactivado", u.wifi && !u.airplane, Icons.Filled.Wifi) { u.toggle("wifi") } }
        item { ToggleItem(u, "Bluetooth", if (u.bluetooth && !u.airplane) "Conectado al teléfono" else "Desactivado", u.bluetooth && !u.airplane, Icons.Filled.Bluetooth, Blue500) { u.toggle("bluetooth") } }
        item { ToggleItem(u, "GPS / ubicación", if (u.gps) "Activada" else "Desactivada", u.gps, Icons.Filled.SatelliteAlt, Emerald500) { u.toggle("gps") } }
        if (u.hasNfc) item { ToggleItem(u, "NFC pagos", if (u.nfc && !u.airplane) "Billetera lista" else "Desactivado", u.nfc && !u.airplane, Icons.Filled.Contactless, Purple500) { u.toggle("nfc") } }
        item { Text("Toca para abrir su ajuste del reloj", color = S500, fontSize = 10.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth()) }
    }
}

// ----- Sonido, vibración y botón -----
@Composable
fun CfgSound(u: Ultra) {
    Screen(u, "Sonido y botón") {
        item {
            Stepper(u, "Volumen", "${u.volume}%", Purple400, u.volume / 100f, Purple500, onMinus = { u.changeVolume(u.volume - 10) }, onPlus = { u.changeVolume(u.volume + 10) })
        }
        item {
            Choices(u, "Intensidad de vibración", S200, listOf("off" to "OFF", "suave" to "SUAVE", "fuerte" to "FUERTE"), u.vibration, Purple600, Color.White, 3) { u.changeVibration(it) }
        }
        item { ToggleItem(u, "No molestar", "Silencia alertas y háptica", u.dnd, Icons.Filled.DarkMode, Purple500) { u.toggle("dnd") } }
        item { ToggleItem(u, "Sonidos al tocar", "Clic en menús y bisel", u.sounds, Icons.Filled.TouchApp, Purple500) { u.toggle("sounds") } }
        item {
            Choices(u, "Acción del botón lateral", Amber400, LEFT_ACTIONS, u.leftAction, Amber500, S950, 2) { u.changeLeftAction(it) }
        }
    }
}

// ----- Salud y sensores -----
@Composable
fun CfgHealth(u: Ultra) {
    Screen(u, "Salud y sensores") {
        item { ToggleItem(u, "Pulso continuo", "Mientras miras el reloj", u.continuousHr, Icons.Filled.Favorite, Rose500) { u.toggle("hr") } }
        item { ToggleItem(u, "Alerta pulso alto", "Avisar si supera 120 BPM", u.highHrAlert, Icons.Filled.NotificationsActive, Rose500) { u.toggle("alerta") } }
        item {
            Stepper(
                u, "Meta de pasos", "%,d".format(u.stepGoal), Cyan400, u.steps.toFloat() / u.stepGoal, Emerald400,
                onMinus = { u.changeGoal(u.stepGoal - 500) }, onPlus = { u.changeGoal(u.stepGoal + 500) },
            )
        }
        item {
            Stepper(
                u, "Sesión (temporizador)", "${u.sessionMin} min", Amber400, u.sessionMin / 120f, Amber400,
                onMinus = { u.changeSession(u.sessionMin - 5) }, onPlus = { u.changeSession(u.sessionMin + 5) },
            )
        }
        item {
            Card {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Brújula y altímetro", color = Color.White, fontSize = (12.5f * u.k).sp, fontWeight = FontWeight.SemiBold)
                        Text(
                            "${if (u.heading >= 0) "${u.heading}° ${direction(u.heading)}" else "—"} • ${u.altitude?.let { "$it m" } ?: "—"}",
                            color = S400, fontSize = 10.sp, fontFamily = FontFamily.Monospace,
                        )
                    }
                    Text(
                        "Calibrar", color = Cyan300, fontSize = 10.sp, fontWeight = FontWeight.Bold,
                        modifier = Modifier.clip(RoundedCornerShape(12.dp)).background(Cyan500.copy(alpha = 0.2f))
                            .border(1.dp, Cyan500.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                            .clickable { u.feedback("toggle"); u.toast(if (u.compassAccuracy >= 3) "Brújula calibrada ✓" else "Mueve el reloj formando un 8") }
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
            }
        }
    }
}

// ----- Batería y energía -----
@Composable
fun CfgBattery(u: Ultra) {
    val c = u.context
    val info = remember(u.battery) { batteryInfo(c) }
    val hours = Math.round(u.battery * if (u.powerSave) 0.6 else 0.36)
    Screen(u, "Batería y energía") {
        item {
            Card {
                Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("${u.battery}%", color = Emerald400, fontSize = 28.sp, fontFamily = Display)
                    Text(if (u.charging) "Cargando" else "Restante aprox.: ~$hours horas", color = S400, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                }
            }
        }
        item { ToggleItem(u, "Ahorro de energía", "Reduce brillo y apaga la siempre activa", u.powerSave, Icons.Filled.BatteryChargingFull, Emerald500) { u.toggle("power") } }
        item {
            Card {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("ESTADO DE LA BATERÍA", color = S400, fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                    InfoRow("Temperatura", info.first)
                    InfoRow("Voltaje", info.second)
                    InfoRow("Salud", info.third)
                }
            }
        }
    }
}

private fun batteryInfo(c: Context): Triple<String, String, String> {
    val i: Intent? = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    val temp = (i?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0) / 10f
    val volt = i?.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0) ?: 0
    val health = when (i?.getIntExtra(BatteryManager.EXTRA_HEALTH, 0)) {
        BatteryManager.BATTERY_HEALTH_GOOD -> "Buena"
        BatteryManager.BATTERY_HEALTH_OVERHEAT -> "Caliente"
        BatteryManager.BATTERY_HEALTH_COLD -> "Fría"
        BatteryManager.BATTERY_HEALTH_DEAD -> "Agotada"
        else -> "—"
    }
    return Triple("%.1f °C".format(temp), "%.2f V".format(volt / 1000f), health)
}

// ----- Sistema -----
@Composable
fun CfgSystem(u: Ultra) {
    val c = u.context
    val storage = remember { Sys.storage() }
    val version = remember { runCatching { c.packageManager.getPackageInfo(c.packageName, 0).versionName }.getOrNull() ?: "" }
    Screen(u, "Sistema") {
        item {
            Card {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    InfoRow("Dispositivo", (Build.MODEL ?: "Reloj").uppercase())
                    InfoRow("Sistema", "PULSO ULTRA $version", Cyan400)
                    InfoRow("Android", Build.VERSION.RELEASE ?: "")
                    InfoRow("Almacenamiento", "%.1f / %.0f GB".format(storage.first, storage.second))
                    Box(Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(50)).background(S800)) {
                        val f = if (storage.second > 0) (storage.first / storage.second).toFloat() else 0f
                        Box(Modifier.fillMaxWidth(f).height(5.dp).background(Cyan400))
                    }
                }
            }
        }
        item {
            ActionButton("Diagnóstico de sensores", Icons.Filled.VerifiedUser, Emerald400) {
                u.feedback("toggle")
                val sm = c.getSystemService(SensorManager::class.java)
                fun has(t: Int) = if (sm?.getDefaultSensor(t) != null) "✓" else "✗"
                u.toast("Pulso ${has(Sensor.TYPE_HEART_RATE)} Pasos ${has(Sensor.TYPE_STEP_COUNTER)} Brújula ${has(Sensor.TYPE_ROTATION_VECTOR)} Barómetro ${has(Sensor.TYPE_PRESSURE)}", Emerald400)
            }
        }
        item { ActionButton("Ajustes del reloj", Icons.Filled.Settings, S300) { u.feedback(); Sys.open(c, android.provider.Settings.ACTION_SETTINGS) } }
        item { ActionButton("Reiniciar Pulso Ultra", Icons.Filled.RestartAlt, Cyan400) { u.feedback(); u.booting = "REINICIANDO SISTEMA..." } }
        item {
            ActionButton("Restablecer ajustes", Icons.Filled.DeleteForever, Rose400, Color(0xFF9F1239).copy(alpha = 0.6f), Color(0xFF4C0519).copy(alpha = 0.6f)) {
                u.feedback("toggle"); u.reset(); u.booting = "RESTAURANDO AJUSTES..."
            }
        }
    }
}

// ===== Notificaciones =====
@Composable
fun NotifScreen(u: Ultra) {
    Screen(u, "Notificaciones") {
        if (!u.notifAccess) {
            item { NavRow(u, Icons.Filled.NotificationsActive, Amber400, "Permitir acceso", "Para ver aquí las notificaciones") { u.askNotifications() } }
            if (u.notifHelp) item {
                Card {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Este reloj no muestra el permiso", color = Amber400, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        Text("Wear OS lo esconde en muchos relojes. Dalo una sola vez desde la computadora (depuración ADB):", color = S300, fontSize = 10.sp, lineHeight = 13.sp)
                        Text(MediaListener.adb(u.context), color = Cyan300, fontSize = 9.sp, fontFamily = FontFamily.Monospace, lineHeight = 12.sp)
                        Text("Después vuelve a abrir Pulso Ultra.", color = S400, fontSize = 10.sp)
                    }
                }
            }
        } else if (u.notifications.isEmpty()) item {
            Text("No hay notificaciones", color = S500, fontSize = 12.sp, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 18.dp))
        } else {
            items(u.notifications, key = { it.key }) { n ->
                Card(onClick = { u.openNotif(n) }) {
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(7.dp).clip(CircleShape).background(Cyan400))
                            Spacer(Modifier.width(5.dp))
                            Text(n.app.uppercase(), color = S400, fontSize = 9.sp, fontFamily = FontFamily.Monospace, maxLines = 1, modifier = Modifier.weight(1f))
                            Text(ago(n.time), color = S500, fontSize = 9.sp)
                        }
                        if (n.title.isNotEmpty()) Text(n.title, color = Color.White, fontSize = (12 * u.k).sp, fontWeight = FontWeight.Bold, maxLines = 1)
                        if (n.text.isNotEmpty()) Text(n.text, color = S300, fontSize = (11 * u.k).sp, maxLines = 3, lineHeight = 14.sp)
                    }
                }
            }
            item { ActionButton("Borrar todo", Icons.Filled.DeleteForever, Rose400) { u.clearNotifications() } }
        }
    }
}

private fun ago(t: Long): String {
    val m = (System.currentTimeMillis() - t) / 60000
    return when { m < 1 -> "Ahora"; m < 60 -> "Hace ${m}m"; m < 1440 -> "Hace ${m / 60}h"; else -> "Hace ${m / 1440}d" }
}
