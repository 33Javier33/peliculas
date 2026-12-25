import ShareAppButton from '@/components/ShareAppButton'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Sparkles, Music2, Radio, Clapperboard, Smartphone, Download, SlidersHorizontal, Rocket, Watch, Users } from 'lucide-react'

export const metadata: Metadata = {
  title: 'Cómo ha crecido la app',
  description: 'La historia de PulsoMedia (antes Carlos P. Nauto Interactive): cada etapa, lo nuevo y las mejoras.',
}

// Historia de la app: etapas con lo que se agregó y lo que se mejoró (de la más nueva a la primera)
interface Stage {
  date: string
  title: string
  Icon: typeof Sparkles
  color: string
  items: string[]
}

const STAGES: Stage[] = [
  {
    date: '24 dic 2026',
    title: 'PulsoLink en el reloj',
    Icon: Watch,
    color: 'from-sky-500 to-blue-600',
    items: [
      'PulsoLink, el navegador web, llega al reloj: está en la Tienda de esferas y se instala como una esfera más. Buscar con la voz o el teclado, mover la página con la corona o el bisel, favoritos, recientes, tamaño de letra y abrir la página en el teléfono',
      'Instalar en el reloj: los archivos grandes ya no se dan por colgados mientras siguen avanzando',
    ],
  },
  {
    date: '12 nov 2026',
    title: 'Reproductor de videos refinado y TV sincronizada',
    Icon: Clapperboard,
    color: 'from-cyan-500 to-violet-500',
    items: [
      'Reproductor de video: el botón ⋮ (más opciones) pasa a la fila de controles, junto a «Siguiente»',
      'Tienda de esferas: toca la foto de una esfera para ver su página con imágenes, descripción completa y todo lo que se puede personalizar',
      'Tres esferas nuevas: Data Pulso (retro con frente relleno y halo de luz), LCD Total (toda la esfera es una pantalla con luz de fondo) y Táctica (estilo militar, 7 temas). ALM, SIG y DST se encienden según el reloj: alarma puesta, conexión y horario de verano',
      'Esferas LCD Color (12 temas) y LCD Pro (8 temas, presión, km y eventos). Segundero suave en todas las esferas con segundos (se elige en Personalizar). Retro LCD: reflejo en el cristal, LIGHT ilumina la pantalla y SCH, TEL, ADJUST y MEMO son botones',
      'Instalar en el reloj sin salir de la app: en la tienda de esferas y en App para el reloj, el botón «Instalar en el reloj» descarga y pasa la esfera o la actualización al reloj; solo confirmas allí (necesita la app del reloj ya instalada una vez)',
      'Esfera Digital renovada: usa toda la pantalla, batería y pasos lado a lado sin toparse, anillo de segundos que corre suave por el borde, 8 colores y marcas a elegir. Personalizar de todas las esferas con nuevo menú: vista previa en vivo, tarjetas y listas para elegir',
      'Esfera Clásica: humedad, clima y UV, temperaturas mín./actual/máx., fecha, hora con segundos, evento con fase lunar, hora mundial, ritmo, pasos y batería; 8 temas y pantalla siempre activa de bajo consumo',
      'Esfera Retro LCD: reloj digital de los 80 con pantalla de cristal líquido (clásica, invertida o con luz azul), dígitos de segmentos, marco octogonal, temperatura, pasos, batería, ritmo cardíaco y 5 accesos',
      'Esfera Info: fecha, próximo evento, fase lunar, día del año, semana, hora con segundos y zona horaria, batería, ritmo cardíaco, pasos con distancia y clima; 8 colores y pantalla siempre activa mínima o completa',
      'Esferas Sport (9 temas de color) y Sport Pro (un color para cada parte y brillo de fondo): hora 12/24 h, segundos con una marca roja que recorre el borde, batería, ritmo cardíaco y pasos; la hora y los minutos abren PulsoMedia y PulsoMusic',
      'Dos esferas nuevas en la tienda: HUD (panel de instrumentos con arcos de batería y segundos) y Neón (cuatro arcos de colores). Todas las esferas traen ahora accesos que abren PulsoMedia y PulsoMusic en el reloj (eliges qué abre cada uno en Personalizar) y la marca Carlos P. Nauto Interactive',
      'Tienda de esferas para el reloj (Ajustes → Tienda de esferas): en lista o mosaico, cada una con su descarga. Dos nuevas: Cronógrafo (taquímetro, fibra de carbono, ritmo cardíaco, clima y pasos) y Digital (hora grande, fecha, batería y pasos)',
      'Nueva esfera de reloj Explorer (en App para el reloj): mapa topográfico, brújula en el bisel que apunta al norte (tocándolo), altitud, fecha y un dato a elegir como el clima',
      'App para el reloj: muestra la versión disponible de cada reloj (PulsoMedia y PulsoMusic) y si el tuyo está al día o desactualizado',
      'Ventana de videos: el video, línea de tiempo, controles y botones quedan fijos; solo se desliza «A continuación»',
      'Video en la TV: la ventana se abre al minimizar o tocar la barra de música con casting activo; TV avanza solo con los siguientes videos',
      'Un reproductor unificado: video en TV, barra con canción/video en el teléfono, ambos sincronizados y sin sonido duplicado',
      'Página del artista: «Los más escuchados» arriba con sus 10 temas más reproducidos en YouTube (si YouTube no responde, muestra sus videos)',
      'Biblioteca → Videos: videos con me gusta y guardados para después; se abren en el reproductor y se quitan con ✕',
      'Videos para ti: el sonido sigue al bloquear el teléfono y retoma desde el mismo segundo al desbloquear',
      'Minimizar: video en ventana flotante con controles fijos (botón para volver a grande); la música pasa a la barra de abajo',
      'Transmisión a TV: video va a TV automático desde cualquier sección Videos; TV reproduce solo (sin sonido en el teléfono); minimizar vuelve a la sección',
      'Al salir y volver a la app: sigue mostrando que estás transmitiendo, con el tiempo sincronizado desde la TV',
    ],
  },
  {
    date: '7 nov 2026',
    title: 'Los videos siguen sonando con el teléfono bloqueado',
    Icon: Clapperboard,
    color: 'from-violet-500 to-cyan-500',
    items: [
      'Ventana de videos: el video, su línea de tiempo, los controles y los botones (Me gusta, Ver después, Descargar…) quedan fijos arriba; solo se desliza la lista «A continuación». El corazón de Me gusta está siempre y guarda el video en Biblioteca → Videos',
      'Video en la TV: al minimizar el reproductor o tocar la barra (también en la sección Videos) se abre la ventana de videos con lo que va en la TV, su tiempo y los que siguen en la cola; la ventana avanza sola con la TV',
      'Video en el teléfono: al minimizar el reproductor el video sigue en la ventana flotante (ya no se corta a la canción)',
      'Un solo reproductor con la TV: el video que mandas a la TV desde Videos pasa a la música (barra abajo con su tiempo, Canción/Video y los que siguen). Canción ↔ Video cambia lo que muestra la TV, el teléfono no suena y nunca hay dos videos a la vez',
      'Con la TV conectada, abrir otro video lo manda a la TV; al minimizar vuelves a la sección (sin ventana en el teléfono) y al abrir de nuevo el reproductor muestra que se está viendo en la TV y cuánto lleva',
      'Al salir y volver a la app, sigue mostrando que estás transmitiendo y el tiempo de la TV',
      'Reproductor de video: el video queda fijo arriba mientras bajas a ver «A continuación» (los videos que siguen); tocas uno y cambia. Botón para minimizar a la ventana flotante',
      'Controles del video juntos: TV, atrás 10 s, reproducir, adelantar 10 s y siguiente video',
      'Video en la TV: la línea de tiempo del teléfono sigue a la TV (también se puede mover y pausar desde ahí) y al terminar sigue solo con el próximo video de la lista; si abres otro video, también va a la TV',
      'Videos musicales con reproductor propio: bajo el video va la barra de tiempo, los botones atrás 10 s / reproducir / adelantar 10 s y una fila ordenada de opciones del mismo tamaño (Me gusta, Ver después, Descargar, Ver en la TV, Flotante, Pantalla completa, Calidad, Comentarios, Otra fuente)',
      'Videos a la TV (apps PulsoMedia y PulsoMusic): ahora la TV recibe el video completo, con imagen y sonido, en videos musicales, PulsoTube y películas de YouTube. Antes se quedaba cargando porque YouTube ya casi no entrega el archivo con ambos juntos',
      'Reproductor de video ordenado: todas las opciones van arriba en una sola fila (Me gusta, Ver después, Descargar, Ver en la TV, Ventana flotante, Calidad, Comentarios). Se quitó el ícono de descarga repetido',
      'PulsoTube: nuevo botón «Ver en la TV»',
      'Transmitir video a la TV: si el video no empieza en la TV en 20 segundos, sigue la música y el teléfono avisa, en vez de quedarse cargando',
      'Transmitir a la TV: al cambiar a Video mientras se transmite, el video llega a la TV; al volver a conectar, se manda como video si estabas en video; la barra arranca desde cero con cada tema',
      'Transmitir música a la TV: el teléfono se calla por completo (ni la notificación ni otros caminos lo hacen sonar); solo suena la TV',
      'Transmitir a la TV: el teléfono ya no suena ni alterna play y pausa solo; la barra de abajo avanza con los segundos de lo que se ve en la TV',
      'Página del artista: «Los más escuchados» ahora va arriba, con botón Reproducir y Aleatorio (6 a 10 temas con más reproducciones en YouTube); si YouTube no responde, muestra videos del artista',
      'Página del artista: nueva sección «Los más escuchados» con sus 10 temas con más reproducciones, para tocarlos desde ahí',
      'Biblioteca → Videos: aparecen los videos con me gusta y los guardados para después, como video. Se abren en el reproductor de video y se quitan con su ✕',
      'Videos para ti (PulsoMusic): al bloquear el teléfono o salir a otra app, el sonido sigue en el reproductor de abajo; al volver, el video retoma en el mismo segundo. El video visible se prepara en la app para que su audio suene con la pantalla bloqueada',
      'Videos para ti (PulsoMusic): dar ♥ ya no hace pasar al siguiente video, y el botón «Descargar audio» está dentro de cada video',
      'PulsoTube: al abrir un video, la canción que sonaba abajo se pausa y la miniatura anterior se cierra, para que no suenen dos a la vez',
      'Miniatura del video más fluida: el video se corrige en silencio sin saltos bruscos, se pausa al bloquear el teléfono y al volver va al mismo segundo del audio',
      'Los videos se quedan en la página al abrirlos: ya no pasan solos a la barra de abajo al cerrarlos. La ventana flotante solo se abre si la pides con su botón',
      'En el teléfono, «Ventana flotante» hace una miniatura del video que se mueve por la pantalla y sigue abierta al navegar. El sonido pasa al reproductor de abajo (sigue con la pantalla bloqueada) y el video se mantiene sincronizado. Tocar la miniatura la vuelve a grande',
      'Botón «Descargar audio» junto a «Me gusta» en los videos de PulsoMusic y de PulsoTube',
      'Ventana flotante del video: ahora es una ventana aparte del navegador que sigue abierta aunque navegues por la página o vuelvas atrás. Ya no da error de YouTube (153). Se cierra con su X, al poner otro video, con «Volver a la página» o al cerrar el navegador',
      'PulsoTube tiene su propio reproductor: video grande, barra de avance, retroceder y adelantar 10 s, silencio, pantalla completa, ventana flotante, me gusta, ver después y lo que sigue. Si YouTube no deja verlo, usa otra fuente',
      'Ventana flotante: ya no se cierra al cerrar el video de la página ni al navegar; se cierra con su X, al poner otro video flotante, con «Traer de vuelta» o al cerrar el navegador',
      'Buscar en PulsoTube: al volver atrás la búsqueda y sus resultados siguen; se borra al buscar otra cosa o al salir de la app',
      'Ventana flotante de video: en el reproductor, «Ventana flotante» saca el video a una ventana sobre el escritorio (Chrome o Edge; el video sigue desde el mismo segundo). En los videos alternativos funciona en cualquier navegador',
      'Películas en un solo lugar: Gratis y CineLatino son pestañas de «Películas» (el menú ya no tiene dos botones)',
      'PulsoTube (nueva sección de videos): el buscador filtra mientras escribes; si pegas un enlace de YouTube abre ese video; recomienda lo que miraste, te gustó o escuchaste (no tendencias), y guarda lo que miras',
      'Si abres el video de una canción a mitad y no carga, al volver a «Canción» sigue desde ese mismo segundo (antes volvía al principio)',
      'Videos para ti y Videos: cambian en cada visita (otros artistas de tus favoritos, otra búsqueda y otro orden) en lugar de salir siempre igual',
      'Dispositivos: lo que suena en PulsoMusic (teléfono) aparece al momento en PulsoMedia y en el navegador, con su título, aunque la app del teléfono esté en segundo plano. Una barra «Suena en …» (como Spotify) permite pausar, pasar a la siguiente o «Escuchar aquí». Requiere actualizar la app del teléfono',
      'Videos para ti: ahora está en la barra de menú (Videos). El video empieza con sonido, pasa solo al siguiente al terminar, y a los 6 segundos del que se ve ya queda cargado el siguiente (en la app también se prepara su audio)',
      'Videos para ti (PulsoMusic y PulsoMedia): pantalla completa y en vertical, como YouTube Music, con videos de tus artistas y de los parecidos. Desliza para el siguiente; toca para pausar; ♥ para guardar, «audio» para escuchar solo la canción y compartir. Se entra desde Videos',
      'Dispositivos de tu cuenta: con sesión iniciada, PulsoMedia, PulsoMusic y el navegador muestran dónde suena la música (arriba, «Suena en …»). Con «Escuchar aquí» la pasas al dispositivo que quieras y se pausa en el otro; también puedes pausar, siguiente o anterior allá. Tarda unos segundos en reflejarse',
      'Reloj: el buscador encuentra primero canciones de YouTube y al final discos de Internet Archive',
      'Reloj: nuevo botón «Ver el video» para ver en el reloj el video de lo que suena (el teléfono se pausa; al cerrarlo la canción sigue desde ese segundo). Gasta más batería del reloj (actualiza la app del reloj)',
      'Reproductor grande: el botón para cerrarlo queda flotando arriba, a la vista aunque bajes hasta los comentarios',
      'Me gusta y comentarios: en el reproductor y en los videos ves los me gusta, vistas y comentarios destacados de YouTube y los fans del artista en Deezer (solo para mostrar), y puedes dar 👍 y comentar en la app con tu nombre público: lo ven todos los usuarios',
      'Reproductor grande más compacto: TV, compartir, ver el video, cola, descargar y ecualizador quedan como íconos en una sola fila (verde cuando están activos)',
      'Botones de play y pausa nuevos en toda la app: de contorno, con los colores del logo (cian, violeta y fucsia)',
      'Barra de abajo más simple, como YouTube Music: carátula, canción, botón de TV, reproducir y siguiente (lo demás está en el reproductor grande). Deslízala hacia abajo para cerrarla',
      'Transmitir a la TV: eliges «Chromecast o Google TV» u «Otro televisor» (duplicar pantalla); la música del teléfono sigue hasta que la TV se conecta y, si algo falla, se avisa en pantalla (actualiza la app)',
      'Biblioteca: sin «Reproducir todo» ni el buscador de abajo (la lupa de arriba sigue buscando en tu biblioteca)',
      'Biblioteca ordenada: arriba, una barra de botones que se desliza de lado (y queda fija al bajar): Canciones, Artistas, Álbumes, Playlists, Descargas, En este teléfono, Radios NTS, Internet Archive, Música libre, Desde un enlace y Convertir YouTube. Cada botón muestra solo esa parte',
      'Widget y notificación (PulsoMedia y PulsoMusic): el play funciona siempre, aunque haga segundos u horas que no suena; despierta la app sin abrirla y suena al instante. Si el teléfono cerró la página, la app se muestra un momento, suena y vuelve sola al fondo (actualiza la app)',
      'Video en el reproductor: la barra y los segundos siguen avanzando mientras suena el video, y mover la barra mueve el video',
      'Cambio entre canción y video sin eco: el video (o la canción) se pone parejo al segundo exacto antes de tomar el sonido, también al salir y volver a la app',
      'Video en el reproductor: si el video de una canción no se puede ver aquí (bloqueado por derechos), la canción sigue sonando sin cortarse ni saltarse; en el lugar del video aparece un aviso y la siguiente canción vuelve a mostrar su video',
      'Videos: al bloquear el teléfono el video pasa a audio desde el mismo segundo; al desbloquear vuelve el video desde donde iba',
      'El audio del video se deja listo al empezar, para que el cambio sea al instante',
      'Vista previa de los enlaces de PulsoMusic (WhatsApp…): con el nombre PulsoMusic y su imagen; la app se comparte con el enlace nuevo /pulsomusic para que WhatsApp no muestre la vista previa antigua',
      'Compartir desde PulsoMusic: la app se comparte con su propia página de descarga (/pulsomusic) y las canciones, discos y playlists dicen «en PulsoMusic»; quien recibe el enlace ve «Abrir en la app PulsoMusic». Desde PulsoMedia todo sigue igual',
      'Sin espacios vacíos: el pie de página aparece apenas termina el contenido (en todas las secciones y en Configuración) y en PulsoMusic dice PulsoMusic',
      'Ventanita del teléfono (al salir de la app con video): solo el video, sin el menú de la app ni los botones de la ventana',
      'Ventana flotante: con el video en el reproductor, el botón ⧉ lo deja flotando sobre la app mientras navegas; ⤢ lo vuelve al reproductor y ✕ cierra solo la ventana (la música sigue). En la app de Android, al salir pasa a la ventanita del teléfono',
      'Al salir de la app, bloquear o abrir otra app con video: la música sigue al instante (antes podía tardar 20-40 s: la canción arrancaba en silencio y el teléfono la pausaba, y la app esperaba como si fuera una llamada)',
      'Con video la música ya no se detiene al bloquear: el teléfono pausaba el video un instante antes de avisar el bloqueo y se tomaba como pausa tuya (en el reproductor, la ventanita y la pantalla de video). Solo se detiene con pausa',
      'Video en el reproductor: el play/pausa del reproductor controla el video y los controles del video, el reproductor (en las dos apps); el cambio canción ↔ video queda parejo: el video se pone en el mismo segundo antes de tomar el sonido y al volver a «Canción» el video sigue hasta que la canción suena',
      'Accesos rápidos de Música: botón ▶ para reproducir ahí mismo (Tus me gusta, playlists, artistas y discos); tocar la carátula abre el disco, la playlist, el artista o la nueva página Tus me gusta',
      'Videos musicales (también en PulsoMusic) y videos de un artista: botón «Canción» que sigue como canción desde el mismo segundo y abre el reproductor (ahí «Video» lo vuelve a mostrar al medio)',
      'Reproductor: «Video» muestra el video dentro del reproductor (en el lugar de la carátula), con botón para agrandarlo; «Canción» vuelve a la carátula sin salir del reproductor. Al cerrar el video grande vuelves al video en el reproductor; al bloquear sigue la canción y al volver, el video',
      'Videos musicales: «Explorar» ahora son tus artistas y artistas parecidos a los de tu biblioteca (en fucsia), no géneros genéricos',
      'Música: un solo buscador (la lupa de arriba). Primero artistas y álbumes completos, luego canciones de YouTube y al final Internet Archive y música libre (también en la Biblioteca)',
      'PulsoMusic: pantalla de inicio y nombre propios (ya no dice PulsoMedia)',
      'Música ordenada como en Spotify: arriba accesos rápidos (Tus me gusta, playlists, artistas y discos), luego Escuchado recientemente, Novedades de tus artistas, Hecho para ti y Artistas similares; Internet Archive (radios y buscador) y Música libre quedan en botones que se despliegan',
      'Videos musicales: filas «De tus artistas» y «Artistas parecidos» según tu biblioteca, antes de los géneros',
      'PulsoMedia y PulsoMusic en el mismo teléfono comparten las descargas (misma carpeta: no se baja dos veces) y la primera vez cada una trae la biblioteca de la otra (también desde Configuración → «Traer mi biblioteca de…»). Con la misma cuenta en las dos, todo queda igual siempre',
      'Nueva app PulsoMusic 1.0.1 (aparte de PulsoMedia): solo música, radios y videos musicales, con su propio reloj. Se descarga en «App para Android» y se puede tener junto a PulsoMedia',
      'Transmitir a la TV desde la app (Android 1.0.53): videos, música y radios van a tu Chromecast / Google TV eligiendo la TV en la propia app (sin duplicar pantalla); la música sigue la cola en la TV. Para otras TV, un botón abre directo «Transmitir / Smart View» del teléfono',
      'Web como la app: el audio de los videos queda guardado en el dispositivo y, al minimizar o bloquear el teléfono, sigue sonando desde esa copia; en el computador el video sigue sonando al cambiar de pestaña o minimizar',
      'Biblioteca: basurero en cada canción para quitarla (toca dos veces para confirmar), también dentro de un álbum; se borra su descarga',
      'Quitar un álbum: en Biblioteca → Álbumes, el basurero de cada disco (o «Quitar álbum» al abrirlo) lo saca de tu biblioteca y borra su descarga del teléfono; o solo borra la descarga y lo deja en la biblioteca',
      'Play desde la notificación, el widget, la pantalla bloqueada o los audífonos tras un rato sin usar el teléfono (app de Android 1.0.52): si el audio no arranca en 3 s se vuelve a pedir; si la página no responde (el teléfono la congeló o la cerró) se recupera sola y suena, sin tener que entrar',
      'Widget (app de Android 1.0.51): con la app cerrada, el play abre la app, empieza a sonar y la app vuelve sola al fondo (antes había que entrar)',
      'Descargas que se quedaban detenidas todo el día: una canción sin avance en 2 minutos se da por fallida y el teléfono la suelta; si fallan 4 seguidas se pausa y se reintenta más tarde; «Descargar toda mi biblioteca» se puede detener tocándolo y muestra disco, canción, % y fallidas',
      'Discos de Internet Archive que no cargaban con «Audio en alta calidad»: para escuchar en línea se usa el MP3 de alto bitrate en vez del FLAC pesado (30-100 MB por canción) y, si la versión de alta calidad no arranca en 8 s, suena la de siempre (antes se esperaban 40 s)',
      'Descargas con barra que se va llenando (y un brillo mientras avanza) en canciones, álbumes, videos y «Descargar toda mi biblioteca»; al tocar se ve al instante «En cola…» y luego «preparando», los MB o el % (app de Android 1.0.50: el avance llega varias veces por segundo, antes saltaba de 0 a 100 %)',
      '«Canción» en el reproductor se respeta: deja de mostrar el video (también en los que venían de Videos) y apaga «Ver siempre el video» para las que siguen. Para ver un video: «Video»',
      'Música en modo video: al salir de la app ya no se detiene (YouTube se pausaba solo y se tomaba como una pausa tuya); si el teléfono no abre la ventanita, pasa al audio y sigue sonando',
      'Video de una canción: al terminar sigue la próxima canción con su video (o solo audio si no tiene). Si mientras el teléfono estaba bloqueado la música pasó a otra canción, al volver se ve el video de esa (antes volvía al video anterior)',
      'Videos: al terminar uno de música sigue otro solo; películas y otros videos de YouTube tienen «Auto sí/no» (reproducción automática) y si está apagado se ofrece «Ver siguiente»',
      'Películas gratis (Pluto TV, Internet Archive…): al terminar se ofrece la siguiente y empieza sola a los 10 s (se puede cancelar)',
      'Canción/Video sin cortes: al tocar «Video» la canción sigue sonando hasta que el video arranca; si la canción ya está descargada, al bloquear el teléfono el audio sigue al instante (sin volver a cargarla); «Canción» también apaga el video cuando se ve en el reproductor',
      'Cuenta (ícono de persona) en todas las pantallas, también en el computador',
      'Ayudas «?»: un signo pequeño junto a lo importante explica cómo funciona (se pueden ocultar en Configuración)',
      'En pantallas medianas el menú de arriba muestra solo íconos (el logo ya no se corta)',
      'Respaldo automático de tu biblioteca (app de Android 1.0.49): playlists, Me gusta, álbumes y artistas se guardan solos en Descargas/PulsoMedia/PulsoMedia-respaldo.json, que queda aunque desinstales la app; «Recuperar respaldo» los trae de vuelta',
      'Como en Spotify: en el reproductor eliges «Canción» o «Video». También en las canciones convertidas a audio o descargadas (su video se ve desde el mismo segundo y al volver a «Canción» sigue desde ahí)',
      'Ventana flotante (app de Android 1.0.48): al salir de la app con un video, la ventanita muestra el video (antes quedaba en negro porque pasaba al audio); al bloquear la pantalla sigue el audio',
      'Reproductor ⋮ «Ir al álbum»: ahora abre el disco (antes quedaba escondido en la Biblioteca); también los álbumes guardados con ♥',
      'Ecualizador sin chisporroteo (app de Android 1.0.47): usa el ecualizador liviano del teléfono y solo baja bandas, así nunca satura; ya no se reinicia en cada pausa ni al mover las barras',
      '«Descargar toda mi biblioteca» ahora baja también los álbumes guardados con ♥ desde una carátula (busca sus canciones primero) y muestra en qué disco y canción va',
      'Nuevo botón «Descargar toda mi biblioteca» (en Canciones descargadas): baja discos, álbumes guardados y Me gusta, uno tras otro y en segundo plano',
      'Descargas más resistentes: si se corta la conexión (pantalla bloqueada, cambio de Wi-Fi a datos) esperan y siguen desde donde quedaron',
      'Las descargas que fallan se reintentan solas (al volver la conexión, al abrir la app y cada 10 minutos)',
      'Cambio más fluido: al bloquear el audio empieza al instante y al desbloquear el video vuelve sin silencios',
      'Nueva opción «Ver siempre el video» (Configuración): las canciones que tienen video se ven como video y al bloquear siguen sonando',
    ],
  },
  {
    date: '7 nov 2026',
    title: 'Tus descargas ya no se pierden',
    Icon: Download,
    color: 'from-emerald-500 to-cyan-500',
    items: [
      'App de Android: las descargas se guardan como música del teléfono (Música/PulsoMedia): no se borran al desinstalar la app',
      'Al reinstalar, «Recuperar mis descargas» las vuelve a usar sin descargar nada (y aparecen en la biblioteca)',
      'Lo que ya tenías descargado dentro de la app se pasa solo a la música del teléfono',
      'Configuración → «Reparar la app»: si algo se traba, se arregla sin desinstalar ni perder nada',
      'Descargar el audio de cualquier video: botón ⬇ en cada video de la sección Videos, en los videos del artista y en Me gusta / Ver más tarde',
      'Videos que el teléfono no logra sacar: se escuchan y descargan desde otras fuentes públicas (plan B)',
      'Las descargas que fallan se muestran con su motivo y el botón «Reintentar»',
      'Las canciones de YouTube empiezan mucho más rápido: el teléfono busca cada audio una sola vez y con prioridad la que vas a escuchar',
      'Arreglo: al bajar el audio de varios videos seguidos ya no se pierde ninguno (se suman a la descarga en curso)',
    ],
  },
  {
    date: '7 nov 2026',
    title: 'Arreglo urgente del sonido',
    Icon: Music2,
    color: 'from-rose-500 to-violet-500',
    items: [
      'Arreglo: las canciones de YouTube vuelven a sonar en todos los teléfonos (audio AAC de 128 kbps)',
      'Las canciones descargadas en las últimas versiones se arreglan solas (se vuelven a bajar en un formato que suena siempre)',
      'Al cerrar la cola abierta desde el reproductor, vuelves al reproductor',
      'En la Biblioteca, un artista o álbum se abre como su propia página, arriba del todo; «atrás» vuelve a la Biblioteca',
    ],
  },
  {
    date: '7 nov 2026',
    title: 'Enlaces cortos y buscadores en todas partes',
    Icon: Users,
    color: 'from-cyan-500 to-fuchsia-500',
    items: [
      'Abrir un enlace con la app abierta ya no detiene lo que suena ni recarga la app (se abre al instante)',
      'Enlaces cortos para compartir canciones de archive.org (…/a/disco/código) y las convertidas de YouTube (…/play/ID)',
      'Los enlaces compartidos muestran «Abrir en la app PulsoMedia» si se abren en el navegador del teléfono',
      'El buscador de la Biblioteca busca en tu biblioteca y también en Internet Archive, música libre, el catálogo y YouTube',
      'Buscador en Comunidad: filtra playlists y mezclas y encuentra canciones en todo lo compartido',
      'Reloj: la versión instalada aparece al final de la pantalla de inicio',
    ],
  },
  {
    date: '7 nov 2026',
    title: 'Descargas de YouTube que siguen sonando',
    Icon: Download,
    color: 'from-emerald-500 to-violet-500',
    items: [
      'Al salir de la app la música sigue sonando: si la canción iba por el video, pasa al audio desde donde iba',
      'Si el audio del teléfono falla un momento, se reintenta antes de pasar al video',
      'Las canciones de YouTube ya descargadas suenan desde tu teléfono: siguen con la pantalla apagada y sin internet',
      'En la página de un álbum, las canciones descargadas tienen un ✓ verde',
      '«Descargar audio» en el reproductor de Videos: el audio de cualquier video (menos películas)',
      'El ⬇ de las listas también descarga canciones de YouTube',
      'El audio del teléfono tiene más tiempo para empezar mientras se descargan otras canciones (antes pasaba al video y se cortaba al salir)',
    ],
  },
  {
    date: '6 nov 2026',
    title: 'Audio en calidad premium',
    Icon: SlidersHorizontal,
    color: 'from-violet-500 to-amber-500',
    items: [
      'YouTube: siempre la mejor pista de audio (Opus 160 kbps o AAC 128 kbps); antes a veces quedaba la de 48 kbps',
      'Internet Archive: las descargas usan el archivo original (FLAC o MP3 320) en vez de la copia comprimida',
      'Con «Audio en alta calidad», los discos de archive.org también suenan desde el original',
      'Nuevo botón «Mejorar la calidad» en Canciones descargadas: vuelve a bajar en la mejor calidad lo que ya tenías',
      'Configuración: «Descargas en calidad máxima» (o normal, para ocupar menos espacio)',
      'Ecualizador: elige si lo aplica el teléfono o la app, y ya no queda apagado tras un fallo',
    ],
  },
  {
    date: '6 nov 2026',
    title: 'Sin internet de verdad',
    Icon: Download,
    color: 'from-emerald-500 to-cyan-500',
    items: [
      'Las carátulas de tu música se guardan en el teléfono: se ven aunque estés sin internet (también las de YouTube)',
      'Al reabrir la app (o tras una actualización) la canción vuelve a sonar sola si se había quedado detenida',
      'Tus me gusta: toca «Ver las canciones» para ver la lista completa, elegir cualquiera o quitarle el ♥',
      'Canciones descargadas: muestra cuántas tienes y cada disco se despliega para tocar sus canciones sin internet',
    ],
  },
  {
    date: '5 nov 2026',
    title: 'Convertir YouTube a audio',
    Icon: Download,
    color: 'from-cyan-500 to-fuchsia-500',
    items: [
      'Nueva sección Convertir a audio: pega un enlace de YouTube y se guarda solo el sonido (sin video) en tu biblioteca',
      'Las canciones convertidas se escuchan sin internet y se pueden bajar como archivo de audio (.m4a)',
      'El botón Descargar del reproductor ahora también funciona con canciones de YouTube («Descargar audio»)',
      'En Android: comparte un video desde la app de YouTube con PulsoMedia y se convierte al tiro',
      'Descargar álbumes completos: en la página de un álbum («Descargar álbum») o con ⬇ sobre su carátula en el perfil del artista y la búsqueda',
      'Arreglo: «Sobre el artista» siempre se ve (también en canciones de YouTube descargadas), e «Ir al artista» funciona aunque el catálogo no tenga la canción',
      'Arreglo: sin conexión (modo avión) la app ya no queda en negro: guarda todas sus partes y, si una falla, solo esa se oculta',
      'Arreglo: en la app de Android la conversión se hace desde tu teléfono (YouTube estaba bloqueando al servidor y no se descargaba)',
    ],
  },
  {
    date: '5 nov 2026',
    title: 'Ahora somos PulsoMedia',
    Icon: Sparkles,
    color: 'from-cyan-400 to-pink-500',
    items: [
      'Nuevo nombre y logo: PulsoMedia, de Carlos P. Nauto Interactive',
      'La pantalla de inicio pasa de la animación de Carlos P. Nauto Interactive al nuevo logo',
      'En Música, en lugar de Tendencias: artistas similares a los de tu biblioteca («Porque escuchas…»)',
      'El ecualizador, la cola y las demás ventanas se cierran deslizando hacia abajo',
      'Reloj: los botones de la cola y de la biblioteca ya tienen íconos distintos',
      'Buscar en Música: Internet Archive, música libre y artistas y álbumes; los videos de YouTube quedan en la sección Videos',
      'El buscador de arriba busca en la sección en la que estás: en la Biblioteca busca en tu biblioteca sin sacarte de ahí',
      'En Videos y Películas, al buscar aparecen primero las películas gratis de Internet Archive',
      'Buscador en tu biblioteca: encuentra tus artistas, álbumes, canciones y playlists guardados (sin importar tildes)',
    ],
  },
  {
    date: '4 nov 2026',
    title: 'Cola de reproducción, artistas ordenados y enlaces que abren la app',
    Icon: Music2,
    color: 'from-violet-500 to-emerald-500',
    items: [
      'Agregar a la cola: «Reproducir a continuación» o «Al final» para canciones y álbumes completos',
      'En tu biblioteca, al abrir un artista se ven primero sus álbumes; al tocar uno, sus canciones (los recopilatorios quedan separados por artista)',
      'Artistas similares al final del perfil de cada artista',
      'Crear la playlist de un artista desde su biografía con un toque',
      'Guardar o quitar un álbum con ♥ desde el perfil del artista y la búsqueda',
      'Los enlaces compartidos (WhatsApp…) abren la app de Android si está instalada',
      'Más rápida: pantallas de carga al instante y biografías y discos guardados en el teléfono',
      'Reloj: lista de lo que está sonando para elegir cualquier canción, y el ícono de barritas de la esfera abre la app del reloj',
    ],
  },
  {
    date: '4 nov 2026',
    title: 'La música no se detiene y el reloj más completo',
    Icon: Rocket,
    color: 'from-fuchsia-500 to-violet-500',
    items: [
      'Al terminar un álbum o una playlist sigue sonando música de artistas parecidos (también con discos de archive.org y enlaces)',
      'En Videos, al terminar un video musical empieza el siguiente solo, y hay botón «Siguiente»; las películas siguen igual',
      'Descargar un álbum mientras suena ya no hace empezar de nuevo la canción',
      'Reloj: pantalla de volumen con botones − y + (para relojes sin corona giratoria) y el nivel del teléfono',
      'Reloj: al sonar música aparece el ícono de la app en la esfera; al tocarlo se abre la app del reloj',
    ],
  },
  {
    date: '3 nov 2026',
    title: 'Comunidad de playlists, app para el reloj y buscar canciones',
    Icon: Users,
    color: 'from-violet-500 to-sky-500',
    items: [
      '♥ en una canción es Me gusta y ♥ en un álbum lo guarda sin marcar todas sus canciones; nueva lista Tus me gusta solo con tus ♥',
      'Las mezclas de tu biblioteca muestran barritas y «Sonando» en la que se está escuchando',
      'Comunidad de playlists: comparte tus playlists y mezclas con un nombre público (nunca el correo), escucha y guarda las de otros',
      'Mezclas de la comunidad por género, hechas con lo que comparten todos y sin canciones repetidas',
      'Mezclas de tu biblioteca: una playlist por género que se arma sola (Tu Rock, Tu Latina…)',
      'App para relojes Wear OS al estilo Spotify: Tus me gusta, playlists, artistas, álbumes, mezclas, radios y NTS con carátulas; buscar dictando; volumen con el bisel o la corona',
      'Buscar por canción en Internet Archive: encuentra el disco que la tiene y empieza en esa canción',
      'Autocompletar en todos los buscadores: Internet Archive, música libre, películas, TV y tu biblioteca',
      'Los enlaces de una canción suelta de archive.org (por ejemplo un WAV) abren el disco completo',
      'Configuración muestra tu cuenta activa y tu último respaldo',
    ],
  },
  {
    date: '2 nov 2026',
    title: 'NTS Radio, configuración y música sin cortes',
    Icon: Watch,
    color: 'from-emerald-500 to-teal-500',
    items: [
      'NTS Radio: los dos canales en vivo desde Londres y 16 mixtapes que suenan las 24 horas',
      'Nueva sección Configuración (⚙️): ecualizador, alta calidad, radio automática, vista, idioma, cuenta y apps',
      'Ecualizador hecho por el propio teléfono en la app de Android: sin chisporroteo',
      'Widget para la pantalla de inicio con 4 diseños que se ajustan al tamaño, y notificación con barra de avance y ♥ Me gusta',
      'Radio sin espera entre canciones: las próximas se descargan antes de su turno',
      'Las actualizaciones y los cambios de sección ya no cortan la música',
      'Aleatorio de verdad repartido: suenan todas las canciones sin el mismo disco o artista seguidos',
      'La radio de Internet Archive mezcla las canciones de tu biblioteca desde el comienzo',
      'Películas gratis completas en el inicio, y lo gratis de Plex y Runtime en tu país',
      'Botones activos con color, botón para bajar por secciones y una biblioteca más liviana con tarjetas que se expanden',
    ],
  },
  {
    date: '2 nov 2026',
    title: 'Letras karaoke y compartir la app',
    Icon: Music2,
    color: 'from-fuchsia-500 to-violet-500',
    items: [
      'Letra de la canción que sigue la música como karaoke (toca una línea para ir a ese momento)',
      'Si la letra no está en español, se puede ver traducida bajo cada línea',
      'Botón para compartir la app: la descarga de Android, la instalación en iPhone o la web, según el teléfono',
      'Más fácil de encontrar en Google (mapa del sitio y descripción de la app)',
    ],
  },
  {
    date: '1 nov 2026',
    title: 'Radios infinitas de Internet Archive',
    Icon: Radio,
    color: 'from-orange-500 to-rose-500',
    items: [
      '14 radios por género (Latina, Rock, Pop, Electrónica, Jazz, Blues, Clásica, Hip hop, Reggae, Folk, Metal, Relajo, 78 rpm y Conciertos en vivo)',
      'Nunca se detienen: antes de terminar se suman canciones de otros discos, sin repetir',
      'Solo música que se puede compartir: sellos independientes, discos antiguos digitalizados y conciertos autorizados',
      'Las radios suman canciones de tu biblioteca del mismo género: ♥ de YouTube, discos guardados y todo lo descargado',
      'Biblioteca clasificada por género (MusicBrainz): filtros por género y el género junto a cada canción y descarga',
      'Artistas conocidos en las radios: rock and roll de los 50, conciertos de Grateful Dead o Smashing Pumpkins, Pedro Infante, Duke Ellington…',
      'En la sección Música y en En vivo',
      'Menú ⋮ con Ir al álbum, al artista y discografía también en archive.org y las radios',
      'Sobre el artista en el reproductor, la biblioteca y archive.org: biografía (Wikipedia) y país, años y géneros (MusicBrainz)',
    ],
  },
  {
    date: '1 nov 2026',
    title: 'Películas gratis en español y audio más estable',
    Icon: Clapperboard,
    color: 'from-violet-500 to-fuchsia-500',
    items: [
      'Películas en español y clásicos de dominio público (Internet Archive y Wikimedia Commons): cine latino e hispano restaurado',
      'Géneros, orden y búsqueda por título, director o actor',
      'Seguir viendo: cada película sigue donde quedaste',
      'Subtítulos en español automáticos cuando la película los trae',
      'Descargar películas para verlas sin internet (por partes, se retoma si se corta)',
      'Sin "click" ni cortes de audio al salir o volver a la app',
      'Ecualizador sin chisporroteo: ya no satura (limitador) y usa un búfer de audio más grande',
      'Menos trabajo mientras suena: la posición se guarda sin reescribir la biblioteca (antes ~500 KB por segundo) y la app no redibuja de más',
      'archive.org suena directo y la app de Android queda solo como respaldo (ya no salta canciones)',
    ],
  },
  {
    date: '31 oct – 1 nov 2026',
    title: 'Sin conexión, cuenta y descargas',
    Icon: Download,
    color: 'from-emerald-500 to-teal-500',
    items: [
      'Modo sin conexión: la app abre sin internet y suena lo descargado',
      'Descargar canciones, discos, artistas y playlists, con su estado en la biblioteca',
      'Las descargas siguen al salir de la app (notificación) y se retoman solas',
      'Cuenta opcional con tu correo (código de verificación) y respaldo de la biblioteca',
      'La app de Android avisa, descarga e instala sus actualizaciones',
    ],
  },
  {
    date: '31 oct 2026',
    title: 'Ecualizador, playlists y compartir',
    Icon: SlidersHorizontal,
    color: 'from-amber-500 to-orange-500',
    items: [
      'Ecualizador de 5 bandas con preajustes y nivelador de volumen',
      'Playlists propias y vista Lista / Mosaico en todas las secciones',
      'Compartir canciones y playlists (quien las abre las puede guardar)',
      'Traducir descripciones, biografías y sinopsis',
      'La siguiente canción se prepara mientras suena la actual',
      'Botón para volver arriba, versión junto al logo y app para iPhone',
    ],
  },
  {
    date: '30 oct 2026',
    title: 'App de Android e Internet Archive',
    Icon: Smartphone,
    color: 'from-sky-500 to-cyan-500',
    items: [
      'App de Android (APK): música con la pantalla bloqueada y controles en la notificación',
      'Videos en ventana flotante al salir de la app (imagen en imagen)',
      'Buscador de Internet Archive: discos, artistas y conciertos para escuchar y guardar',
      'Discos desde enlaces ordenados por álbum, con carátula e información',
      'Música libre (Jamendo y Free Music Archive desde archive.org)',
      'Menú ⋮ del reproductor: ir al álbum, al artista y a la discografía',
    ],
  },
  {
    date: '28 – 29 oct 2026',
    title: 'Películas, TV en la tele y audio propio',
    Icon: Rocket,
    color: 'from-rose-500 to-pink-500',
    items: [
      'Películas gratis (Pluto TV a la carta y clásicos) y "Dónde ver" cada película',
      'Transmitir a la TV y control remoto con canales ▲▼',
      'Pantalla de inicio animada con la marca',
      'Audio propio de la app para seguir sonando con la pantalla bloqueada',
      'Música se reanuda sola después de un audio de WhatsApp o una llamada',
      'Información de discos y artistas, y página de diagnóstico /estado',
    ],
  },
  {
    date: '26 – 27 oct 2026',
    title: 'Radio y TV en vivo, la app instalable',
    Icon: Radio,
    color: 'from-indigo-500 to-violet-500',
    items: [
      'Radio y TV en vivo por país, ciudad y región, con favoritos y "Radios cerca de mí"',
      'App instalable (PWA) con navegación inferior y reproductor completo',
      'Sección "Para ti", radio automática al terminar la cola y tendencias por país',
      'Álbumes completos, discografía de artistas y seguir artistas',
      'Sugerencias al buscar y "Volver" regresa a donde estabas',
      'Diseño Obsidian Sonic y logo de Carlos P. Nauto Interactive',
    ],
  },
  {
    date: '21 abr 2026',
    title: 'El comienzo',
    Icon: Music2,
    color: 'from-slate-500 to-slate-400',
    items: [
      'Primera versión: películas, videos y música en un solo lugar',
      'Guardar canciones y biblioteca con filtros por artista y álbum',
      'Historial de lo escuchado y reproducción que se recuerda',
    ],
  },
]

