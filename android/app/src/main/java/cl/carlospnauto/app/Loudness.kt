package cl.carlospnauto.app

import android.content.Context
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlin.math.log10
import kotlin.math.pow

/**
 * Volumen parejo entre canciones: mide qué tan fuerte suena cada canción (los primeros ~45 s,
 * sin contar silencios) y calcula cuánto subirla o bajarla para que todas suenen parecido.
 * La medida queda guardada en el teléfono (cada canción se mide una sola vez).
 */
object Loudness {
    private const val TAG = "Loudness"
    private const val PREFS = "cpn-loudness"
    /** Nivel al que se llevan todas (dBFS RMS, ≈ −13 LUFS): las muy fuertes bajan poco */
    private const val TARGET_DB = -11f
    private const val MAX_CUT_DB = 6f
    private const val MAX_BOOST_DB = 6f

    private val exec = Executors.newSingleThreadExecutor { r -> Thread(r, "cpn-loudness").apply { priority = Thread.MIN_PRIORITY } }
    private val main = Handler(Looper.getMainLooper())
    private val mem = ConcurrentHashMap<String, Float>()
    private val pending: MutableSet<String> = ConcurrentHashMap.newKeySet()

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** Medida guardada (dBFS) o null si aún no se midió */
    fun measured(c: Context, key: String): Float? {
        mem[key]?.let { return it }
        val v = prefs(c).getFloat(key, Float.NaN)
        return if (v.isNaN()) null else v.also { mem[key] = it }
    }

    /** Cuánto ajustar (dB) una canción medida: negativo baja, positivo sube */
    fun gainFor(db: Float): Float = (TARGET_DB - db).coerceIn(-MAX_CUT_DB, MAX_BOOST_DB)

    /** Mide (en segundo plano, una vez) y avisa en el hilo principal */
    fun request(c: Context, key: String, src: String, done: (Float) -> Unit) {
        measured(c, key)?.let { db -> main.post { done(db) }; return }
        if (!pending.add(key)) return
        val app = c.applicationContext
        exec.execute {
            try {
                val db = runCatching { measure(src) }.onFailure { Log.w(TAG, "No se pudo medir $key: ${it.message}") }.getOrNull()
                if (db != null) {
                    mem[key] = db
                    // Solo las últimas ~600 canciones (el archivo no crece sin fin)
                    val p = prefs(app)
                    if (p.all.size > 600) p.edit().clear().apply()
                    p.edit().putFloat(key, db).apply()
                    Log.i(TAG, "$key: ${"%.1f".format(db)} dBFS → ${"%.1f".format(gainFor(db))} dB")
                    main.post { done(db) }
                }
            } finally {
                pending.remove(key)
            }
        }
    }

    private const val HEAD_MAX = 1_536 * 1024

    /** Los primeros ~1,5 MB de la canción (o menos si es más corta), con tiempo límite */
    private fun fetchHead(src: String): ByteArray? {
        val c = (java.net.URL(src).openConnection() as java.net.HttpURLConnection).apply {
            setRequestProperty("Range", "bytes=0-${HEAD_MAX - 1}")
            connectTimeout = 8000
            readTimeout = 8000
        }
        try {
            if (c.responseCode != 200 && c.responseCode != 206) return null
            val out = java.io.ByteArrayOutputStream()
            val buf = ByteArray(32 * 1024)
            val started = System.currentTimeMillis()
            c.inputStream.use { inp ->
                while (out.size() < HEAD_MAX && System.currentTimeMillis() - started < 15000) {
                    val n = inp.read(buf, 0, minOf(buf.size, HEAD_MAX - out.size()))
                    if (n < 0) break
                    out.write(buf, 0, n)
                }
            }
            return if (out.size() > 64 * 1024) out.toByteArray() else null
        } catch (e: Exception) {
            return null
        } finally {
            runCatching { c.disconnect() }
        }
    }

