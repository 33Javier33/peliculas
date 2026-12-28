package cl.carlospnauto.app

/**
 * Cuándo la música vuelve sola tras una pausa que hizo Android (no la persona). Sin nada de
 * Android adentro: se prueba en el computador (NativePlayer le pasa lo que ve el teléfono).
 *
 * 1) Otra app pide el sonido «para siempre» (un video de WhatsApp, Instagram, TikTok, la cámara, un
 *    juego): Android pausa la música y no avisa cuando la otra termina; quedaba en pausa hasta
 *    entrar a la app. Ahora, si dentro de 10 minutos la otra app sonó y después ya nadie suena
 *    (ni video, ni llamada, ni grabación, ni alarma) durante 4 s, la música sigue sola. Con la app
 *    a la vista no (puede ser un video de la propia app, y ahí manda la persona).
 * 2) Los audífonos Bluetooth se cortan un instante y vuelven: Android pausa («se desconectaron»).
 *    Si en 20 s se ven desconectados y vuelven a estar, sigue sola. Si se sacaron de verdad no
 *    vuelven, y queda en pausa (no se pone a sonar por el parlante).
 * Como mucho 3 veces cada 10 minutos. Una pausa de la persona nunca se retoma sola.
 */
class AutoResume {
    var focusLostAt = 0L
        private set
    var noisyAt = 0L
        private set
    private var quietSince = 0L
    private var sawOther = false
    private var noisyGone = false
    private val done = ArrayDeque<Long>()

    /** Se pausó. [byCmd]: la pidió la app o la persona (notificación, la página) */
    fun paused(reason: String, byCmd: Boolean, shown: Boolean, headset: Boolean, now: Long) {
        focusLostAt = if (!byCmd && reason == "focus" && !shown) now else 0L
        quietSince = 0L
        sawOther = false
        noisyAt = if (!byCmd && reason == "noisy") now else 0L
        noisyGone = noisyAt > 0L && !headset
    }

    fun played() {
        focusLostAt = 0L
        noisyAt = 0L
    }

    /** Android avisó que se desconectó una salida de sonido */
    fun deviceRemoved(headset: Boolean) {
        if (noisyAt > 0L && !headset) noisyGone = true
    }

    /**
     * Se mira cada segundo (y al conectar audífonos). Devuelve por qué sigue sola, o null.
     * [other]: suena un video, música o juego de otra app. [busy]: llamada, grabación, alarma o timbre.
     */
    fun check(now: Long, pw: Boolean, hasItems: Boolean, other: Boolean, busy: Boolean, headset: Boolean): Result? {
        if (pw || !hasItems) {
            played()
            return null
        }
        val n0 = noisyAt
        if (n0 > 0L) {
            if (now - n0 > 20_000L) noisyAt = 0L
            // (primero hay que verlos desconectados: la lista de Android a veces tarda en sacarlos)
            else if (!headset) noisyGone = true
            else if (noisyGone) {
                noisyAt = 0L
                return go("volvieron los audífonos (${(now - n0) / 1000} s)", now)
            }
        }
        val lost = focusLostAt
        if (lost == 0L) return null
        if (now - lost > 10 * 60_000L) {
            focusLostAt = 0L
            return null
        }
        if (other || busy) {
            // (hasta ver sonar a la otra app no se retoma: un video que aún carga no se pisa)
            if (other) sawOther = true
            quietSince = 0L
            return null
        }
        if (!sawOther) return null
        if (quietSince == 0L) {
            quietSince = now
            return null
        }
        if (now - quietSince < 4000L) return null
        focusLostAt = 0L
        quietSince = 0L
        return go("la otra app ya no suena (${(now - lost) / 1000} s en pausa)", now)
    }

    class Result(val play: Boolean, val why: String)

    private fun go(why: String, now: Long): Result {
        while (done.isNotEmpty() && now - done.first() > 10 * 60_000L) done.removeFirst()
        if (done.size >= 3) return Result(false, "no sigue sola: ya siguió 3 veces en 10 min")
        done.addLast(now)
        return Result(true, "sigue sola: $why")
    }
}
