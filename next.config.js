const { version } = require('./package.json')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Siempre el mismo identificador de compilación: si no, al publicar una versión nueva el
  // siguiente cambio de sección recargaba la página entera y la música se cortaba. La versión
  // nueva se carga sola cuando no interrumpe (ver components/VersionWatcher.tsx).
  generateBuildId: async () => 'carlospnauto-app',
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
  },
  // youtubei.js se usa tal cual en el servidor (audio propio, /api/stream)
  experimental: {
    serverComponentsExternalPackages: ['youtubei.js'],
  },
  // Cabeceras de seguridad: el navegador no adivina tipos de archivo, no se envía la dirección
  // completa a otros sitios, la página no se puede meter dentro de otra (engaños de clic) y no se
  // usa la cámara ni el micrófono
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)' },
        ],
      },
    ]
  },
  // /cine (dirección vieja, enlaces guardados y buscadores) se redirige antes de armar la página.
  // Hacerlo dentro de la página, con su pantalla de carga ya enviada, daba el error #419 de React.
  // La búsqueda (?q=) pasa sola a la dirección nueva
  async redirects() {
    return [
      {
        source: '/cine',
        has: [{ type: 'header', key: 'user-agent', value: '.*CPNFlavor/music.*' }],
        destination: '/music/videos',
        permanent: false,
      },
      { source: '/cine', destination: '/peliculas?tab=cine', permanent: false },
    ]
  },
  // Enlaces que abren la app de Android (App Links): Android lo pide en esta dirección exacta
  async rewrites() {
    return [{ source: '/.well-known/assetlinks.json', destination: '/api/assetlinks' }]
  },
  images: {
    // Las carátulas se cargan directo de YouTube, Deezer y TMDB (ya vienen en el tamaño justo).
    // La optimización de Vercel tiene un límite mensual gratis: al pasarlo, dejaban de verse.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'image.tmdb.org',
        pathname: '/t/p/**',
      },
      {
        protocol: 'https',
        hostname: 'i.ytimg.com',
      },
      {
        protocol: 'https',
        hostname: 'img.youtube.com',
      },
      // Portadas de álbumes y fotos de artistas (Deezer)
      {
        protocol: 'https',
        hostname: '*.dzcdn.net',
      },
    ],
  },
}

module.exports = nextConfig
