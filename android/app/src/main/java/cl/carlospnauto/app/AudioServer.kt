package cl.carlospnauto.app

import android.util.Log
import fi.iki.elonen.NanoHTTPD
import org.schabi.newpipe.extractor.MediaFormat
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.localization.Localization
import org.schabi.newpipe.extractor.services.youtube.YoutubeParsingHelper
import org.schabi.newpipe.extractor.stream.AudioStream
import org.schabi.newpipe.extractor.stream.DeliveryMethod
import org.schabi.newpipe.extractor.stream.StreamInfo
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/**
 * Servidor local (solo en el teléfono, 127.0.0.1): la app web pide /yt/ID y recibe el audio de
 * esa canción, obtenido aquí mismo con NewPipe Extractor. Como el audio sale de la conexión del
 * teléfono, YouTube no lo bloquea, y el reproductor de la app sigue sonando bloqueado.
 */
object AudioServer {
    private const val TAG = "AudioServer"
    // Tramos de 8 MB: YouTube corta las descargas muy largas de una vez
    private const val CHUNK = 8L * 1024 * 1024

    @Volatile var port: Int = 0
        private set

    data class Resolved(val url: String, val mime: String, val userAgent: String, val at: Long)
    private val cache = ConcurrentHashMap<String, Resolved>()

    // ===== Canción que se cortaba a los ~30 s (al terminarse el comienzo guardado) =====
    // Tamaño del archivo que el reproductor está recibiendo de cada canción. Lo que se le entrega a
    // mitad tiene que ser del MISMO archivo (si no, son bytes que no le calzan y la canción salta)
    private val servedTotal = ConcurrentHashMap<String, Long>()
    // Pistas que YouTube bloqueó a mitad (403 aun con dirección nueva), por canción: se evitan 1 h
    private val blockedStreams = ConcurrentHashMap<String, Pair<Long, MutableSet<String>>>()
    private const val BLOCK_TTL = 60L * 60 * 1000

    /** Tamaño del archivo según su dirección de YouTube (clen), si lo trae */
    fun clenOf(url: String): Long? = Regex("[?&]clen=(\\d+)").find(url)?.groupValues?.get(1)?.toLongOrNull()
    private fun itagOf(url: String): String = Regex("[?&]itag=(\\d+)").find(url)?.groupValues?.get(1) ?: ""
    private fun streamKey(url: String): String = "${itagOf(url)}:${clenOf(url) ?: 0}"
    private fun isBlocked(id: String, url: String): Boolean =
        blockedStreams[id]?.let { (at, set) -> System.currentTimeMillis() - at < BLOCK_TTL && streamKey(url) in set } == true

    /** YouTube niega esta pista también con dirección nueva: se evita 1 h para esta canción */
    fun blockStream(id: String, url: String) {
        val now = System.currentTimeMillis()
        val cur = blockedStreams[id]?.takeIf { now - it.first < BLOCK_TTL }?.second ?: ConcurrentHashMap.newKeySet()
        cur.add(streamKey(url))
        if (blockedStreams.size > 300) blockedStreams.clear()
        blockedStreams[id] = now to cur
        cache.remove(id)
        Log.w(TAG, "Pista bloqueada por YouTube en $id (${streamKey(url)}): se usa otra")
    }

    /** ¿Ya no queda ninguna pista sin bloquear con ese mismo archivo? (según lo último sacado de YouTube) */
    fun blockedAll(id: String, total: Long): Boolean {
        val info = infoCache[id]?.first ?: return true
        return info.audioStreams.none { it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP && clenOf(it.content) == total && !isBlocked(id, it.content) }
    }

    // Canciones a las que YouTube les niega pedir desde la mitad (se piden desde el byte 0)
    private val zeroIds = ConcurrentHashMap<String, Long>()
    fun zeroOnly(id: String): Boolean = zeroIds[id]?.let { System.currentTimeMillis() - it < BLOCK_TTL } == true
    fun markZeroOnly(id: String) {
        if (zeroIds.size > 300) zeroIds.clear()
        zeroIds[id] = System.currentTimeMillis()
    }

    // Archivo que YouTube ya no entrega (cambió de versión o quedó bloqueado): lo que el reproductor
    // tenga de él no puede seguir; se le contesta con error al tiro para que recargue la canción
    // desde su segundo (así lee el archivo nuevo desde el principio)
    private val changedFiles = ConcurrentHashMap<String, Pair<Long, Long>>()
    fun isChanged(id: String, total: Long): Boolean =
        changedFiles[id]?.let { it.first == total && System.currentTimeMillis() - it.second < 10 * 60 * 1000 } == true
    fun fileChanged(id: String, total: Long) {
        if (changedFiles.size > 300) changedFiles.clear()
        changedFiles[id] = total to System.currentTimeMillis()
        dropHead(id)
        cache.remove(id)
        Log.w(TAG, "El audio de $id ya no es el mismo archivo: se recarga desde el segundo en que iba")
    }

    /** Lo que el reproductor está recibiendo de esta canción (tamaño de su archivo) */
    private fun noteServed(id: String, total: Long) {
        if (total <= 0) return
        if (servedTotal.size > 500) servedTotal.clear()
        servedTotal[id] = total
    }

    private var server: NanoHTTPD? = null

    fun start() {
        if (server != null) return
        val s = object : NanoHTTPD("127.0.0.1", 0) {
            override fun serve(session: IHTTPSession): Response = handle(session, session.uri)
        }
        s.start(NanoHTTPD.SOCKET_READ_TIMEOUT, true)
        server = s
        port = s.listeningPort
        Log.i(TAG, "Escuchando en 127.0.0.1:$port")
        Thread { loadDisk() }.start()
    }

    // ===== Memoria en el disco =====
    // Al cerrar la app se perdía lo preparado: el primer play tras abrirla volvía a buscar el audio
    // en YouTube y a descargar desde cero. Se guardan en el teléfono las direcciones ya resueltas
    // (sirven unas horas) y el comienzo de las canciones (~25 s; las últimas 30, ~15 MB en caché).
    private const val RESOLVED_FILE = "yt-resolved.json"
    private const val HEADS_DIR = "heads"
    private const val MAX_DISK_HEADS = 400

    private fun headsDir(): java.io.File? = appContext?.let { java.io.File(it.cacheDir, HEADS_DIR).apply { mkdirs() } }

    private fun loadDisk() = runCatching {
        val ctx = appContext ?: return@runCatching
        val f = java.io.File(ctx.filesDir, RESOLVED_FILE)
        if (f.exists()) {
            val o = org.json.JSONObject(f.readText())
            val now = System.currentTimeMillis()
            for (k in o.keys()) {
                val e = o.getJSONObject(k)
                val r = Resolved(e.getString("u"), e.getString("m"), e.getString("a"), e.getLong("t"))
                if (now - r.at < 3 * 60 * 60 * 1000 && cache[k] == null) cache[k] = r
            }
        }
    }.onFailure { Log.w(TAG, "No se pudo leer lo guardado: ${it.message}") }

    private val saveLock = Any()
    private fun saveResolved() {
        val ctx = appContext ?: return
        Thread {
            runCatching {
                synchronized(saveLock) {
                    val now = System.currentTimeMillis()
                    val o = org.json.JSONObject()
                    cache.entries.filter { now - it.value.at < 3 * 60 * 60 * 1000 }.sortedByDescending { it.value.at }.take(60).forEach { (k, r) ->
                        o.put(k, org.json.JSONObject().put("u", r.url).put("m", r.mime).put("a", r.userAgent).put("t", r.at))
                    }
                    val tmp = java.io.File(ctx.filesDir, "$RESOLVED_FILE.tmp")
                    tmp.writeText(o.toString())
                    tmp.renameTo(java.io.File(ctx.filesDir, RESOLVED_FILE))
                }
            }
        }.start()
    }

    // Imagen de video preparada: vale lo mismo que la dirección de su video
    private const val HEAD_TTL = 3L * 60 * 60 * 1000

    // Comienzo de una canción: se guarda 2 semanas. El audio no cambia; solo la dirección para
    // seguir, que se busca mientras ya suena el comienzo (si YouTube entrega otra versión del
    // archivo, se nota por su tamaño y se descarta). Antes vencía a las 3 h: al otro día cada
    // canción de «Tus me gusta» se buscaba de cero (hasta 30 s sin sonar)
    private const val AUDIO_TTL = 14L * 24 * 60 * 60 * 1000

    // Archivo del comienzo: [hora (8)][total (8)][largo del tipo (4)][tipo][bytes]
    private fun saveHead(key: String, h: Head) {
        val dir = headsDir() ?: return
        runCatching {
            val f = java.io.File(dir, key.hashCode().toUInt().toString(16) + ".h")
            java.io.DataOutputStream(java.io.BufferedOutputStream(java.io.FileOutputStream(f))).use { out ->
                out.writeLong(h.at)
                out.writeLong(h.total)
                val m = h.mime.toByteArray()
                out.writeInt(m.size)
                out.write(m)
                out.write(h.bytes)
            }
            // Las más recientes: hasta 400 y hasta ~150 MB. Solo las 3 últimas se guardan enteras;
            // las demás quedan con su comienzo (~30 s, ½ MB): así caben cientos y empiezan al instante
            var used = 0L
            dir.listFiles()?.sortedByDescending { it.lastModified() }?.forEachIndexed { i, f ->
                if (i >= 3 && f.length() > HEAD_BYTES + 4096) trimHead(f)
                used += f.length()
                if (i >= MAX_DISK_HEADS || used > 150L * 1024 * 1024) f.delete()
            }
        }
    }

    /** Deja solo el comienzo de una canción guardada entera (conserva su fecha) */
    private fun trimHead(f: java.io.File) {
        runCatching {
            val mod = f.lastModified()
            java.io.RandomAccessFile(f, "rw").use { raf ->
                raf.seek(16)
                val ml = raf.readInt()
                raf.setLength(20L + ml + HEAD_BYTES)
            }
            f.setLastModified(mod)
        }
    }

    /** Descarta el comienzo guardado (YouTube entrega otra versión del archivo) */
    fun dropHead(key: String) {
        heads.remove(key)
        headsDir()?.let { java.io.File(it, key.hashCode().toUInt().toString(16) + ".h").delete() }
    }

    // Un comienzo sirve solo si alcanza para sonar mientras se busca el resto (~15 s). Uno de 1-2 s
    // (precarga cortada a medias) sonaba un instante y quedaba mudo esperando
    private const val MIN_HEAD = 256L * 1024
    private fun usable(h: Head): Boolean = h.total > 0 && h.bytes.size >= minOf(h.total, MIN_HEAD)

