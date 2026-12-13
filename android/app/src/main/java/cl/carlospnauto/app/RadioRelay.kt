package cl.carlospnauto.app

import android.os.SystemClock
import android.util.Base64
import android.util.Log
import fi.iki.elonen.NanoHTTPD
import okhttp3.Request
import org.json.JSONObject
import java.io.InputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * Radios en vivo por el reproductor del teléfono (todas, también las «http://» que la web no puede
 * tocar). El teléfono se conecta a la emisora y va guardando lo que llega (los últimos ~10 minutos)
 * en la memoria; el reproductor lo toca desde aquí (127.0.0.1/r/…). Así:
 * - Al dar play suena al instante (ya hay unos segundos guardados si la conexión estaba lista).
 * - En pausa se sigue guardando: al volver a dar play sigue donde quedó (no se pierde lo que sonaba).
 * - Se puede retroceder (hasta lo guardado) y volver al vivo.
 * - Si se corta la señal, sigue sonando lo guardado mientras se reconecta sola.
 * - Lee el nombre de la canción que manda la emisora (metadatos ICY «StreamTitle»), al segundo que
 *   suena (también retrocedido).
 */
object RadioRelay {
    private const val TAG = "RadioRelay"
    private const val UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36"
    /** Minutos que se guardan */
    private const val KEEP_SECONDS = 600
    private const val MIN_CAP = 1 shl 20
    private const val MAX_CAP = 16 shl 20
    /** Lo guardado con que parte al dar play en vivo (arranque al instante) */
    private const val BURST_SECONDS = 2
    /** Al reconectar: cuánto se junta antes de comparar con lo guardado, y el pedazo que debe calzar */
    private const val SYNC_BYTES = 48 * 1024
    private const val NEEDLE_BYTES = 4096
    /** Hasta cuántos segundos atrás se busca lo repetido */
    private const val OVERLAP_SECONDS = 90

    private val sessions = ConcurrentHashMap<String, Session>()

    private val client by lazy {
        OkDownloader.instance.client.newBuilder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .build()
    }

    /** Dirección del teléfono de una emisora: /r/<emisora en base64> */
    fun pathFor(url: String): String =
        "/r/" + Base64.encodeToString(url.toByteArray(), Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)

    fun urlOf(path: String): String? {
        val code = path.removePrefix("/r/").substringBefore('?').substringBefore('/')
        if (code.isEmpty()) return null
        return runCatching { String(Base64.decode(code, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)) }
            .getOrNull()?.takeIf { it.startsWith("http://") || it.startsWith("https://") }
    }

    private fun session(url: String): Session {
        sessions[url]?.takeIf { it.alive }?.let { return it }
        // Solo una emisora a la vez gastando datos (más una que se esté dejando lista)
        if (sessions.size >= 2) sessions.values.filter { it.readers == 0 }.sortedBy { it.lastUse }.firstOrNull()?.stop()
        val s = Session(url)
        sessions[url] = s
        s.start()
        return s
    }

    /** Deja lista la conexión (al tocar una emisora, o con la radio en la barra al abrir la app) */
    /**
     * Empieza una canción: las emisoras que nadie escucha se sueltan ya (antes seguían bajando 3 min
     * y le quitaban conexión a la canción que se quería escuchar)
     */
    fun releaseUnused() {
        sessions.values.filter { it.readers == 0 }.forEach { it.stop() }
    }

