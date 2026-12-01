package cl.carlospnauto.sistema

import android.Manifest
import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.wear.ambient.AmbientLifecycleObserver
import kotlin.math.roundToInt

/**
 * Pulso OS: pantalla de inicio del reloj. Esfera propia (deportiva, analógica o minimalista), menú de
 * apps, centro de control y la configuración del reloj. Se puede abrir como app o elegir como inicio.
 */
class OsActivity : ComponentActivity() {
    private lateinit var os: Os
    private lateinit var health: Health
    private var visible = false
    private val handler = Handler(Looper.getMainLooper())
    private val poll = object : Runnable {
        override fun run() {
            if (visible && !os.ambient) os.refresh()
            handler.postDelayed(this, 4000)
        }
    }

    private val ambient = object : AmbientLifecycleObserver.AmbientLifecycleCallback {
        override fun onEnterAmbient(ambientDetails: AmbientLifecycleObserver.AmbientDetails) {
            os.ambient = true
            os.preview = false
            os.view = V.FACE
            health.update()
        }

        override fun onUpdateAmbient() {
            os.ambientTick++
        }

        override fun onExitAmbient() {
            os.ambient = false
            os.refresh()
            health.update()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        os = Os(this)
        health = Health(this, os)
        os.onDisplay = { applyBrightness() }
        os.onHealth = { health.update() }
        os.onMeasure = { health.measure() }
        MediaListener.changed = { handler.post { os.loadNotifications() } }
        lifecycle.addObserver(AmbientLifecycleObserver(this, ambient))
        os.refresh()
        applyBrightness()
        askPermissions()
        Sedentary.schedule(this, os.sedentary)
        setContent { OsRoot(os) }
    }

    override fun onResume() {
        super.onResume()
        visible = true
        health.visible = true
        os.refresh()
        applyBrightness()
        health.update()
        os.loadNotifications()
        handler.removeCallbacks(poll)
        handler.postDelayed(poll, 4000)
    }

    override fun onPause() {
        super.onPause()
        visible = false
        health.visible = false
        health.update()
        handler.removeCallbacks(poll)
    }

    override fun onDestroy() {
        health.stop()
        super.onDestroy()
    }

    /** Botón de la corona cuando Pulso OS es el inicio: en la esfera abre el menú; en otra pantalla vuelve */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (os.preview) { os.preview = false; return }
        if (!visible) { os.view = V.FACE; return }
        if (intent.hasCategory(Intent.CATEGORY_HOME)) os.navigate(if (os.view == V.FACE) V.MENU else V.FACE)
    }

    /** Botón lateral (si el reloj lo tiene libre): centro de control */
    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_STEM_1 || keyCode == KeyEvent.KEYCODE_STEM_2 || keyCode == KeyEvent.KEYCODE_STEM_3) {
            if (os.preview) os.preview = false
            else os.navigate(if (os.view == V.QUICK) V.FACE else V.QUICK)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun applyBrightness() {
        val eff = if (os.powerSave) minOf(os.brightness, 45) else os.brightness
        window.attributes = window.attributes.apply {
            screenBrightness = if (os.autoBrightness && !os.powerSave) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else eff / 100f
        }
    }

    private fun askPermissions() {
        val want = mutableListOf(Manifest.permission.BODY_SENSORS, Manifest.permission.ACTIVITY_RECOGNITION)
        if (Build.VERSION.SDK_INT >= 33) want += Manifest.permission.POST_NOTIFICATIONS
        val missing = want.filter { !Sys.granted(this, it) }
        if (missing.isNotEmpty()) requestPermissions(missing.toTypedArray(), 1)
    }

    @Deprecated("Deprecated in Java")
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        health.update()
    }
}

/** Ritmo cardíaco y pasos de los sensores del reloj */
class Health(private val ctx: Context, private val os: Os) : SensorEventListener {
    private val sm = ctx.getSystemService(SensorManager::class.java)
    private val hrSensor = sm?.getDefaultSensor(Sensor.TYPE_HEART_RATE)
    private val stepSensor = sm?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
    private var hrOn = false
    private var stepsOn = false
    var visible = false
    private val handler = Handler(Looper.getMainLooper())
    private val endMeasure = Runnable {
        os.measuring = false
        update()
    }

    val hasHeart get() = hrSensor != null

    fun measure() {
        if (!Sys.granted(ctx, Manifest.permission.BODY_SENSORS) || hrSensor == null) {
            os.toast(if (hrSensor == null) "Este reloj no tiene sensor de pulso" else "Permite los sensores a Pulso OS", Rose400)
            return
        }
        os.measuring = true
        handler.removeCallbacks(endMeasure)
        handler.postDelayed(endMeasure, 20000)
        update()
    }

    fun update() {
        val manager = sm ?: return
        val wantHr = hrSensor != null && Sys.granted(ctx, Manifest.permission.BODY_SENSORS) &&
            visible && !os.ambient && (os.continuousHr || os.measuring)
        if (wantHr != hrOn) {
            if (wantHr) manager.registerListener(this, hrSensor, SensorManager.SENSOR_DELAY_NORMAL)
            else manager.unregisterListener(this, hrSensor)
            hrOn = wantHr
        }
        // El contador de pasos casi no gasta: queda escuchando mientras Pulso OS esté abierto
        if (!stepsOn && stepSensor != null && Sys.granted(ctx, Manifest.permission.ACTIVITY_RECOGNITION)) {
            manager.registerListener(this, stepSensor, SensorManager.SENSOR_DELAY_NORMAL)
            stepsOn = true
        }
    }

    fun stop() {
        sm?.unregisterListener(this)
        hrOn = false
        stepsOn = false
    }

    override fun onSensorChanged(e: SensorEvent) {
        when (e.sensor.type) {
            Sensor.TYPE_HEART_RATE -> {
                val v = e.values[0].roundToInt()
                if (v in 30..230) {
                    os.heart(v)
                    if (os.measuring) {
                        handler.removeCallbacks(endMeasure)
                        handler.postDelayed(endMeasure, 4000)
                    }
                }
            }
            Sensor.TYPE_STEP_COUNTER -> os.stepCounter(e.values[0].toLong())
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
}
