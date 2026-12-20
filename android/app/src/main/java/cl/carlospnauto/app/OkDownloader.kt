package cl.carlospnauto.app

import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException
import java.util.concurrent.TimeUnit

/** Conexión a internet para NewPipe Extractor */
class OkDownloader private constructor() : Downloader() {
    val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    /**
     * Solo para sacar el audio de YouTube (lo que se espera antes de que suene una canción). Antes
     * usaba la conexión de arriba: si la conexión guardada había muerto (cambio de Wi-Fi a datos,
     * señal que se va), cada pedido esperaba hasta 30 s sin respuesta y la canción tardaba casi un
     * minuto en sonar. Ahora: 10 s sin recibir nada es una conexión muerta, se revisa cada 5 s que
     * siga viva y se reintenta una vez con una conexión nueva
     */
    private val extract: OkHttpClient = client.newBuilder()
        .connectionPool(okhttp3.ConnectionPool())
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        .pingInterval(5, TimeUnit.SECONDS)
        .build()

    override fun execute(request: Request): Response {
        val builder = okhttp3.Request.Builder().url(request.url())
            .addHeader("User-Agent", USER_AGENT)
        val body = request.dataToSend()?.toRequestBody()
        builder.method(request.httpMethod(), body ?: if (request.httpMethod() == "POST") ByteArray(0).toRequestBody() else null)
        for ((name, values) in request.headers()) {
            builder.removeHeader(name)
            for (v in values) builder.addHeader(name, v)
        }
        val req = builder.build()
        return try {
            call(extract, req, request)
        } catch (e: java.io.IOException) {
            // Conexión colgada o caída: otra vez, con una conexión nueva (no la que falló)
            extract.connectionPool.evictAll()
            call(extract.newBuilder().connectionPool(okhttp3.ConnectionPool()).build(), req, request)
        }
    }

    private fun call(c: OkHttpClient, req: okhttp3.Request, request: Request): Response =
        c.newCall(req).execute().use { res ->
            if (res.code == 429) throw ReCaptchaException("reCaptcha", request.url())
            Response(res.code, res.message, res.headers.toMultimap(), res.body?.string(), res.request.url.toString())
        }

    companion object {
        const val USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:153.0) Gecko/20100101 Firefox/153.0"
        val instance by lazy { OkDownloader() }
    }
}
