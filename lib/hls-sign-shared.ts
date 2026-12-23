// Lo común a la firma del intermediario (Node y Edge)
export const LEGACY_SECRET = 'cpn-hls-proxy-default-secret'
// Las direcciones firmadas con la clave antigua (listas guardadas en el teléfono o en la red
// de Vercel) siguen sirviendo unos días, solo como audio y video
export const LEGACY_UNTIL = Date.parse('2026-12-26T00:00:00Z')

export interface StreamHeaders {
  referrer?: string
  userAgent?: string
  /** Enlace que vino de un usuario (no de la app): solo puede traer audio o video */
  mediaOnly?: boolean
}

export const signPayload = (url: string, h: StreamHeaders) =>
  `${url}\n${h.referrer || ''}\n${h.userAgent || ''}` + (h.mediaOnly ? '\nm' : '')