const NUMBERS = [
  { n: '6', label: 'secciones: Inicio, Videos, Música, En vivo, Películas y Biblioteca' },
  { n: '120+', label: 'mejoras publicadas' },
  { n: '3', label: 'formas de usarla: web, Android (APK) e iPhone' },
]

export default function NovedadesPage() {
  return (
    <div className="pt-20 bg-obsidian pb-8">
      <div className="max-w-2xl mx-auto px-4 py-8">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-white font-display">
          <Sparkles className="w-7 h-7 text-fuchsia-300" /> Cómo ha crecido la app
        </h1>
        <p className="text-slate-400 text-sm mt-2">
          PulsoMedia, de Carlos P. Nauto Interactive: películas, videos, música, radio y TV. Versión actual v{process.env.NEXT_PUBLIC_APP_VERSION}.
        </p>

        <div className="grid grid-cols-3 gap-2 mt-6">
          {NUMBERS.map((x) => (
            <div key={x.n} className="rounded-2xl bg-surface-1 border border-white/8 p-3">
              <p className="text-2xl font-bold text-white font-display">{x.n}</p>
              <p className="text-[11px] leading-snug text-slate-400 mt-1">{x.label}</p>
            </div>
          ))}
        </div>

        <ol className="relative mt-10 border-l border-white/10 ml-4 space-y-10">
          {STAGES.map(({ date, title, Icon, color, items }) => (
            <li key={title} className="pl-8 relative">
              <span className={`absolute -left-[18px] top-0 w-9 h-9 rounded-full bg-gradient-to-br ${color} flex items-center justify-center shadow-lg`}>
                <Icon className="w-[18px] h-[18px] text-white" />
              </span>
              <p className="text-xs uppercase tracking-wider text-slate-500">{date}</p>
              <h2 className="text-white font-bold text-lg font-display mt-0.5">{title}</h2>
              <ul className="mt-3 space-y-1.5">
                {items.map((it) => (
                  <li key={it} className="flex gap-2 text-sm text-slate-300">
                    <span className="text-violet-400">•</span>
                    <span>{it}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>

        <div className="mt-12 flex flex-wrap gap-2">
          <Link href="/peliculas" className="rounded-full bg-violet-500 px-4 py-2 text-sm font-semibold text-white">
            Ver películas gratis
          </Link>
          <Link href="/app-android" className="rounded-full bg-surface-2 border border-white/10 px-4 py-2 text-sm text-white">
            App de Android
          </Link>
          <Link href="/app-iphone" className="rounded-full bg-surface-2 border border-white/10 px-4 py-2 text-sm text-white">
            App para iPhone
          </Link>
          <ShareAppButton />
        </div>
      </div>
    </div>
  )
}