    /** Nivel (dBFS RMS) de los primeros ~45 s, con «compuerta» como la medida LUFS: los silencios
     *  y las partes muy suaves no bajan el promedio */
    private fun measure(src: String): Float? {
        val ex = MediaExtractor()
        var codec: MediaCodec? = null
        try {
            // Solo el comienzo (lo que hace falta para 45 s): antes se le daba la dirección al lector
            // de Android, que por su cuenta bajaba muchos MB por adelantado. Con un video de una hora
            // se quedaba descargando y le quitaba internet a la canción siguiente (tardaba en sonar)
            val head = fetchHead(src) ?: return null
            ex.setDataSource(object : android.media.MediaDataSource() {
                override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
                    if (position >= head.size) return -1
                    val n = minOf(size.toLong(), head.size - position).toInt()
                    System.arraycopy(head, position.toInt(), buffer, offset, n)
                    return n
                }
                override fun getSize(): Long = head.size.toLong()
                override fun close() {}
            })
            val track = (0 until ex.trackCount).firstOrNull { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true } ?: return null
            ex.selectTrack(track)
            val fmt = ex.getTrackFormat(track)
            val mime = fmt.getString(MediaFormat.KEY_MIME) ?: return null
            val dec = MediaCodec.createDecoderByType(mime)
            codec = dec
            dec.configure(fmt, null, null, 0)
            dec.start()
            var rate = fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            var channels = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            var isFloat = false
            val blockFrames = { (rate * 0.4).toInt().coerceAtLeast(1) }
            val blocks = ArrayList<Double>()
            var acc = 0.0
            var accFrames = 0
            var frames = 0L
            val maxFrames = { rate * 45L }
            val info = MediaCodec.BufferInfo()
            var inputDone = false
            val started = System.currentTimeMillis()
            while (frames < maxFrames() && System.currentTimeMillis() - started < 8000) {
                if (!inputDone) {
                    val i = dec.dequeueInputBuffer(5000)
                    if (i >= 0) {
                        val buf = dec.getInputBuffer(i) ?: continue
                        val n = ex.readSampleData(buf, 0)
                        if (n < 0) {
                            dec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            inputDone = true
                        } else {
                            dec.queueInputBuffer(i, 0, n, ex.sampleTime, 0)
                            ex.advance()
                        }
                    }
                }
                val o = dec.dequeueOutputBuffer(info, 5000)
                if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    val of = dec.outputFormat
                    rate = of.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                    channels = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                    isFloat = of.containsKey(MediaFormat.KEY_PCM_ENCODING) && of.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
                    continue
                }
                if (o < 0) continue
                val out = dec.getOutputBuffer(o)
                if (out != null && info.size > 0) {
                    out.position(info.offset)
                    out.limit(info.offset + info.size)
                    val ord = out.order(ByteOrder.nativeOrder())
                    val ch = channels.coerceAtLeast(1)
                    if (isFloat) {
                        val fb = ord.asFloatBuffer()
                        while (fb.remaining() >= ch) {
                            var s = 0.0
                            for (k in 0 until ch) { val v = fb.get().toDouble(); s += v * v }
                            acc += s / ch
                            if (++accFrames >= blockFrames()) { blocks.add(acc / accFrames); acc = 0.0; accFrames = 0 }
                            frames++
                        }
                    } else {
                        val sb = ord.asShortBuffer()
                        while (sb.remaining() >= ch) {
                            var s = 0.0
                            for (k in 0 until ch) { val v = sb.get() / 32768.0; s += v * v }
                            acc += s / ch
                            if (++accFrames >= blockFrames()) { blocks.add(acc / accFrames); acc = 0.0; accFrames = 0 }
                            frames++
                        }
                    }
                }
                dec.releaseOutputBuffer(o, false)
                if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
            }
            // Menos de 5 s útiles: no se sabe (mejor no tocar el volumen)
            if (blocks.size < 12) return null
            fun db(ms: Double) = (10 * log10(ms.coerceAtLeast(1e-12))).toFloat()
            // Compuerta absoluta (−60 dBFS) y relativa (10 dB bajo el promedio)
            val loud = blocks.filter { db(it) > -60f }
            if (loud.isEmpty()) return null
            val mean = loud.average()
            val gate = 10.0.pow((db(mean) - 10f) / 10.0)
            val kept = loud.filter { it >= gate }
            return db((if (kept.isEmpty()) loud else kept).average())
        } finally {
            runCatching { codec?.stop() }
            runCatching { codec?.release() }
            runCatching { ex.release() }
        }
    }
}