    fun warm(url: String) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) return
        session(url).touch()
    }

    /**
     * Respuesta para el reproductor: el audio desde [back] segundos atrás del vivo (0 = vivo).
     * [from] > 0: el reproductor vuelve a pedirla «desde el byte [from]» (se demoró la señal y se le acabó la
     * espera): sigue justo donde quedó. Antes partía de nuevo unos segundos atrás (se repetían en
     * bucle) y respondía «200», con lo que el reproductor se saltaba todo lo ya escuchado (se callaba).
     */
    fun serve(url: String, back: Int, from: Long = 0L): NanoHTTPD.Response {
        val s = session(url)
        s.touch()
        s.awaitData(8000)
        if (s.total == 0L) {
            return NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.SERVICE_UNAVAILABLE, "text/plain", s.error.ifEmpty { "sin señal" })
        }
        // Al seguir se responde «206»: el reproductor toma lo que llega como la continuación (sin saltar nada)
        val status = if (from > 0) NanoHTTPD.Response.Status.PARTIAL_CONTENT else NanoHTTPD.Response.Status.OK
        val r = NanoHTTPD.newChunkedResponse(status, s.mime, if (from > 0) s.resumeReader(from) else s.reader(back))
        r.addHeader("Cache-Control", "no-store")
        return r
    }

    /** Lo que suena en la emisora para el reproductor ([aheadMs]: lo que el reproductor tiene cargado y aún no suena) */
    fun info(url: String, aheadMs: Long): JSONObject? = sessions[url]?.info(aheadMs)

    /** Ya no se usa esta emisora (cambió a otra cosa): se suelta al rato */
    fun release(url: String) {
        sessions[url]?.lastUse = SystemClock.elapsedRealtime()
    }

    // ================================================================================================

    private class Session(val url: String) {
        @Volatile var alive = true
        @Volatile var mime = "audio/mpeg"
        @Volatile var error = ""
        @Volatile var lastUse = SystemClock.elapsedRealtime()
        @Volatile var readers = 0
        @Volatile private var lastRead = SystemClock.elapsedRealtime()

        private val lock = java.lang.Object()
        private var ring = ByteArray(0)
        private var cap = 0
        /** Bytes recibidos desde que empezó (posición absoluta) */
        @Volatile var total = 0L
            private set
        /** Bytes por segundo: lo que dice la emisora y, con el tiempo, lo medido */
        @Volatile private var bps = 16000.0
        private var headerBps = 0.0
        private var measureFrom = 0L
        private var measureAt = 0L
        /** Títulos de canción por posición */
        private val titles = ArrayList<Pair<Long, String>>()
        /** El lector más reciente (el reproductor) */
        @Volatile private var active: Reader? = null
        /** Posición guardada que corresponde al byte 0 de lo que pidió el reproductor (para seguir en el byte N) */
        @Volatile private var base = -1L

        fun touch() {
            lastUse = SystemClock.elapsedRealtime()
        }

        fun start() {
            Thread({ run() }, "radio").apply { isDaemon = true }.start()
        }

        fun stop() {
            alive = false
            synchronized(lock) { lock.notifyAll() }
            sessions.remove(url, this)
        }

        fun awaitData(ms: Long) {
            val until = SystemClock.elapsedRealtime() + ms
            synchronized(lock) {
                while (alive && total == 0L && SystemClock.elapsedRealtime() < until) lock.wait(200)
            }
        }

        private fun idle(): Boolean {
            val now = SystemClock.elapsedRealtime()
            // Nadie la escucha (ni la deja lista) hace 3 min
            if (readers == 0 && now - lastUse > 180_000) return true
            // En pausa hace más de 20 min: no se gastan datos sin fin
            if (readers > 0 && now - lastRead > 20 * 60_000L && now - lastUse > 20 * 60_000L) return true
            return false
        }

        private fun run() {
            var fails = 0
            while (alive && !idle()) {
                try {
                    connect()
                    fails = 0
                } catch (e: Exception) {
                    if (!alive) break
                    error = e.message ?: "error"
                    Log.w(TAG, "Emisora $url: ${e.message}")
                    fails++
                    // Nunca llegó a sonar: se deja de intentar (el reproductor dará error y la página decide)
                    if (total == 0L && fails >= 3) break
                }
                if (!alive || idle()) break
                // Reconexión: al toque la primera vez, luego cada vez más espaciada (máx. 10 s)
                val wait = if (fails <= 1) 300L else minOf(10_000L, 1000L shl (fails - 2).coerceAtMost(4))
                synchronized(lock) { lock.wait(wait) }
            }
            alive = false
            sessions.remove(url, this)
            synchronized(lock) { lock.notifyAll() }
        }

        private fun connect() {
            val req = Request.Builder().url(url)
                .header("User-Agent", UA)
                .header("Icy-MetaData", "1")
                .header("Accept", "*/*")
                .build()
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) throw IllegalStateException("HTTP ${res.code}")
                val ct = res.header("Content-Type").orEmpty().substringBefore(';').trim().lowercase()
                if (ct.startsWith("text/html")) throw IllegalStateException("no es audio ($ct)")
                if (ct.startsWith("audio/") || ct == "application/ogg" || ct == "video/mp2t") mime = if (ct == "audio/aacp") "audio/aac" else ct
                val metaint = res.header("icy-metaint")?.trim()?.toIntOrNull() ?: 0
                res.header("icy-br")?.substringBefore(',')?.trim()?.toDoubleOrNull()?.takeIf { it in 8.0..1500.0 }?.let { headerBps = it * 1000 / 8 }
                synchronized(lock) {
                    if (cap == 0) {
                        val rate = if (headerBps > 0) headerBps else 24000.0
                        bps = rate
                        cap = (rate * KEEP_SECONDS).toInt().coerceIn(MIN_CAP, MAX_CAP)
                        ring = ByteArray(cap)
                    }
                }
                error = ""
                val input = res.body?.byteStream() ?: throw IllegalStateException("sin datos")
                pump(input, metaint)
            }
        }

        // Al reconectar, muchas emisoras mandan primero sus últimos segundos (lo que ya está guardado):
        // se reconoce ese pedazo y no se guarda dos veces (si no, esos segundos sonaban repetidos)
        private var syncBuf: java.io.ByteArrayOutputStream? = null
        private var skipDup = 0L

        private fun audio(b: ByteArray, off0: Int, len0: Int) {
            var off = off0
            var len = len0
            if (skipDup > 0) {
                val k = minOf(skipDup, len.toLong()).toInt()
                skipDup -= k
                off += k
                len -= k
            }
            if (len <= 0) return
            val sb = syncBuf
            if (sb == null) return write(b, off, len)
            sb.write(b, off, len)
            // ~4 s de audio (máx. 48 KB): lo que suelen mandar de golpe al conectar
            if (sb.size() < (bps * 4).toInt().coerceIn(NEEDLE_BYTES * 2, SYNC_BYTES)) return
            syncBuf = null
            val data = sb.toByteArray()
            val overlap = overlap(data)
            when {
                overlap <= 0 -> write(data, 0, data.size)
                overlap >= data.size -> skipDup = overlap - data.size
                else -> write(data, overlap.toInt(), data.size - overlap.toInt())
            }
            if (overlap > 0) Log.i(TAG, "Emisora $url: ${overlap} bytes repetidos al reconectar (no se guardan)")
        }

        /** Cuánto del comienzo de [data] ya está guardado (0 si nada): lo más reciente que calce entero */
        private fun overlap(data: ByteArray): Long {
            // Se copia lo último guardado y se busca afuera (sin detener al reproductor mientras)
            val tail = synchronized(lock) {
                if (cap == 0 || total == 0L) return 0L
                val from = maxOf(0L, total - cap, total - (OVERLAP_SECONDS * bps).toLong())
                val t = ByteArray((total - from).toInt())
                for (i in t.indices) t[i] = ring[((from + i) % cap).toInt()]
                t
            }
            val needle = minOf(data.size, NEEDLE_BYTES)
            if (tail.size < needle) return 0L
            val first = data[0]
            var p = tail.size - needle
            while (p >= 0) {
                if (tail[p] == first) {
                    // Todo lo que se superpone tiene que ser igual (no solo el comienzo)
                    val n = minOf(data.size, tail.size - p)
                    var j = 1
                    while (j < n && tail[p + j] == data[j]) j++
                    if (j == n) return (tail.size - p).toLong()
                }
                p--
            }
            return 0L
        }

        /** Lee la emisora: el audio al guardado; los metadatos (cada [metaint] bytes) se sacan aparte */
        private fun pump(input: InputStream, metaint: Int) {
            // Reconexión (ya había audio): se revisa si lo primero que llega ya estaba
            syncBuf = if (total > 0) java.io.ByteArrayOutputStream(SYNC_BYTES + 16 * 1024) else null
            skipDup = 0
            val buf = ByteArray(16 * 1024)
            var untilMeta = metaint
            var metaLeft = -1 // -1: no está leyendo metadatos
            var meta = ByteArray(0)
            var metaPos = 0
            while (alive) {
                val n = input.read(buf)
                if (n < 0) throw IllegalStateException("la emisora cortó")
                var i = 0
                while (i < n) {
                    if (metaint <= 0) {
                        audio(buf, i, n - i)
                        i = n
                    } else if (metaLeft < 0 && untilMeta > 0) {
                        val k = minOf(untilMeta, n - i)
                        audio(buf, i, k)
                        i += k
                        untilMeta -= k
                    } else if (metaLeft < 0) {
                        // Largo de los metadatos (x16)
                        metaLeft = (buf[i].toInt() and 0xFF) * 16
                        i++
                        meta = ByteArray(metaLeft)
                        metaPos = 0
                        if (metaLeft == 0) {
                            metaLeft = -1
                            untilMeta = metaint
                        }
                    } else {
                        val k = minOf(metaLeft, n - i)
                        System.arraycopy(buf, i, meta, metaPos, k)
                        metaPos += k
                        i += k
                        metaLeft -= k
                        if (metaLeft == 0) {
                            metaLeft = -1
                            untilMeta = metaint
                            onMeta(meta)
                        }
                    }
                }
                if (idle()) return
            }
        }

        private fun write(b: ByteArray, off: Int, len: Int) {
            if (len <= 0) return
            synchronized(lock) {
                var o = off
                var left = len
                while (left > 0) {
                    val at = (total % cap).toInt()
                    val k = minOf(left, cap - at)
                    System.arraycopy(b, o, ring, at, k)
                    total += k
                    o += k
                    left -= k
                }
                // Ritmo real de la emisora (para pasar de bytes a segundos)
                val now = SystemClock.elapsedRealtime()
                if (measureAt == 0L) {
                    measureAt = now
                    measureFrom = total
                } else if (now - measureAt > 20_000) {
                    val measured = (total - measureFrom) * 1000.0 / (now - measureAt)
                    if (measured > 1000) bps = if (headerBps > 0 && kotlin.math.abs(measured - headerBps) / headerBps < 0.15) headerBps else measured
                }
                lock.notifyAll()
            }
        }

        private fun onMeta(raw: ByteArray) {
            val end = raw.indexOfFirst { it == 0.toByte() }.let { if (it < 0) raw.size else it }
            val bytes = raw.copyOf(end)
            var text = String(bytes, Charsets.UTF_8)
            if (text.contains('�')) text = String(bytes, Charsets.ISO_8859_1)
            val m = Regex("StreamTitle='(.*?)';", RegexOption.DOT_MATCHES_ALL).find(text) ?: return
            val title = m.groupValues[1].trim()
            synchronized(lock) {
                if (titles.lastOrNull()?.second == title) return
                titles.add(total to title)
                // Solo los de lo guardado
                val oldest = total - cap
                while (titles.size > 1 && titles[1].first <= oldest) titles.removeAt(0)
            }
        }

        /** Sigue en el byte [n] de lo que ya recibió el reproductor (si no se sabe, en vivo) */
        fun resumeReader(n: Long): Reader {
            synchronized(lock) {
                if (base < 0) return reader(0)
                // El pedido anterior quedó colgado esperando la señal: se termina (el reproductor ya lo dejó)
                active?.stop()
                val oldest = maxOf(0L, total - cap)
                val want = base + n
                val pos = want.coerceIn(oldest, total).let { if (it == want) it else align(it) }
                // Si no se pudo seguir exacto (lo pedido ya no está guardado), lo que siga cuenta desde aquí
                base = pos - n
                val r = Reader(pos)
                readers++
                active = r
                touch()
                return r
            }
        }

        fun reader(back: Int): Reader {
            synchronized(lock) {
                val oldest = maxOf(0L, total - cap)
                val want = if (back > 0) total - (back * bps).toLong() else total - (BURST_SECONDS * bps).toLong()
                var pos = want.coerceIn(oldest, total)
                pos = align(pos)
                active?.stop()
                base = pos
                val r = Reader(pos)
                readers++
                active = r
                touch()
                return r
            }
        }

        /** Empieza en el comienzo de un cuadro de audio (MP3 / AAC), no a la mitad */
        private fun align(from: Long): Long {
            if (!(mime == "audio/mpeg" || mime == "audio/aac" || mime == "audio/mp3")) return from
            var p = from
            val end = minOf(total - 1, from + 8192)
            while (p < end) {
                val a = ring[(p % cap).toInt()].toInt() and 0xFF
                val b = ring[((p + 1) % cap).toInt()].toInt() and 0xFF
                if (a == 0xFF && (b and 0xE0) == 0xE0) return p
                p++
            }
            return from
        }

        fun info(aheadMs: Long): JSONObject {
            synchronized(lock) {
                val r = active
                val readPos = r?.pos ?: total
                val playPos = (readPos - (aheadMs.coerceAtLeast(0) * bps / 1000).toLong()).coerceAtLeast(0)
                val title = titles.lastOrNull { it.first <= playPos }?.second ?: titles.firstOrNull()?.second.orEmpty()
                val oldest = maxOf(0L, total - cap)
                return JSONObject()
                    .put("title", title)
                    .put("behind", ((total - playPos) / bps).coerceAtLeast(0.0))
                    .put("maxBack", ((total - oldest) / bps).coerceAtLeast(0.0))
                    .put("online", error.isEmpty())
            }
        }

        inner class Reader(@Volatile var pos: Long) : InputStream() {
            @Volatile private var closed = false
            /** Lo reemplazó otro pedido del reproductor: termina sin descontarse (eso lo hace close) */
            @Volatile private var stopped = false

            fun stop() {
                synchronized(lock) {
                    stopped = true
                    lock.notifyAll()
                }
            }

            override fun read(): Int {
                val one = ByteArray(1)
                val n = read(one, 0, 1)
                return if (n <= 0) -1 else one[0].toInt() and 0xFF
            }

            override fun read(b: ByteArray, off: Int, len: Int): Int {
                if (len == 0) return 0
                synchronized(lock) {
                    while (!closed && !stopped && alive && pos >= total) lock.wait(1000)
                    if (closed || stopped) return -1
                    // La emisora se perdió del todo: error (no «fin»), así el reproductor vuelve a pedirla
                    if (pos >= total) throw java.io.IOException("emisora sin señal")
                    val oldest = maxOf(0L, total - cap)
                    // Pausa más larga que lo guardado: sigue desde lo más antiguo que queda
                    if (pos < oldest) {
                        val np = align(oldest)
                        if (active === this && base >= 0) base += np - pos
                        pos = np
                    }
                    val at = (pos % cap).toInt()
                    val k = minOf(len.toLong(), total - pos, (cap - at).toLong()).toInt()
                    System.arraycopy(ring, at, b, off, k)
                    pos += k
                    lastRead = SystemClock.elapsedRealtime()
                    return k
                }
            }

            override fun close() {
                if (closed) return
                closed = true
                synchronized(lock) {
                    readers = (readers - 1).coerceAtLeast(0)
                    if (active === this) active = null
                    lastUse = SystemClock.elapsedRealtime()
                    lock.notifyAll()
                }
            }
        }
    }
}
