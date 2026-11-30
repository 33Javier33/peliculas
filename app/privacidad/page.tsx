import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Política de privacidad',
  description: 'Qué datos guardan PulsoMedia, PulsoMusic y la web, para qué se usan y cómo eliminarlos.',
}

const CONTACT = 'carlospn.interactive@gmail.com'
const UPDATED = '30 de noviembre de 2026'

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-8 text-white text-lg font-bold">{children}</h2>
}

// Política de privacidad (web, PulsoMedia, PulsoMusic y la app del reloj)
export default function PrivacyPage() {
  return (
    <div className="pt-20 bg-obsidian min-h-screen pb-16">
      <article className="max-w-2xl mx-auto px-4 py-6 text-slate-300 text-[15px] leading-relaxed">
        <h1 className="text-3xl font-black text-white font-display">Política de privacidad</h1>
        <p className="mt-2 text-slate-500 text-sm">Última actualización: {UPDATED}</p>
        <p className="mt-4">
          Esta política explica qué datos guardan la web, las apps <b className="text-white">PulsoMedia</b> y <b className="text-white">PulsoMusic</b> (Android) y la
          app del reloj, de Carlos P. Nauto Interactive, para qué se usan y cómo puedes eliminarlos. No vendemos tus datos ni los usamos para publicidad.
        </p>

        <H>1. Si creas una cuenta</H>
        <ul className="mt-2 list-disc pl-5 space-y-1.5">
          <li>
            <b className="text-white">Tu correo</b>, para enviarte el código de acceso e identificar tu cuenta. No pedimos contraseña, nombre ni teléfono.
          </li>
          <li>
            <b className="text-white">El respaldo de tu biblioteca</b> (Me gusta, playlists, discos, artistas que sigues y preferencias), para recuperarla en otros
            dispositivos.
          </li>
          <li>
            <b className="text-white">Tus dispositivos conectados</b> (nombre del equipo y qué suena), para controlar la música entre ellos.
          </li>
          <li>
            <b className="text-white">Lo que publicas</b>: me gusta, comentarios (con el nombre público que elijas) y playlists compartidas. Lo ven los demás
            usuarios.
          </li>
        </ul>

        <H>2. Datos de uso (con o sin cuenta)</H>
        <p className="mt-2">
          Para saber cuánta gente usa la app, corregir errores y mejorarla, cada dispositivo se identifica con un <b className="text-white">número al azar</b>{' '}
          generado en el propio dispositivo (no es tu nombre ni el número del teléfono). Con él se anota:
        </p>
        <ul className="mt-2 list-disc pl-5 space-y-1.5">
          <li>Los días y horas en que se abre la app o la web, y la versión de la app.</li>
          <li>Las canciones que suenan y las páginas que se visitan (por ejemplo, qué película, artista o sección).</li>
          <li>
            Datos del equipo: modelo, sistema, navegador, tamaño de pantalla, memoria, idioma (y el país que indica el idioma), zona horaria, tipo de red y tema
            elegido.
          </li>
          <li>Los errores de la app (qué falló, en qué página y con qué versión).</li>
          <li>Si tienes cuenta, estos datos quedan asociados a tu correo.</li>
        </ul>
        <p className="mt-2">
          No guardamos tu ubicación, tus contactos, fotos, micrófono ni la dirección IP. Si lo permites, la sección Radios usa la ubicación del dispositivo solo
          para mostrar radios de tu país, sin guardarla. Los datos de uso se guardan hasta 180 días.
        </p>

        <H>3. Lo que queda solo en tu dispositivo</H>
        <p className="mt-2">
          Tu biblioteca, historial, descargas, ajustes y la cola de reproducción se guardan en tu teléfono o navegador. Sin cuenta no salen de ahí (salvo los datos de
          uso del punto 2).
        </p>

        <H>4. Servicios que usamos</H>
        <ul className="mt-2 list-disc pl-5 space-y-1.5">
          <li>
            <b className="text-white">Supabase</b> (base de datos) y <b className="text-white">Vercel</b> (servidor de la web): guardan y procesan los datos de los
            puntos 1 y 2.
          </li>
          <li>
            <b className="text-white">Google</b> (Apps Script y Gmail): envío del código de acceso y comentarios de la comunidad.
          </li>
          <li>
            Contenido: YouTube, Internet Archive, TMDB, Deezer, MusicBrainz, Wikipedia y servicios de traducción. Al ver o escuchar algo, tu dispositivo se conecta
            con ellos y se aplican sus propias políticas.
          </li>
          <li>Chromecast / Google TV, solo cuando eliges transmitir a la TV.</li>
        </ul>

        <H>5. Seguridad</H>
        <ul className="mt-2 list-disc pl-5 space-y-1.5">
          <li>Todo viaja cifrado (HTTPS).</li>
          <li>Las sesiones se guardan cifradas (solo un resumen del código de acceso, nunca el código).</li>
          <li>La base de datos no se puede leer desde la app: solo el servidor y el administrador acceden a ella.</li>
          <li>El reproductor interno de la app solo atiende al propio teléfono; lo que se manda a la TV usa una dirección secreta que cambia.</li>
        </ul>

        <H>6. Tus derechos y cómo eliminar tus datos</H>
        <ul className="mt-2 list-disc pl-5 space-y-1.5">
          <li>
            <b className="text-white">Eliminar tu cuenta:</b> en la app o la web, ícono de persona (arriba) → «Eliminar mi cuenta y mis datos». Se borran tu
            respaldo, tus sesiones y dispositivos, y tu correo deja de figurar en los datos de uso.
          </li>
          <li>
            <b className="text-white">Borrar lo del dispositivo:</b> desinstala la app o borra los datos del navegador.
          </li>
          <li>
            Para pedir una copia de tus datos, corregirlos, borrar tus comentarios o cualquier consulta, escribe a{' '}
            <a href={`mailto:${CONTACT}`} className="text-violet-300 underline">
              {CONTACT}
            </a>
            . Respondemos dentro de 30 días.
          </li>
        </ul>

        <H>7. Menores de edad</H>
        <p className="mt-2">La app no está dirigida a menores de 13 años y no recopilamos datos de ellos a sabiendas.</p>

        <H>8. Cambios</H>
        <p className="mt-2">Si esta política cambia, se actualiza aquí con su fecha. Seguir usando la app después de un cambio significa que lo aceptas.</p>

        <p className="mt-10">
          <Link href="/" className="text-violet-300 underline">
            Volver al inicio
          </Link>
        </p>
      </article>
    </div>
  )
}