    /** ¿Tiene su comienzo listo? (sin leerlo: para elegir con qué empezar el aleatorio) */
    private fun hasHead(key: String): Boolean {
        heads[key]?.let { if (System.currentTimeMillis() - it.at < AUDIO_TTL) return usable(it) }
        val f = headsDir()?.let { java.io.File(it, key.hashCode().toUInt().toString(16) + ".h") } ?: return false
        return f.exists() && f.length() > MIN_HEAD + 20 && System.currentTimeMillis() - f.lastModified() < AUDIO_TTL
    }

    /** De una lista de canciones, las que ya tienen su comienzo listo (JSON) */
    fun readyIds(json: String): String {
        val ids = runCatching { org.json.JSONArray(json) }.getOrNull() ?: return "[]"
        val out = org.json.JSONArray()
        for (i in 0 until minOf(ids.length(), 3000)) {
            val id = ids.optString(i)
            if (Regex("^[A-Za-z0-9_-]{11}$").matches(id) && hasHead(id)) out.put(id)
        }
        return out.toString()
    }

    private fun diskHead(key: String): Head? {
        val dir = headsDir() ?: return null
        val f = java.io.File(dir, key.hashCode().toUInt().toString(16) + ".h")
        if (!f.exists()) return null
        return runCatching {
            java.io.DataInputStream(java.io.BufferedInputStream(java.io.FileInputStream(f))).use { inp ->
                val at = inp.readLong()
                if (System.currentTimeMillis() - at > AUDIO_TTL) {
                    f.delete()
                    return@runCatching null
                }
                val total = inp.readLong()
                val m = ByteArray(inp.readInt()).also { inp.readFully(it) }
                val bytes = inp.readBytes()
                keepRoom()
                Head(bytes, total, String(m), at).also { heads[key] = it }
            }
        }.getOrNull()
    }

    /** Comienzo listo: en memoria o guardado en el teléfono (si no venció) */
    private fun headOf(key: String): Head? {
        val mem = heads[key]
        if (mem != null) {
            if (System.currentTimeMillis() - mem.at < AUDIO_TTL) return mem
            heads.remove(key)
        }
        return diskHead(key)
    }

    private fun cors(r: NanoHTTPD.Response): NanoHTTPD.Response {
        r.addHeader("Access-Control-Allow-Origin", "*")
        r.addHeader("Accept-Ranges", "bytes")
        // La página (convertir a audio / descargas) lee el tamaño total para bajar por partes
        r.addHeader("Access-Control-Expose-Headers", "Content-Range, Content-Length, Content-Type")
        r.addHeader("Access-Control-Allow-Private-Network", "true")
        return r
    }

