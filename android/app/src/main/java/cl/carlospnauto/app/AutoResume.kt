package cl.carlospnauto.app

/**
 * Cuándo la música vuelve sola tras una pausa que hizo Android (no la persona). Sin nada de
 * Android adentro: se prueba en el computador (NativePlayer le pasa lo que ve el teléfono).
 *
 * Solo un caso: los audífonos Bluetooth se cortan un instante y vuelven (Android pausa como si se
 * hubieran desconectado). Si en 20 s se ven desconectados y vuelven a estar, sigue sola. Si se
 * sacaron de verdad no vuelven, y queda en pausa (no se pone a sonar por el parlante).
 *
 * Tras el sonido de otra app (un video, un audio) NO sigue sola: como en YouTube Music, lo que
 * quedó en pausa sigue en pausa hasta que la persona dé play (seguir sola molestaba).
 * Como mucho 3 veces cada 10 minutos. Una pausa de la persona nunca se retoma sola.
 */
class AutoResume {
    var noisyAt = 0L
        private set
    private var noisyGone = false
    private val done = ArrayDeque<Long>()

    /** Se pausó. [byCmd]: la pidió la app o la persona (notificación, la página) */
    fun paused(reason: String, byCmd: Boolean, headset: Boolean, now: Long) {
        noisyAt = if (!byCmd && reason == "noisy") now else 0L
        noisyGone = noisyAt > 0L && !headset
    }

    fun played() {
        noisyAt = 0L
    }

    /** Android avisó que se desconectó una salida de sonido */
    fun deviceRemoved(headset: Boolean) {
        if (noisyAt > 0L && !headset) noisyGone = true
    }

    /** Se mira cada segundo (y al conectar audífonos). Devuelve por qué sigue sola, o null */
    fun check(now: Long, pw: Boolean, hasItems: Boolean, headset: Boolean): Result? {
        if (pw || !hasItems) {
            played()
            return null
        }
        val n0 = noisyAt
        if (n0 == 0L) return null
        if (now - n0 > 20_000L) {
            noisyAt = 0L
            return null
        }
        // (primero hay que verlos desconectados: la lista de Android a veces tarda en sacarlos)
        if (!headset) {
            noisyGone = true
            return null
        }
        if (!noisyGone) return null
        noisyAt = 0L
        return go("volvieron los audífonos (${(now - n0) / 1000} s)", now)
    }

    class Result(val play: Boolean, val why: String)

    private fun go(why: String, now: Long): Result {
        while (done.isNotEmpty() && now - done.first() > 10 * 60_000L) done.removeFirst()
        if (done.size >= 3) return Result(false, "no sigue sola: ya siguió 3 veces en 10 min")
        done.addLast(now)
        return Result(true, "sigue sola: $why")
    }
}