    private fun handle(session: NanoHTTPD.IHTTPSession, path: String): NanoHTTPD.Response {
        // Verificación previa del navegador (CORS / acceso a la red local)
        if (session.method == NanoHTTPD.Method.OPTIONS) {
            val r = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.NO_CONTENT, "text/plain", "")
            r.addHeader("Access-Control-Allow-Methods", "GET, OPTIONS")
            r.addHeader("Access-Control-Allow-Headers", "Range, Content-Type")
            r.addHeader("Access-Control-Max-Age", "86400")
            return cors(r)
        }
        if (path == "/health") return cors(NanoHTTPD.newFixedLengthResponse("ok"))
        // Radios en vivo (con lo último guardado): /r/<emisora>?b=segundos atrás
        if (path.startsWith("/r/")) {
            val u = RadioRelay.urlOf(path) ?: return cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.BAD_REQUEST, "text/plain", "no"))
            val back = session.parameters["b"]?.firstOrNull()?.toIntOrNull() ?: 0
            // El reproductor vuelve a pedir «desde donde iba» (bytes=N-) si la señal tardó: se sigue ahí
            val from = Regex("bytes=(\\d+)-").find(session.headers["range"].orEmpty())?.groupValues?.get(1)?.toLongOrNull() ?: 0L
            return try {
                RadioRelay.serve(u, back, from).apply { addHeader("Access-Control-Allow-Origin", "*") }
            } catch (e: Exception) {
                cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.INTERNAL_ERROR, "text/plain", e.message ?: "error"))
            }
        }
        // Descargas guardadas como música del teléfono (Música/PulsoMedia): /m/ID
        Regex("^/m/(\\d+)$").find(path)?.let { mm ->
            return try {
                serveStored(mm.groupValues[1].toLong(), session.headers["range"])
            } catch (e: Exception) {
                cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.NOT_FOUND, "text/plain", e.message ?: "no"))
            }
        }
        // Archivos de audio de archive.org: pasan por aquí para salir rápido (comienzo ya
        // descargado) y con permiso para el ecualizador
        if (path == "/f") {
            val u = session.parameters["u"]?.firstOrNull() ?: ""
            if (!fileAllowed(u)) return cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.FORBIDDEN, "text/plain", "no"))
            return try {
                streamFile(u, session.headers["range"])
            } catch (e: Exception) {
                Log.w(TAG, "Sin archivo $u: ${e.message}")
                cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.INTERNAL_ERROR, "text/plain", e.message ?: "error"))
            }
        }
        // Video para el reloj (por el Wi-Fi del teléfono): /wv/ID
        Regex("^/wv/([A-Za-z0-9_-]{11})$").find(path)?.let { vm ->
            return try {
                stream(vm.groupValues[1], session.headers["range"], retry = true, watch = true)
            } catch (e: Exception) {
                cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.INTERNAL_ERROR, "text/plain", e.message ?: "error"))
            }
        }
        // Video de YouTube para la TV: índice DASH (/d/ID.mpd) con la imagen (/cv/ID) y el sonido
        // (/ca/ID) por separado. YouTube casi ya no da el MP4 con ambos juntos (la TV quedaba cargando)
        Regex("^/d/([A-Za-z0-9_-]{11})\\.mpd$").find(path)?.let { dm ->
            return try {
                val r = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.OK, "application/dash+xml", castManifest(dm.groupValues[1]))
                r.addHeader("Cache-Control", "no-store")
                cors(r)
            } catch (e: Exception) {
                Log.w(TAG, "Sin video DASH para ${dm.groupValues[1]}: ${e.message}")
                cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.INTERNAL_ERROR, "text/plain", e.message ?: "error"))
            }
        }
        Regex("^/c([va])/([A-Za-z0-9_-]{11})$").find(path)?.let { cm ->
            return try {
                // ?h=480: la imagen para mostrar en el teléfono (más liviana que la de la TV)
                val h = session.parameters["h"]?.firstOrNull()?.toIntOrNull()
                val part = if (cm.groupValues[1] == "v" && h != null) "m${h.coerceIn(144, 4320)}" else cm.groupValues[1]
                // ?r=N: la página la pide otra vez porque no llegó: dirección nueva (la guardada pudo vencer)
                if (part.startsWith("m") && session.parameters["r"] != null && (session.headers["range"] ?: "bytes=0-").startsWith("bytes=0-")) {
                    val id = cm.groupValues[2]
                    pcache.keys.filter { it.startsWith("$id@") }.forEach { pcache.remove(it) }
                    vheads.keys.filter { it.startsWith("$id@") }.forEach { vheads.remove(it) }
                }
                stream(cm.groupValues[2], session.headers["range"], retry = true, castPart = part)
            } catch (e: Exception) {
                Log.w(TAG, "Sin parte ${cm.groupValues[1]} para ${cm.groupValues[2]}: ${e.message}")
                cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.INTERNAL_ERROR, "text/plain", e.message ?: "error"))
            }
        }
        // Video de YouTube (con su sonido, para la TV): /v/ID
        Regex("^/v/([A-Za-z0-9_-]{11})$").find(path)?.let { vm ->
            return try {
                stream(vm.groupValues[1], session.headers["range"], retry = true, video = true)
            } catch (e: Exception) {
                Log.w(TAG, "Sin video para ${vm.groupValues[1]}: ${e.message}")
                cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.INTERNAL_ERROR, "text/plain", e.message ?: "error"))
            }
        }
        // Canción de un disco o artista cuyo video aún no se buscó: /p/<artista, título y duración>.
        // El teléfono la busca él mismo (antes esperaba a la página, que con la app en segundo plano
        // está dormida: la música quedaba en silencio hasta volver a la app)
        Regex("^/p/([A-Za-z0-9_-]{4,1200})$").find(path)?.let { pm ->
            val vid = pendingVideo(pm.groupValues[1])
                ?: return cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.NOT_FOUND, "text/plain", "sin video"))
            return handle(session, "/yt/$vid")
        }
        val m = Regex("^/yt/([A-Za-z0-9_-]{11})$").find(path)
            ?: return cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.NOT_FOUND, "text/plain", "no"))
        val id = m.groupValues[1]
        return try {
            // ?start=N (sin cabecera Range) para descargar por partes desde la página
            val range = session.headers["range"] ?: session.parameters["start"]?.firstOrNull()?.toLongOrNull()?.let { "bytes=$it-" }
            stream(id, range, retry = true, background = session.parameters["bg"]?.firstOrNull() == "1")
        } catch (e: AudioChangedException) {
            Log.w(TAG, "Audio cambiado para $id: ${e.message}")
            cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.GONE, "text/plain", e.message ?: "cambió el audio"))
        } catch (e: Exception) {
            Log.w(TAG, "Sin audio para $id: ${e.message}")
            cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.INTERNAL_ERROR, "text/plain", e.message ?: "error"))
        }
    }

    // ===== Canciones pendientes (/p/…): su video de YouTube se busca aquí =====
    private val pendingIds = ConcurrentHashMap<String, String>()
    private val pendingRe = Regex("/p/([A-Za-z0-9_-]{4,1200})$")
    private val ytRe = Regex("^[A-Za-z0-9_-]{11}$")

    /** El video que le tocó a esta canción pendiente (lo busca la web de la app, como la página) */
    private fun pendingVideo(key: String): String? {
        pendingIds[key]?.let { return it }
        val o = runCatching {
            org.json.JSONObject(String(android.util.Base64.decode(key, android.util.Base64.URL_SAFE or android.util.Base64.NO_PADDING or android.util.Base64.NO_WRAP)))
        }.getOrNull() ?: return null
        val title = o.optString("t").take(200)
        if (title.isEmpty()) return null
        val url = android.net.Uri.parse(BuildConfig.WEB_URL + "/api/catalog/resolve").buildUpon()
            .appendQueryParameter("artist", o.optString("a").take(120))
            .appendQueryParameter("title", title)
            .appendQueryParameter("d", o.optInt("d", 0).toString())
            .build().toString()
        // (dos intentos: la búsqueda tarda unos segundos y con señal débil puede fallar una vez)
        for (i in 0 until 2) {
            val id = runCatching {
                OkDownloader.instance.client.newCall(okhttp3.Request.Builder().url(url).build()).execute().use { r ->
                    if (r.code == 404) return null
                    if (!r.isSuccessful) null else org.json.JSONObject(r.body?.string().orEmpty()).optString("id").takeIf { ytRe.matches(it) }
                }
            }.getOrNull()
            if (id != null) {
                pendingIds[key] = id
                Log.i(TAG, "Canción pendiente: video $id")
                return id
            }
        }
        return null
    }

    /** Dirección /yt/ID de una /p/… ya buscada (si no, null): para reconocer que es la misma canción */
    fun resolvedSrc(src: String): String? {
        val m = pendingRe.find(src.substringBefore('?')) ?: return null
        val id = pendingIds[m.groupValues[1]] ?: return null
        return src.substringBefore('?').replaceRange(m.range, "/yt/$id")
    }

    /** El archivo que recibía el reproductor cambió o quedó bloqueado: el teléfono debe recargar desde 0 */
    private class AudioChangedException(message: String) : java.io.IOException(message)

    // Bitrate (kbps) de las pistas de audio de YouTube por su tipo (itag)
    private val ITAG_KBPS = mapOf(774 to 256, 141 to 256, 251 to 160, 338 to 480, 140 to 128, 171 to 128, 250 to 70, 249 to 50, 139 to 48, 600 to 35, 599 to 30)

    private fun kbps(s: AudioStream): Int {
        val avg = s.averageBitrate
        if (avg > 0) return if (avg > 2000) avg / 1000 else avg
        val br = s.bitrate
        if (br > 0) return if (br > 2000) br / 1000 else br
        return ITAG_KBPS[s.itag] ?: 0
    }

    private fun quality(s: AudioStream): Double {
        return kbps(s).toDouble()
    }

    @Volatile var appContext: android.content.Context? = null

    private fun serveStored(id: Long, rangeHeader: String?): NanoHTTPD.Response {
        val ctx = appContext ?: throw IllegalStateException("sin contexto")
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.Q) throw IllegalStateException("Android 10 o más nuevo")
        val uri = PhoneStorage.uriOf(id)
        val resolver = ctx.contentResolver
        val mime = resolver.getType(uri) ?: "audio/mp4"
        val afd = resolver.openAssetFileDescriptor(uri, "r") ?: throw IllegalStateException("no existe")
        val total = afd.length
        val start = Regex("bytes=(\\d+)-").find(rangeHeader ?: "")?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val end = (Regex("bytes=\\d+-(\\d+)").find(rangeHeader ?: "")?.groupValues?.get(1)?.toLongOrNull() ?: (total - 1)).coerceAtMost(total - 1)
        val input = afd.createInputStream()
        var skipped = 0L
        while (skipped < start) {
            val k = input.skip(start - skipped)
            if (k <= 0) break
            skipped += k
        }
        val len = end - start + 1
        val res = NanoHTTPD.newFixedLengthResponse(if (rangeHeader != null) NanoHTTPD.Response.Status.PARTIAL_CONTENT else NanoHTTPD.Response.Status.OK, mime, input, len)
        if (rangeHeader != null) res.addHeader("Content-Range", "bytes $start-$end/$total")
        return cors(res)
    }

    /** Dirección del mejor audio (la pista de mayor calidad que tenga el video) */
    // Un video a la vez: si llegan varios pedidos del mismo (reproductor, siguiente canción,
    // descarga), el primero lo busca y los demás esperan su resultado (antes cada uno repetía todo
    // el trabajo y se estorbaban: la canción tardaba más de un minuto en empezar)
    // Locks particionados fijos: evita fugas de memoria y elimina el locks.clear() que podía romper la exclusión mutua
    private val lockStripes = Array(64) { Any() }
    private fun lockFor(key: String): Any = lockStripes[(key.hashCode() and 0x7fffffff) % lockStripes.size]

    // Hilos que buscan un audio en segundo plano (prioridad baja): si esa canción se pide para
    // sonar, se le sube la prioridad a esa búsqueda (antes, la canción esperaba a la búsqueda lenta)
    private val resolvingTid = ConcurrentHashMap<String, Int>()

    // Información del video (lo más lento: descifrar YouTube). Se pide UNA vez por video y la usan
    // el audio, la imagen del teléfono y la TV (antes cada uno la volvía a pedir: la imagen del video
    // tardaba mucho en aparecer)
    private val infoCache = ConcurrentHashMap<String, Pair<StreamInfo, Long>>()
    private const val INFO_TTL = 2L * 60 * 60 * 1000

    // Hilo que está sacando la información de cada video. Si mientras tanto la pide algo con más
    // prioridad (el Short o la canción en pantalla), ese hilo pasa a su prioridad: antes la imagen
    // de un Short esperaba a una preparación en segundo plano que casi no recibía procesador
    private val infoTid = ConcurrentHashMap<String, Int>()

    private fun streamInfo(id: String, fresh: Boolean = false, force: Boolean = false): StreamInfo {
        val now = System.currentTimeMillis()
        infoCache[id]?.let { if (!fresh && !force && now - it.second < INFO_TTL) return it.first }
        infoTid[id]?.let { tid ->
            runCatching {
                val mine = android.os.Process.getThreadPriority(android.os.Process.myTid())
                if (android.os.Process.getThreadPriority(tid) > mine) android.os.Process.setThreadPriority(tid, mine)
            }
        }
        val lock = lockFor("i:$id")
        synchronized(lock) {
            if (!force) {
                infoCache[id]?.let { if ((!fresh || System.currentTimeMillis() - it.second < 20_000) && System.currentTimeMillis() - it.second < INFO_TTL) return it.first }
            }
            infoTid[id] = android.os.Process.myTid()
            val info = try {
                StreamInfo.getInfo(ServiceList.YouTube, "https://www.youtube.com/watch?v=$id")
            } finally {
                infoTid.remove(id)
            }
            infoCache[id] = info to System.currentTimeMillis()
            if (infoCache.size > 60) infoCache.entries.minByOrNull { it.value.second }?.let { infoCache.remove(it.key) }
            return info
        }
    }

    /** ¿Sirve esta dirección guardada? (no bloqueada y, si se pide un archivo, de ese tamaño) */
    private fun fits(id: String, r: Resolved, wantTotal: Long?): Boolean =
        !isBlocked(id, r.url) && (wantTotal == null || clenOf(r.url).let { it == null || it == wantTotal })

    fun resolve(id: String, fresh: Boolean = false, background: Boolean = false, wantTotal: Long? = null, force: Boolean = false): Resolved {
        val fresh0 = cache[id]
        if (!fresh && !force && fresh0 != null && System.currentTimeMillis() - fresh0.at < 3 * 60 * 60 * 1000 && fits(id, fresh0, wantTotal)) return fresh0
        if (!background) resolvingTid[id]?.let { tid -> runCatching { android.os.Process.setThreadPriority(tid, android.os.Process.THREAD_PRIORITY_DEFAULT) } }
        val lock = lockFor(id)
        synchronized(lock) {
            val hit = cache[id]
            // Otro pedido ya lo resolvió mientras se esperaba (también si se pidió "fresco", salvo que sea forzado tras error)
            if (!force && hit != null && (!fresh || System.currentTimeMillis() - hit.at < 20_000) && System.currentTimeMillis() - hit.at < 3 * 60 * 60 * 1000 && fits(id, hit, wantTotal)) return hit
            return resolveNow(id, background, fresh, wantTotal, force)
        }
    }

    private fun resolveNow(id: String, background: Boolean, fresh: Boolean = false, wantTotal: Long? = null, force: Boolean = false): Resolved {
        // Sacar el audio de YouTube usa harto procesador (descifra su código). La canción que se va
        // a escuchar va con prioridad normal (que empiece rápido); lo que se prepara o descarga en
        // segundo plano, con prioridad baja (para no trabar la pantalla ni la canción que suena)
        val thread = android.os.Process.myTid()
        val prevPriority = android.os.Process.getThreadPriority(thread)
        android.os.Process.setThreadPriority(if (background) android.os.Process.THREAD_PRIORITY_BACKGROUND else android.os.Process.THREAD_PRIORITY_DEFAULT)
        if (background) resolvingTid[id] = thread
        val info = try {
            streamInfo(id, fresh, force)
        } finally {
            resolvingTid.remove(id)
            android.os.Process.setThreadPriority(prevPriority)
        }
        val all = info.audioStreams.filter { it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
        // Sin las pistas que YouTube bloqueó a mitad (si no queda ninguna, se usan todas)
        val streams = all.filter { !isBlocked(id, it.content) }.ifEmpty { all }
        // La mejor calidad: YouTube no siempre informa el bitrate (y entonces se elegía la pista de
        // 48 kbps). Se usa el bitrate conocido de cada tipo (itag) y Opus vale un poco más que AAC
        // a igual bitrate (suena mejor). Orden típico: Opus 160k > AAC 128k > Opus 70k > AAC 48k
        // AAC (M4A) primero: es lo que suena en todos los teléfonos (con Opus, en algunos no salía
        // sonido). Entre las M4A, la de mayor calidad (128 kbps, nunca la de 48)
        // Siempre la MISMA versión del archivo: YouTube a veces entrega dos de igual calidad (la
        // normal y una con el volumen comprimido, «drc», de otro tamaño) en distinto orden. Si el
        // comienzo guardado era de una y el resto se pedía de la otra, la canción se cortaba a los
        // ~30 s. Se prefiere la normal, en el idioma original
        val pick = compareByDescending<AudioStream> { quality(it) }
            .thenBy { if (it.content.contains("drc=1") || it.content.contains("xtags=drc")) 1 else 0 }
            .thenBy { if (it.audioTrackType == null || it.audioTrackType == org.schabi.newpipe.extractor.stream.AudioTrackType.ORIGINAL) 0 else 1 }
            .thenBy { it.itag }
        // Para seguir una canción que ya suena: el MISMO archivo (mismo tamaño) que el comienzo,
        // aunque venga en otra pista o por otro cliente de YouTube
        val same = wantTotal?.let { w -> streams.filter { clenOf(it.content) == w }.sortedWith(pick).firstOrNull() }
        val best: AudioStream = same
            ?: streams.filter { it.format == MediaFormat.M4A }.sortedWith(pick).firstOrNull()
            ?: streams.sortedWith(pick).firstOrNull()
            ?: throw IllegalStateException("sin audio")
        Log.i(TAG, "Audio $id: itag ${best.itag} ${best.format?.name} ${kbps(best)} kbps")
        val url = best.content
        val loc: Localization? = null
        val ua = when {
            YoutubeParsingHelper.isVisionOsStreamingUrl(url) -> YoutubeParsingHelper.getVisionOsUserAgent(loc)
            else -> OkDownloader.USER_AGENT
        }
        val r = Resolved(url, best.format?.mimeType ?: "audio/mp4", ua, System.currentTimeMillis())
        cache[id] = r
        saveResolved()
        return r
    }

    // ===== Video para la TV (Chromecast) =====
    // La TV recibe un solo archivo con imagen y sonido (MP4 «progresivo»: el que YouTube da con
    // ambos juntos). Pasa por el teléfono, que lo pide con su conexión y sus permisos.
    private val vcache = ConcurrentHashMap<String, Resolved>()

    private fun resolveVideo(id: String, fresh: Boolean): Resolved {
        val hit = vcache[id]
        if (!fresh && hit != null && System.currentTimeMillis() - hit.at < 3 * 60 * 60 * 1000) return hit
        val info = streamInfo(id, fresh)
        val muxed = info.videoStreams.filter { !it.isVideoOnly && it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
        fun height(v: org.schabi.newpipe.extractor.stream.VideoStream) = v.resolution.filter { it.isDigit() }.take(4).toIntOrNull() ?: 0
        val best = muxed.filter { it.format == MediaFormat.MPEG_4 }.maxByOrNull { height(it) }
            ?: muxed.maxByOrNull { height(it) }
            ?: throw IllegalStateException("sin video")
        val url = best.content
        val loc: Localization? = null
        val ua = if (YoutubeParsingHelper.isVisionOsStreamingUrl(url)) YoutubeParsingHelper.getVisionOsUserAgent(loc) else OkDownloader.USER_AGENT
        val r = Resolved(url, best.format?.mimeType ?: "video/mp4", ua, System.currentTimeMillis())
        vcache[id] = r
        return r
    }

    // ===== Video para la TV en DASH =====
    // La imagen sola (H.264, hasta 1080p) y el sonido M4A, con los datos que la TV necesita para
    // pedir cada parte (dónde están el comienzo y el índice de cada archivo).
    private class CastPart(val r: Resolved, val codec: String, val bitrate: Int, val initS: Int, val initE: Int, val idxS: Int, val idxE: Int, val w: Int, val h: Int, val fps: Int)
    private class CastDash(val video: CastPart, val audio: CastPart, val duration: Long, val at: Long)
    private val dcache = ConcurrentHashMap<String, CastDash>()

    // ===== Imagen del video para verla en el teléfono (sin sonido; el sonido es el de la canción) =====
    private val pcache = ConcurrentHashMap<String, Resolved>()

    /** Solo la imagen (MP4 H.264, sin sonido) hasta [maxH] de alto: liviana para el teléfono */
    private fun resolvePhoneVideo(id: String, maxH: Int, fresh: Boolean): Resolved {
        val key = "$id@$maxH"
        val hit = pcache[key]
        if (!fresh && hit != null && System.currentTimeMillis() - hit.at < 3 * 60 * 60 * 1000) return hit
        val lock = lockFor("p:$key")
        synchronized(lock) {
            pcache[key]?.let { if (!fresh || System.currentTimeMillis() - it.at < 20_000) if (System.currentTimeMillis() - it.at < 3 * 60 * 60 * 1000) return it }
            val info = streamInfo(id, fresh)
            fun height(v: org.schabi.newpipe.extractor.stream.VideoStream) = v.height.takeIf { it > 0 } ?: (v.resolution.filter { it.isDigit() }.take(4).toIntOrNull() ?: 0)
            // H.264 llega hasta 1080p. Sobre eso (calidad «Máxima»: 1440p, 4K) YouTube solo entrega
            // VP9 (WebM) o AV1: se aceptan solo si se pidió más de 1080p
            fun isAvc(v: org.schabi.newpipe.extractor.stream.VideoStream) = v.format == MediaFormat.MPEG_4 && (v.codec ?: "").startsWith("avc1")
            fun isHigh(v: org.schabi.newpipe.extractor.stream.VideoStream) =
                (v.format == MediaFormat.WEBM && (v.codec ?: "").startsWith("vp9")) || (v.format == MediaFormat.MPEG_4 && (v.codec ?: "").startsWith("av01"))
            val all = info.videoOnlyStreams.filter { it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
            // Algunos videos (conciertos subidos por fans, en vivo…) no traen H.264: entonces VP9/AV1,
            // que el teléfono también muestra (antes no había imagen y se pasaba al video de YouTube)
            val vids = all.filter { isAvc(it) || (maxH > 1080 && isHigh(it)) }.ifEmpty { all.filter { isHigh(it) } }
            // La más alta que no pase de lo pedido; a igual alto, H.264 (más liviana de mostrar) y luego VP9
            fun score(v: org.schabi.newpipe.extractor.stream.VideoStream) =
                height(v) * 10000L + (if (isAvc(v)) 600 else if (v.format == MediaFormat.WEBM) 300 else 0) + v.fps
            val v = vids.filter { height(it) in 1..maxH }.maxByOrNull { score(it) }
                ?: vids.minByOrNull { height(it) }
                ?: throw IllegalStateException("YouTube no entregó imagen")
            val loc: Localization? = null
            val ua = if (YoutubeParsingHelper.isVisionOsStreamingUrl(v.content)) YoutubeParsingHelper.getVisionOsUserAgent(loc) else OkDownloader.USER_AGENT
            Log.i(TAG, "Imagen $id: itag ${v.itag} ${height(v)}p ${v.codec}")
            val r = Resolved(v.content, if (v.format == MediaFormat.WEBM) "video/webm" else "video/mp4", ua, System.currentTimeMillis())
            pcache[key] = r
            if (pcache.size > 40) pcache.entries.minByOrNull { it.value.at }?.let { pcache.remove(it.key) }
            return r
        }
    }

    private fun resolveCast(id: String, fresh: Boolean): CastDash {
        val hit = dcache[id]
        if (!fresh && hit != null && System.currentTimeMillis() - hit.at < 3 * 60 * 60 * 1000) return hit
        val lock = lockFor("d:$id")
        synchronized(lock) {
            dcache[id]?.let { if (!fresh || System.currentTimeMillis() - it.at < 20_000) if (System.currentTimeMillis() - it.at < 3 * 60 * 60 * 1000) return it }
            val info = streamInfo(id, fresh)
            val loc: Localization? = null
            fun ua(url: String) = if (YoutubeParsingHelper.isVisionOsStreamingUrl(url)) YoutubeParsingHelper.getVisionOsUserAgent(loc) else OkDownloader.USER_AGENT
            fun height(v: org.schabi.newpipe.extractor.stream.VideoStream) = v.height.takeIf { it > 0 } ?: (v.resolution.filter { it.isDigit() }.take(4).toIntOrNull() ?: 0)
            val vids = info.videoOnlyStreams.filter {
                it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP && it.format == MediaFormat.MPEG_4 &&
                    (it.codec ?: "").startsWith("avc1") && it.initEnd > 0 && it.indexEnd > 0
            }
            // Hasta 1080p y 30 cuadros (lo que todo Chromecast reproduce fluido); si no hay, lo que haya
            val v = vids.filter { height(it) in 1..1080 && it.fps <= 30 }.maxByOrNull { height(it) }
                ?: vids.filter { height(it) in 1..1080 }.maxByOrNull { height(it) * 1000 - it.fps }
                ?: vids.minByOrNull { height(it) }
                ?: throw IllegalStateException("YouTube no entregó imagen para la TV")
            val auds = info.audioStreams.filter {
                it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP && it.format == MediaFormat.M4A && it.initEnd > 0 && it.indexEnd > 0
            }
            // El idioma original si el video tiene varios doblajes
            val a = auds.filter { it.audioTrackType == null || it.audioTrackType == org.schabi.newpipe.extractor.stream.AudioTrackType.ORIGINAL }
                .ifEmpty { auds }.maxByOrNull { quality(it) }
                ?: throw IllegalStateException("YouTube no entregó sonido para la TV")
            val now = System.currentTimeMillis()
            val d = CastDash(
                CastPart(Resolved(v.content, "video/mp4", ua(v.content), now), v.codec ?: "avc1.4d401f", v.bitrate.takeIf { it > 0 } ?: 2_000_000,
                    v.initStart, v.initEnd, v.indexStart, v.indexEnd, v.width, height(v), v.fps),
                CastPart(Resolved(a.content, "audio/mp4", ua(a.content), now), a.codec ?: "mp4a.40.2", a.bitrate.takeIf { it > 0 } ?: 128_000,
                    a.initStart, a.initEnd, a.indexStart, a.indexEnd, 0, 0, 0),
                info.duration, now,
            )
            Log.i(TAG, "TV $id: video itag ${v.itag} ${height(v)}p ${v.codec}, audio itag ${a.itag}")
            dcache[id] = d
            if (dcache.size > 30) dcache.entries.minByOrNull { it.value.at }?.let { dcache.remove(it.key) }
            return d
        }
    }

    /** Índice DASH para la TV: las partes van por el teléfono (misma clave en la dirección) */
    private fun castManifest(id: String): String {
        val d = resolveCast(id, fresh = false)
        val base = castBase() ?: throw IllegalStateException("sin Wi-Fi")
        fun esc(s: String) = s.replace("&", "&amp;").replace("\"", "&quot;").replace("<", "&lt;")
        val v = d.video
        val a = d.audio
        val dur = if (d.duration > 0) "mediaPresentationDuration=\"PT${d.duration}S\" " else ""
        return """<?xml version="1.0" encoding="UTF-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static" ${dur}minBufferTime="PT2S">
<Period>
<AdaptationSet id="0" contentType="video" mimeType="video/mp4" subsegmentAlignment="true" subsegmentStartsWithSAP="1">
<Representation id="v" codecs="${esc(v.codec)}" bandwidth="${v.bitrate}"${if (v.w > 0) " width=\"${v.w}\"" else ""}${if (v.h > 0) " height=\"${v.h}\"" else ""}${if (v.fps > 0) " frameRate=\"${v.fps}\"" else ""}>
<BaseURL>${esc("$base/cv/$id")}</BaseURL>
<SegmentBase indexRange="${v.idxS}-${v.idxE}"><Initialization range="${v.initS}-${v.initE}"/></SegmentBase>
</Representation>
</AdaptationSet>
<AdaptationSet id="1" contentType="audio" mimeType="audio/mp4" lang="und" subsegmentAlignment="true" subsegmentStartsWithSAP="1">
<Representation id="a" codecs="${esc(a.codec)}" bandwidth="${a.bitrate}" audioSamplingRate="44100">
<AudioChannelConfiguration schemeIdUri="urn:mpeg:dash:23003:3:audio_channel_configuration:2011" value="2"/>
<BaseURL>${esc("$base/ca/$id")}</BaseURL>
<SegmentBase indexRange="${a.idxS}-${a.idxE}"><Initialization range="${a.initS}-${a.initE}"/></SegmentBase>
</Representation>
</AdaptationSet>
</Period>
</MPD>
"""
    }

    // ===== Video para el reloj =====
    // YouTube casi ya no da el MP4 con imagen y sonido juntos: entonces va la imagen sola en baja
    // resolución (H.264 ≤ 360p, la que los relojes reproducen sin esfuerzo) y el sonido aparte;
    // el reloj los reproduce juntos.
    class WatchVideo(val video: String, val videoUa: String, val audio: String, val audioUa: String, val lanVideo: String, val lanAudio: String)
    private val wcache = ConcurrentHashMap<String, Resolved>()

    private fun resolveWatch(id: String, fresh: Boolean): Pair<Resolved, Boolean> {
        val hit = wcache[id]
        if (!fresh && hit != null && System.currentTimeMillis() - hit.at < 3 * 60 * 60 * 1000) return hit to (hit.mime == "muxed")
        val info = streamInfo(id, fresh)
        fun height(v: org.schabi.newpipe.extractor.stream.VideoStream) = v.resolution.filter { it.isDigit() }.take(4).toIntOrNull() ?: 0
        val loc: Localization? = null
        fun ua(url: String) = if (YoutubeParsingHelper.isVisionOsStreamingUrl(url)) YoutubeParsingHelper.getVisionOsUserAgent(loc) else OkDownloader.USER_AGENT
        // 1) Imagen y sonido juntos (si YouTube aún lo da), hasta 360p
        val muxed = info.videoStreams.filter { !it.isVideoOnly && it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP && it.format == MediaFormat.MPEG_4 }
        val m = muxed.filter { height(it) in 1..360 }.maxByOrNull { height(it) } ?: muxed.minByOrNull { height(it) }
        if (m != null) {
            val r = Resolved(m.content, "muxed", ua(m.content), System.currentTimeMillis())
            wcache[id] = r
            return r to true
        }
        // 2) Imagen sola: H.264 (avc1) en MP4, la más grande hasta 360p (si no, la más chica)
        val only = info.videoOnlyStreams.filter { it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP && it.format == MediaFormat.MPEG_4 }
        // AV1 (itag 394–402, 694–702) va en MP4 pero los relojes no lo decodifican: se prefiere H.264
        val avc = only.filter { it.itag !in 394..402 && it.itag !in 694..702 }.ifEmpty { only }
        val v = avc.filter { height(it) in 1..360 }.maxByOrNull { height(it) } ?: avc.minByOrNull { height(it) }
            ?: throw IllegalStateException("YouTube no entregó video para este tema")
        val r = Resolved(v.content, "video/mp4", ua(v.content), System.currentTimeMillis())
        wcache[id] = r
        return r to false
    }

    /** Lo que necesita el reloj: directo de YouTube y, por si no entra directo, por el Wi-Fi del teléfono */
    fun videoForWatch(id: String): WatchVideo {
        val (v, muxed) = resolveWatch(id, fresh = false)
        val base = castBase()
        if (muxed) return WatchVideo(v.url, v.userAgent, "", "", base?.let { "$it/wv/$id" } ?: "", "")
        val a = resolve(id)
        return WatchVideo(v.url, v.userAgent, a.url, a.userAgent, base?.let { "$it/wv/$id" } ?: "", base?.let { "$it/yt/$id" } ?: "")
    }

    // ===== Servidor para la TV =====
    // La TV (Chromecast) no puede entrar al servidor interno del teléfono (127.0.0.1): este otro
    // escucha en la red de la casa, solo con una clave al azar en la dirección (/c/CLAVE/…).
    private var castServer: NanoHTTPD? = null
    val castToken: String = java.util.UUID.randomUUID().toString().replace("-", "").take(16)
    @Volatile var castPort: Int = 0
        private set

    fun startCastServer(): Boolean {
        if (castServer != null) return true
        return runCatching {
            val s = object : NanoHTTPD(0) {
                override fun serve(session: IHTTPSession): Response {
                    val prefix = "/c/$castToken"
                    if (!session.uri.startsWith("$prefix/")) return newFixedLengthResponse(Response.Status.FORBIDDEN, "text/plain", "no")
                    return handle(session, session.uri.removePrefix(prefix))
                }
            }
            s.start(NanoHTTPD.SOCKET_READ_TIMEOUT, true)
            castServer = s
            castPort = s.listeningPort
            true
        }.getOrDefault(false)
    }

    /** IP del teléfono en la red de la casa (Wi-Fi) */
    fun lanIp(): String? = runCatching {
        java.net.NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && !it.isLoopback }
            .flatMap { it.inetAddresses.toList() }
            .filterIsInstance<java.net.Inet4Address>()
            .firstOrNull { it.isSiteLocalAddress }?.hostAddress
    }.getOrNull()

    /** Dirección base para la TV: http://IP:PUERTO/c/CLAVE */
    fun castBase(): String? {
        if (!startCastServer()) return null
        val ip = lanIp() ?: return null
        return "http://$ip:$castPort/c/$castToken"
    }

    // ===== Lista lista de antemano =====
    // Mientras suena una canción, la app pide preparar las que vienen (hasta ~15): de cada una se
    // busca su audio y se descarga el comienzo (~25 s, en memoria). Al cambiar de tema empieza a
    // sonar al instante. Se preparan de a una (no le quitan conexión a la que suena), en orden.
    private class Head(val bytes: ByteArray, val total: Long, val mime: String, val at: Long)
    private val heads = ConcurrentHashMap<String, Head>()
    private const val HEAD_BYTES = 512L * 1024
    private const val MAX_HEADS = 20
    private val prefetchQueue = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val prefetchPending: MutableSet<String> = ConcurrentHashMap.newKeySet()

    // La canción que sigue se baja ENTERA (no solo su comienzo): si la señal cae (túnel, ascensor,
    // zona con poca cobertura) suena completa sin internet y sin cortes. Es lo mismo que se gastaría
    // al escucharla. Tope por canción y de memoria total (lo demás queda en el almacenamiento)
    private const val FULL_MAX = 16L * 1024 * 1024
    private const val MEM_MAX = 48L * 1024 * 1024

    private fun keepRoom(extra: Long = HEAD_BYTES) {
        while (heads.size >= MAX_HEADS) heads.entries.minByOrNull { it.value.at }?.let { heads.remove(it.key) } ?: break
        while (heads.values.sumOf { it.bytes.size.toLong() } + extra > MEM_MAX) heads.entries.minByOrNull { it.value.at }?.let { heads.remove(it.key) } ?: break
    }

    /** Lee hasta [max] bytes; si la conexión se corta a mitad, devuelve lo que alcanzó a bajar */
    private fun java.io.InputStream.readUpTo(max: Long, stop: () -> Boolean = { false }): ByteArray {
        val out = java.io.ByteArrayOutputStream(minOf(max, 4L * 1024 * 1024).toInt())
        val buf = ByteArray(32 * 1024)
        try {
            while (out.size() < max) {
                if (stop()) break
                val n = read(buf, 0, minOf(buf.size.toLong(), max - out.size()).toInt())
                if (n < 0) break
                out.write(buf, 0, n)
            }
        } catch (e: java.io.IOException) {
            Log.w(TAG, "Descarga cortada en ${out.size()} bytes: ${e.message}")
        }
        return out.toByteArray()
    }

    // ===== Precarga de la imagen de los videos =====
    // Como el audio: se deja lista la información del video y su comienzo (~2 MB), así al tocar
    // «Video» (o al pasar al siguiente video) la imagen aparece al instante
    private val vheads = ConcurrentHashMap<String, Head>()
    private val videoQueue = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val videoPending: MutableSet<String> = ConcurrentHashMap.newKeySet()
    private const val VIDEO_HEAD = 2L * 1024 * 1024

    fun prefetchVideo(id: String, maxH: Int) {
        if (!Regex("^[A-Za-z0-9_-]{11}$").matches(id)) return
        val h = maxH.coerceIn(144, 4320)
        val key = "$id@$h"
        vheads[key]?.let { if (System.currentTimeMillis() - it.at < HEAD_TTL) return }
        if (!videoPending.add(key)) return
        videoQueue.execute {
            try {
                android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
                // (mientras se pide una canción para sonar ya, la conexión es para ella)
                var waited = 0
                while (foreground.get() > 0 && waited < 15_000) {
                    Thread.sleep(200)
                    waited += 200
                }
                val r = resolvePhoneVideo(id, h, fresh = false)
                val conn = (URL(r.url).openConnection() as HttpURLConnection).apply {
                    setRequestProperty("User-Agent", r.userAgent)
                    setRequestProperty("Range", "bytes=0-${VIDEO_HEAD - 1}")
                    connectTimeout = 8000
                    readTimeout = 15000
                }
                if (conn.responseCode == 200 || conn.responseCode == 206) {
                    val total = conn.getHeaderField("Content-Range")?.substringAfter('/')?.toLongOrNull()
                        ?: conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
                    val bytes = conn.inputStream.use { it.readUpTo(VIDEO_HEAD) }
                    if (bytes.isNotEmpty() && total > 0) {
                        vheads[key] = Head(bytes, total, r.mime, System.currentTimeMillis())
                        // Solo los últimos 4 videos preparados (memoria acotada)
                        while (vheads.size > 4) vheads.entries.minByOrNull { it.value.at }?.let { vheads.remove(it.key) } ?: break
                    }
                }
                conn.disconnect()
                Log.i(TAG, "Video preparado $key")
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo preparar el video $key: ${e.message}")
            } finally {
                videoPending.remove(key)
            }
        }
    }

    /** La siguiente canción: ya, en su propio hilo y con prioridad normal (es la que suena después) */
    fun prefetch(id: String) = prefetchYt(id, urgent = true)

    /** El resto de la lista: en fila, de a una y con prioridad baja (no le quita nada a lo que suena) */
    fun prefetchLater(id: String) = prefetchYt(id, urgent = false)

    private val urgentPending: MutableSet<String> = ConcurrentHashMap.newKeySet()

    // Lista vigente: cada vez que suena otra canción la página manda su lista nueva (la que sigue
    // primero). Lo que quedó en fila de listas anteriores ya no se prepara (al adelantar varias
    // seguidas se juntaban decenas y le quitaban internet a la canción que se quería escuchar)
    @Volatile private var listGen = 0
    private val wantedGen = ConcurrentHashMap<String, Int>()

    // Canciones que se piden para sonar YA y aún no tienen su comienzo: mientras tanto, la fila
    // de segundo plano espera (toda la conexión para la que se quiere escuchar)
    private val foreground = java.util.concurrent.atomic.AtomicInteger(0)

    // Canción que se pidió para sonar y el teléfono todavía está buscando (sin error): la página
    // espera en vez de cambiarla por el audio de internet (más lento) y empezar todo de nuevo
    private val working = ConcurrentHashMap<String, Long>()
    fun isWorking(id: String): Boolean = working[id]?.let { System.currentTimeMillis() - it < 45_000 } == true

    private fun fresh(key: String): Boolean = hasHead(key)

    /** ¿Ya está entera (o hasta el tope)? La que sigue se completa aunque ya tuviera su comienzo */
    private fun complete(key: String): Boolean = headOf(key)?.let { h -> h.total > 0 && h.bytes.size >= minOf(h.total, FULL_MAX) } ?: false

    private fun prefetchYt(id: String, urgent: Boolean) {
        if (!Regex("^[A-Za-z0-9_-]{11}$").matches(id)) return
        if (urgent) listGen++ else wantedGen[id] = listGen
        val ready = { if (urgent) complete(id) else fresh(id) }
        if (ready()) return
        val work = Runnable {
            if (ready()) return@Runnable
            // Mientras otra canción se pide para sonar ya, se espera: todo el procesador y la
            // conexión para ella (antes la que sigue se buscaba y bajaba entera, 16 MB, a la vez que
            // la que se tocó, y esa tardaba hasta 30 s en sonar, sobre todo al abrir la app o al
            // poner una lista en aleatorio)
            if (!urgent && wantedGen[id] != listGen) return@Runnable
            var waited = 0
            while (foreground.get() > 0 && waited < 20_000) {
                // Es justo la que se pidió para sonar: de ella se encarga ese pedido
                if (working.containsKey(id)) return@Runnable
                Thread.sleep(200)
                waited += 200
            }
            if (!urgent && wantedGen[id] != listGen) return@Runnable
            if (ready()) return@Runnable
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
            runCatching {
                // Con prioridad baja; si justo esta se pide para sonar, se le sube (resolve)
                val r = resolve(id, background = true)
                // La que sigue (urgent): entera, hasta 16 MB (YouTube entrega de a 8 MB por pedido).
                // El resto de la lista: solo su comienzo (~30 s)
                val want = if (urgent) FULL_MAX else HEAD_BYTES
                val out = java.io.ByteArrayOutputStream()
                var total = -1L
                var pos = 0L
                // Se pidió una canción para sonar ya: se deja de bajar esta (se guarda lo que alcanzó)
                val giveWay = { foreground.get() > 0 }
                while (pos < want) {
                    if (giveWay()) break
                    val from = pos
                    val end = minOf(want, pos + CHUNK) - 1
                    val conn = (URL(r.url).openConnection() as HttpURLConnection).apply {
                        setRequestProperty("User-Agent", r.userAgent)
                        setRequestProperty("Range", "bytes=$pos-$end")
                        connectTimeout = 8000
                        readTimeout = 15000
                    }
                    if (conn.responseCode != 200 && conn.responseCode != 206) {
                        conn.disconnect()
                        break
                    }
                    if (total < 0) total = conn.getHeaderField("Content-Range")?.substringAfter('/')?.toLongOrNull()
                        ?: conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
                    val part = conn.inputStream.use { it.readUpTo(end - pos + 1, giveWay) }
                    conn.disconnect()
                    out.write(part)
                    pos += part.size
                    // Se cortó la señal (llegó menos de lo pedido) o ya está entera
                    if (part.size.toLong() < end - from + 1 || (total in 1..pos)) break
                }
                val bytes = out.toByteArray()
                // (Cortada antes de juntar un comienzo útil: no se guarda; se prepara otra vez después)
                if (bytes.isNotEmpty() && (bytes.size >= MIN_HEAD || (total in 1..bytes.size.toLong()))) {
                    keepRoom(bytes.size.toLong())
                    val h = Head(bytes, total, r.mime, System.currentTimeMillis())
                    heads[id] = h
                    if (total > 0) saveHead(id, h)
                    Log.i(TAG, "Preparada $id: ${bytes.size / 1024} KB de ${total / 1024} KB")
                }
            }.onFailure { Log.w(TAG, "No se pudo preparar $id: ${it.message}") }
        }
        if (urgent) {
            if (!urgentPending.add(id)) return
            Thread {
                try { work.run() } finally { urgentPending.remove(id) }
            }.start()
        } else {
            if (!prefetchPending.add(id)) return
            prefetchQueue.execute {
                try { work.run() } finally { prefetchPending.remove(id) }
            }
        }
    }

    fun fileAllowed(u: String): Boolean = runCatching {
        val url = URL(u)
        url.protocol == "https" && (url.host == "archive.org" || url.host.endsWith(".archive.org"))
    }.getOrDefault(false)

    /** [end] null: hasta el final del archivo */
    private fun openRange(url: String, start: Long, end: Long?, ua: String = OkDownloader.USER_AGENT): HttpURLConnection =
        (URL(url).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", ua)
            setRequestProperty("Range", "bytes=$start-${end ?: ""}")
            connectTimeout = 15000
            readTimeout = 30000
        }

    /** Dejar listo el comienzo de un archivo (la siguiente canción de un disco de archive.org) */
    fun prefetchFile(u: String) {
        if (!fileAllowed(u)) return
        val key = "u:$u"
        val hit = heads[key]
        if (hit != null && System.currentTimeMillis() - hit.at < 60 * 60 * 1000) return
        if (!prefetchPending.add(key)) return
        prefetchQueue.execute {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
            runCatching {
                val conn = openRange(u, 0, HEAD_BYTES - 1)
                if (conn.responseCode == 200 || conn.responseCode == 206) {
                    val total = conn.getHeaderField("Content-Range")?.substringAfter('/')?.toLongOrNull()
                        ?: conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
                    val mime = conn.contentType ?: "audio/mpeg"
                    val bytes = conn.inputStream.use { it.readNBytesCompat(HEAD_BYTES.toInt()) }
                    keepRoom()
                    heads[key] = Head(bytes, total, mime, System.currentTimeMillis())
                }
                conn.disconnect()
            }.onFailure { Log.w(TAG, "No se pudo preparar $u: ${it.message}") }
            prefetchPending.remove(key)
        }
    }

    /**
     * Un archivo de archive.org desde [pos] hasta el final. Si la conexión se corta a mitad (señal
     * débil, archive.org que cierra), se reconecta sola desde el mismo byte, sin que el reproductor
     * se entere (antes la canción se cortaba y pasaba a la siguiente)
     */
    private class FileRest(val u: String, var pos: Long, val total: Long, first: HttpURLConnection? = null) : java.io.InputStream() {
        private var conn: HttpURLConnection? = first
        private var inner: java.io.InputStream? = null
        private var fails = 0
        private var failSince = 0L
        @Volatile private var closed = false

        private fun open(): java.io.InputStream {
            conn?.let { c ->
                // (la primera conexión, ya abierta para saber el tamaño)
                if (inner == null) return c.inputStream.also { inner = it }
            }
            val c = AudioServer.openRange(u, pos, null)
            val code = c.responseCode
            // (200 desde más allá del byte 0: archive.org no hizo caso al rango, mandaría desde el inicio)
            if (code != 206 && !(code == 200 && pos == 0L)) {
                c.disconnect()
                throw java.io.IOException("archive.org respondió $code")
            }
            conn = c
            return c.inputStream.also { inner = it }
        }

        private fun drop() {
            runCatching { inner?.close() }
            runCatching { conn?.disconnect() }
            inner = null
            conn = null
        }

        override fun read(): Int {
            val b = ByteArray(1)
            val n = read(b, 0, 1)
            return if (n <= 0) -1 else b[0].toInt() and 0xff
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (len == 0) return 0
            while (true) {
                if (closed) throw java.io.IOException("cerrado")
                if (pos >= total) return -1
                try {
                    val s = inner ?: open()
                    val n = s.read(b, off, minOf(len.toLong(), total - pos).toInt())
                    if (n < 0) throw java.io.IOException("archive.org cortó en $pos de $total")
                    pos += n
                    fails = 0
                    failSince = 0L
                    return n
                } catch (e: java.io.IOException) {
                    drop()
                    val now = System.currentTimeMillis()
                    if (failSince == 0L) failSince = now
                    // (unos 40 s sin lograrlo: error, y el reproductor lo intenta por su cuenta)
                    if (closed || ++fails > 8 || now - failSince > 40_000) throw e
                    Log.w(AudioServer.TAG, "archive.org se cortó en $pos de $total: reconecta (${e.message})")
                    Thread.sleep(minOf(400L * fails, 3000L))
                }
            }
        }

        override fun close() {
            closed = true
            drop()
        }
    }

    /**
     * El resto de una canción desde YouTube, de [from] al final, pedido de a tramos de 8 MB (YouTube
     * no entrega pedazos más grandes) y recién cuando se llega a leerlo.
     */
    /**
     * El audio de una canción desde YouTube, de [pos] hasta el final, por tramos. Si la conexión se
     * cae o se corta a mitad (señal débil, cambio de antena o de Wi-Fi a datos, YouTube que cierra
     * una conexión quieta), se reconecta solo desde el mismo byte, sin que el reproductor se entere.
     * Antes el error llegaba al reproductor: se oía un corte y la canción se retomaba.
     */
    private class NetRest(
        val id: String, var pos: Long, val total: Long, val background: Boolean,
        first: HttpURLConnection? = null, firstEnd: Long = -1L,
    ) : java.io.InputStream() {
        private var inner: java.io.InputStream? = null
        private var conn: HttpURLConnection? = null
        private var chunkEnd = -1L
        @Volatile private var closed = false

        init {
            if (first != null) {
                conn = first
                inner = first.inputStream
                chunkEnd = firstEnd
            }
        }

        /** Tipo del audio (de la última dirección usada) */
        var mime: String = "audio/mp4"
            private set

        /** Abre ya la primera conexión (para contestarle al reproductor con error si no se puede) */
        fun prime() {
            if (inner == null) open()
        }

        private fun connect(url: String, ua: String, from: Long, end: Long): HttpURLConnection =
            (URL(url).openConnection() as HttpURLConnection).apply {
                setRequestProperty("User-Agent", ua)
                setRequestProperty("Range", "bytes=$from-$end")
                connectTimeout = 8000
                // Conexión colgada (no se corta pero no llega nada, típico de la señal móvil):
                // a los 6 s sin recibir nada se reconecta. Solo cuenta mientras se espera
                // audio; con el reproductor lleno no se lee y no corre
                readTimeout = 6000
            }

        /** Total del archivo según la respuesta (206) */
        private fun totalOf(c: HttpURLConnection): Long? = c.getHeaderField("Content-Range")?.substringAfter('/')?.toLongOrNull()

        /**
         * Abre la conexión desde [pos] (reintenta unos 25 s). Siempre del MISMO archivo que lo ya
         * entregado al reproductor: si YouTube ofrece otra versión (otro tamaño), sus bytes no le
         * calzan. Si YouTube niega el resto (403), se pide al tiro otra dirección; si la niega
         * también, se pide desde el byte 0 saltando lo ya entregado; si tampoco, se usa otra pista
         * con el mismo archivo. Antes se insistía 25 s con la misma: al terminarse el comienzo
         * guardado (~30 s) la canción se cortaba y pasaba a la siguiente, cada vez que se ponía
         */
        private fun open() {
            if (AudioServer.isChanged(id, total)) throw AudioServer.AudioChangedException("cambió el audio")
            val started = System.currentTimeMillis()
            var attempt = 0
            var mismatches = 0
            var forbidden = 0
            var freshNext = false
            var forceNext = false
            while (true) {
                if (closed) throw java.io.IOException("cerrado")
                if (attempt > 12 || System.currentTimeMillis() - started > 30_000) throw java.io.IOException("sin audio")
                val end = minOf(total - 1, pos + AudioServer.CHUNK - 1)
                val r = runCatching { AudioServer.resolve(id, fresh = freshNext || (attempt > 0 && attempt % 2 == 0), background = background, wantTotal = total, force = forceNext) }.getOrNull()
                freshNext = false
                forceNext = false
                if (r != null) {
                    mime = r.mime
                    // (YouTube ya negó pedir desde la mitad esta canción: se pide desde el comienzo)
                    if (!AudioServer.zeroOnly(id) || pos == 0L || !openFromZero(r, end)) {
                        val c = connect(r.url, r.userAgent, pos, end)
                        val code = runCatching { c.responseCode }.getOrDefault(-1)
                        val got = if (code == 206) totalOf(c) else null
                        if (got != null && got != total) {
                            // Otra versión del archivo: se busca otra vez (puede haber otra pista con el
                            // mismo); a la 3ª se descarta el comienzo y el reproductor recarga la canción
                            // desde su segundo (lee el archivo nuevo desde el principio)
                            c.disconnect()
                            AudioServer.cache.remove(id)
                            if (++mismatches >= 3) {
                                AudioServer.fileChanged(id, total)
                                throw AudioServer.AudioChangedException("cambió el audio")
                            }
                            freshNext = true
                            forceNext = mismatches >= 2
                            attempt++
                            continue
                        }
                        if (code == 206 || (code == 200 && pos == 0L)) {
                            conn = c
                            inner = c.inputStream
                            chunkEnd = end
                            return
                        }
                        c.disconnect()
                        if (code == 403 || code == 410) {
                            AudioServer.cache.remove(id)
                            forbidden++
                            if (forbidden == 1) {
                                freshNext = true
                                forceNext = true
                                attempt++
                                continue
                            }
                            // Negado también con dirección nueva: desde el byte 0
                            if (pos > 0 && openFromZero(r, end)) {
                                AudioServer.markZeroOnly(id)
                                return
                            }
                            // Pista bloqueada: se usa otra con el mismo archivo, si hay
                            AudioServer.blockStream(id, r.url)
                            if (AudioServer.blockedAll(id, total)) {
                                AudioServer.fileChanged(id, total)
                                throw AudioServer.AudioChangedException("pista bloqueada")
                            }
                            freshNext = true
                            forceNext = true
                            attempt++
                            continue
                        }
                    } else return
                }
                attempt++
                if (attempt > 10 || System.currentTimeMillis() - started > 25_000) throw java.io.IOException("sin audio")
                Thread.sleep(minOf(3000L, 300L * attempt))
            }
        }

        /** Pide desde el byte 0 y salta lo ya entregado (YouTube que niega pedir desde la mitad) */
        private fun openFromZero(r: AudioServer.Resolved, end: Long): Boolean {
            // (Una canción muy larga: saltar tanto no conviene)
            if (pos > 24L * 1024 * 1024) return false
            val c = connect(r.url, r.userAgent, 0, end)
            val code = runCatching { c.responseCode }.getOrDefault(-1)
            val got = if (code == 206) totalOf(c) else if (code == 200) c.contentLengthLong.takeIf { it > 0 } else null
            if ((code != 206 && code != 200) || got != total) {
                c.disconnect()
                return false
            }
            return try {
                val inp = c.inputStream
                val buf = ByteArray(64 * 1024)
                var skipped = 0L
                while (skipped < pos) {
                    if (closed) throw java.io.IOException("cerrado")
                    val n = inp.read(buf, 0, minOf(buf.size.toLong(), pos - skipped).toInt())
                    if (n < 0) throw java.io.IOException("cortado al saltar")
                    skipped += n
                }
                conn = c
                inner = inp
                chunkEnd = end
                Log.i(TAG, "Resto de $id desde el comienzo (YouTube negó pedirlo desde $pos)")
                true
            } catch (e: java.io.IOException) {
                c.disconnect()
                if (closed) throw e
                false
            }
        }

        override fun read(): Int {
            val b = ByteArray(1)
            return if (read(b, 0, 1) <= 0) -1 else b[0].toInt() and 0xff
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (len == 0) return 0
            var stuckSince = 0L
            var reopens = 0
            while (true) {
                if (pos >= total) return -1
                if (closed) throw java.io.IOException("cerrado")
                if (inner == null || pos > chunkEnd) {
                    closeConn()
                    open()
                }
                val max = minOf(len.toLong(), chunkEnd - pos + 1).toInt()
                val n = try {
                    inner!!.read(b, off, max)
                } catch (e: java.io.IOException) {
                    if (closed) throw e
                    -2
                }
                if (n > 0) {
                    pos += n
                    return n
                }
                // Fin normal del tramo: se pide el siguiente
                if (n == -1 && pos > chunkEnd) continue
                // Se cayó o se cortó antes de tiempo: se reconecta desde el mismo byte
                closeConn()
                val now = System.currentTimeMillis()
                if (stuckSince == 0L) stuckSince = now
                reopens++
                Log.w(TAG, "Conexión del audio caída en $pos/$total ($id): se reconecta ($reopens)")
                if (now - stuckSince > 25_000 || reopens > 12) throw java.io.IOException("audio cortado")
                Thread.sleep(minOf(2000L, 150L * reopens))
            }
        }

        private fun closeConn() {
            runCatching { inner?.close() }
            runCatching { conn?.disconnect() }
            inner = null
            conn = null
        }

        override fun close() {
            closed = true
            closeConn()
        }
    }

    /** El comienzo guardado y después el resto de la canción desde YouTube (se pide al llegar ahí) */
    private fun serveHeadThenNet(id: String, head: Head, start: Long, ranged: Boolean, background: Boolean): NanoHTTPD.Response {
        val from = head.bytes.size.toLong()
        // Mientras suena el comienzo, ya se busca la dirección del resto (antes se buscaba recién al
        // terminarse el comienzo: con señal lenta, la canción quedaba muda esperando)
        if (cache[id]?.let { System.currentTimeMillis() - it.at < 3 * 60 * 60 * 1000 } != true) {
            Thread { runCatching { resolve(id, background = background, wantTotal = head.total) } }.start()
        }
        val rest = NetRest(id, from, head.total, background)
        val first = java.io.ByteArrayInputStream(head.bytes, start.toInt(), (head.bytes.size - start).toInt())
        val len = head.total - start
        val res = NanoHTTPD.newFixedLengthResponse(
            if (ranged) NanoHTTPD.Response.Status.PARTIAL_CONTENT else NanoHTTPD.Response.Status.OK,
            head.mime, java.io.SequenceInputStream(first, rest), len
        )
        if (ranged) res.addHeader("Content-Range", "bytes $start-${head.total - 1}/${head.total}")
        return cors(res)
    }

    private fun serveHead(head: Head, start: Long, reqEnd: Long?): NanoHTTPD.Response {
        val last = minOf(reqEnd ?: Long.MAX_VALUE, head.bytes.size.toLong() - 1)
        val slice = head.bytes.copyOfRange(start.toInt(), (last + 1).toInt())
        val res = NanoHTTPD.newFixedLengthResponse(
            NanoHTTPD.Response.Status.PARTIAL_CONTENT, head.mime, java.io.ByteArrayInputStream(slice), slice.size.toLong()
        )
        res.addHeader("Content-Range", "bytes $start-$last/${head.total}")
        return cors(res)
    }

    private fun streamFile(u: String, rangeHeader: String?): NanoHTTPD.Response {
        val start = Regex("bytes=(\\d+)-(\\d*)").find(rangeHeader ?: "")?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val reqEnd = Regex("bytes=(\\d+)-(\\d+)").find(rangeHeader ?: "")?.groupValues?.get(2)?.toLongOrNull()
        val head = heads["u:$u"]
        val ranged = rangeHeader != null
        if (head != null && start < head.bytes.size && head.total > 0) {
            // Pedido hasta el final (el reproductor del teléfono pide así): el comienzo guardado y,
            // pegado, el resto desde archive.org. Antes se entregaba solo el comienzo (512 KB, ~30 s)
            // y el reproductor creía que la canción terminaba ahí: saltaba a la siguiente
            if (reqEnd == null && head.total > head.bytes.size) {
                val first = java.io.ByteArrayInputStream(head.bytes, start.toInt(), (head.bytes.size - start).toInt())
                val rest = FileRest(u, head.bytes.size.toLong(), head.total)
                val res = NanoHTTPD.newFixedLengthResponse(
                    if (ranged) NanoHTTPD.Response.Status.PARTIAL_CONTENT else NanoHTTPD.Response.Status.OK,
                    head.mime, java.io.SequenceInputStream(first, rest), head.total - start
                )
                if (ranged) res.addHeader("Content-Range", "bytes $start-${head.total - 1}/${head.total}")
                return cors(res)
            }
            return serveHead(head, start, reqEnd)
        }
        // Sin comienzo guardado y pedido hasta el final: todo el archivo de una vez (antes se
        // entregaban 8 MB y una canción larga o de alta calidad «terminaba» a mitad y saltaba)
        if (reqEnd == null) {
            val conn = openRange(u, start, null)
            val code = conn.responseCode
            val total = if (code == 206) conn.getHeaderField("Content-Range")?.substringAfter('/')?.toLongOrNull()
                else if (code == 200 && start == 0L) conn.getHeaderField("Content-Length")?.toLongOrNull() else null
            if (total != null && total > start) {
                val res = NanoHTTPD.newFixedLengthResponse(
                    if (ranged) NanoHTTPD.Response.Status.PARTIAL_CONTENT else NanoHTTPD.Response.Status.OK,
                    conn.contentType ?: "audio/mpeg", FileRest(u, start, total, conn), total - start
                )
                if (ranged) res.addHeader("Content-Range", "bytes $start-${total - 1}/$total")
                return cors(res)
            }
            conn.disconnect()
        }
        val end = minOf(reqEnd ?: Long.MAX_VALUE, start + CHUNK - 1)
        val conn = openRange(u, start, end)
        val code = conn.responseCode
        if (code != 200 && code != 206) {
            conn.disconnect()
            throw IllegalStateException("archive.org respondió $code")
        }
        val length = conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
        val total = conn.getHeaderField("Content-Range")?.substringAfter('/')?.toLongOrNull()
        val res = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.PARTIAL_CONTENT, conn.contentType ?: "audio/mpeg", conn.inputStream, length)
        if (length >= 0) res.addHeader("Content-Range", "bytes $start-${start + length - 1}/${total ?: "*"}")
        return cors(res)
    }

    private fun java.io.InputStream.readNBytesCompat(max: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (out.size() < max) {
            val n = read(buf, 0, minOf(buf.size, max - out.size()))
            if (n < 0) break
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private fun stream(id: String, rangeHeader: String?, retry: Boolean, background: Boolean = false, video: Boolean = false, watch: Boolean = false, castPart: String = ""): NanoHTTPD.Response {
        // Rango pedido por el reproductor (o desde el inicio), en tramos
        val start = Regex("bytes=(\\d+)-(\\d*)").find(rangeHeader ?: "")?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val reqEnd = Regex("bytes=(\\d+)-(\\d+)").find(rangeHeader ?: "")?.groupValues?.get(2)?.toLongOrNull()

        // Imagen del video ya preparada (precarga): su comienzo sale al instante desde la memoria
        if (castPart.startsWith("m")) {
            val vh = vheads["$id@${castPart.drop(1)}"]
            if (vh != null && start < vh.bytes.size && vh.total > 0 && System.currentTimeMillis() - vh.at < HEAD_TTL) return serveHead(vh, start, reqEnd)
        }
        // Comienzo ya descargado: se entrega al instante desde la memoria
        val head = if (video || watch || castPart.isNotEmpty()) null else headOf(id)
        if (head != null && start < head.bytes.size && usable(head)) {
            if (start == 0L && !background) noteStart(id, "precargada", 0, false, 0)
            if (start == 0L && reqEnd == null) noteServed(id, head.total)
            // Pedido hasta el final (o sin rango, como el reproductor del teléfono): se entrega el
            // comienzo guardado y, pegado, el resto desde YouTube. Antes se entregaba solo el
            // comienzo (~30 s) y el reproductor del teléfono creía que la canción terminaba ahí
            // y saltaba a la siguiente
            if (reqEnd == null && head.total > head.bytes.size) return serveHeadThenNet(id, head, start, rangeHeader != null, background)
            return serveHead(head, start, reqEnd)
        }
        val plainAudio = !(video || watch || castPart.isNotEmpty() || background)
        if (plainAudio) {
            foreground.incrementAndGet()
            working[id] = System.currentTimeMillis()
            if (start == 0L) runCatching { RadioRelay.releaseUnused() }
        }
        try {
            return streamNet(id, start, reqEnd, rangeHeader, retry, background, video, watch, castPart)
        } finally {
            if (plainAudio) {
                foreground.decrementAndGet()
                working.remove(id)
            }
        }
    }

    // ===== Medición del arranque (Configuración → Velocidad de arranque) =====
    // Por canción: de dónde salió el comienzo, cuánto tardó en sacar la dirección del audio (y si
    // ya la tenía guardada) y cuánto tardó YouTube en contestar. Solo el primer pedido (byte 0)
    private val starts = ConcurrentHashMap<String, String>()
    private fun noteStart(id: String, source: String, resolveMs: Long, resolvedCached: Boolean, netMs: Long) {
        starts[id] = org.json.JSONObject().apply {
            put("source", source)
            put("resolveMs", resolveMs)
            put("resolvedCached", resolvedCached)
            put("netMs", netMs)
            put("at", System.currentTimeMillis())
        }.toString()
        if (starts.size > 40) starts.keys.firstOrNull()?.let { starts.remove(it) }
    }
    fun startInfo(id: String): String = starts[id] ?: ""

    private fun streamNet(id: String, start: Long, reqEnd: Long?, rangeHeader: String?, retry: Boolean, background: Boolean, video: Boolean, watch: Boolean, castPart: String): NanoHTTPD.Response {
        val measure = start == 0L && retry && !background && !video && !watch && castPart.isEmpty()
        val audioOnly = !video && !watch && castPart.isEmpty()
        // Desde la mitad de una canción que el reproductor ya está recibiendo (se retoma tras un
        // corte): del MISMO archivo, o error. Antes se buscaba la dirección de nuevo y, si YouTube
        // entregaba otra versión, al reproductor le llegaban bytes de otro archivo y la canción
        // saltaba a la siguiente
        // (Solo el reproductor: pide hasta el final. Las descargas por partes piden con fin y no cambian)
        val want = if (audioOnly && start > 0 && reqEnd == null) servedTotal[id] ?: headOf(id)?.total?.takeIf { it > 0 } else null
        if (want != null && start < want) {
            val rest = NetRest(id, start, want, background)
            rest.prime()
            val res = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.PARTIAL_CONTENT, rest.mime, rest, want - start)
            res.addHeader("Content-Range", "bytes $start-${want - 1}/$want")
            return cors(res)
        }
        val hadResolved = measure && cache[id]?.let { System.currentTimeMillis() - it.at < 3 * 60 * 60 * 1000 } == true
        val t0 = System.currentTimeMillis()
        val r = if (castPart.startsWith("m")) resolvePhoneVideo(id, castPart.drop(1).toIntOrNull() ?: 480, fresh = !retry)
            else if (castPart.isNotEmpty()) resolveCast(id, fresh = !retry).let { if (castPart == "v") it.video.r else it.audio.r }
            else if (watch) resolveWatch(id, fresh = !retry).first.let { if (it.mime == "muxed") Resolved(it.url, "video/mp4", it.userAgent, it.at) else it }
            else if (video) resolveVideo(id, fresh = !retry) else resolve(id, fresh = !retry, background = background, wantTotal = want)
        // Pedido hasta el final: la canción entera (de a tramos de 8 MB por dentro). El reproductor
        // del teléfono creía que la canción terminaba al final del primer tramo
        val whole = reqEnd == null && !video && !watch && castPart.isEmpty()
        val end = minOf(reqEnd ?: Long.MAX_VALUE, start + CHUNK - 1)

        val conn = (URL(r.url).openConnection() as HttpURLConnection).apply {
            setRequestProperty("User-Agent", r.userAgent)
            setRequestProperty("Range", "bytes=$start-$end")
            // Un servidor de YouTube que no contesta se deja pronto y se pide otra dirección (antes
            // se esperaban hasta 30 s y la canción quedaba cargando)
            connectTimeout = 6000
            // La canción entera (audio para el reproductor): si se cuelga, la conexión se retoma sola
            // por dentro (NetRest), así que se puede esperar poco. Lo demás, como antes
            readTimeout = if (whole) 8000 else 30000
        }
        // Sin conexión con ese servidor de YouTube (se tardó o se cortó): se pide otra dirección del
        // audio (suele ser otro servidor) y se intenta otra vez
        val t1 = System.currentTimeMillis()
        val code = try {
            conn.responseCode.also { if (measure) noteStart(id, "red", t1 - t0, hadResolved, System.currentTimeMillis() - t1) }
        } catch (e: java.io.IOException) {
            conn.disconnect()
            if (!retry) throw e
            if (castPart.startsWith("m")) pcache.keys.filter { it.startsWith("$id@") }.forEach { pcache.remove(it) } else if (castPart.isNotEmpty()) dcache.remove(id) else if (watch) wcache.remove(id) else if (video) vcache.remove(id) else cache.remove(id)
            Thread.sleep(300)
            return stream(id, rangeHeader, retry = false, background = background, video = video, watch = watch, castPart = castPart)
        }
        if ((code == 403 || code == 410) && retry) {
            conn.disconnect()
            if (castPart.startsWith("m")) pcache.keys.filter { it.startsWith("$id@") }.forEach { pcache.remove(it) } else if (castPart.isNotEmpty()) dcache.remove(id) else if (watch) wcache.remove(id) else if (video) vcache.remove(id) else cache.remove(id)
            return stream(id, rangeHeader, retry = false, background = background, video = video, watch = watch, castPart = castPart)
        }
        if (code != 200 && code != 206) {
            conn.disconnect()
            throw IllegalStateException("YouTube respondió $code")
        }
        val length = conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
        val total = conn.getHeaderField("Content-Range")?.substringAfter('/')?.toLongOrNull()
        // (un pedazo de la mitad de otro archivo no le sirve al reproductor)
        if (want != null && total != null && total != want) {
            conn.disconnect()
            fileChanged(id, want)
            throw AudioChangedException("cambió el audio")
        }
        if (audioOnly && start == 0L && reqEnd == null && total != null) noteServed(id, total)
        // Hasta el final: este tramo y, pegado, el resto (el reproductor del teléfono no pide más)
        // (también el primer tramo: si se cae a mitad, se reconecta solo desde el mismo byte)
        if (whole && total != null && length > 0 && start + length <= total) {
            val all = NetRest(id, start, total, background, conn, start + length - 1)
            val res = NanoHTTPD.newFixedLengthResponse(if (rangeHeader == null) NanoHTTPD.Response.Status.OK else NanoHTTPD.Response.Status.PARTIAL_CONTENT, r.mime, all, total - start)
            if (rangeHeader != null) res.addHeader("Content-Range", "bytes $start-${total - 1}/$total")
            return cors(res)
        }
        if (whole && rangeHeader == null) return cors(NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.OK, r.mime, conn.inputStream, length))
        val res = NanoHTTPD.newFixedLengthResponse(NanoHTTPD.Response.Status.PARTIAL_CONTENT, r.mime, conn.inputStream, length)
        if (length >= 0) res.addHeader("Content-Range", "bytes $start-${start + length - 1}/${total ?: "*"}")
        return cors(res)
    }
}
