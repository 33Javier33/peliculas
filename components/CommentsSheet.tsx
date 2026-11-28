'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { Cast, ChevronRight, Info, Languages, Loader2, Pause, Play, Send, ThumbsUp, Trash2, X } from 'lucide-react'
import { appBrand } from '@/lib/app-flavor'
import { callAccount } from '@/lib/account-sync'
import { readAlias, saveAlias } from '@/lib/community'
import { useAccountStore } from '@/store/accountStore'
import { useLangStore } from '@/store/langStore'
import { LANGUAGES } from '@/lib/translate'
import { translateAll } from '@/components/SongAboutCard'
import { useSwipeDown } from '@/lib/use-swipe-down'
import SheetHandle from '@/components/SheetHandle'
import { compactNum, loadYtReplies, useYtSocial, type YtComment } from '@/lib/yt-social'

// Comentarios de la canción como en YouTube Music: arriba la canción que suena (con play y TV) y
// debajo la ventana de comentarios (Principales / Más recientes, traducir, respuestas y escribir).
// Se mezclan los de la app (todos los ven, se pueden escribir) y los de YouTube (solo para leer).

interface OwnComment {
  id: string
  alias: string
  text: string
  at: number
  mine: boolean
}
type Row = (YtComment & { own?: false }) | (OwnComment & { own: true; avatar: ''; likes: 0; author: string })

const rtf = typeof Intl !== 'undefined' ? new Intl.RelativeTimeFormat('es', { numeric: 'always', style: 'narrow' }) : null
function ago(at: number) {
  if (!at || !rtf) return ''
  let v = (at - Date.now()) / 1000
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, 'second'],
    [60, 'minute'],
    [24, 'hour'],
    [30, 'day'],
    [12, 'month'],
    [Infinity, 'year'],
  ]
  for (const [size, unit] of steps) {
    if (Math.abs(v) < size) return rtf.format(Math.round(v), unit)
    v /= size
  }
  return ''
}

export default function CommentsSheet({
  item,
  ytId,
  title,
  artist,
  thumbnail,
  isPlaying,
  onTogglePlay,
  onCast,
  onClose,
}: {
  item: string
  ytId?: string
  title: string
  artist: string
  thumbnail?: string
  isPlaying: boolean
  onTogglePlay: () => void
  onCast?: () => void
  onClose: () => void
}) {
  const brand = appBrand()
  const token = useAccountStore((s) => s.token)
  const [order, setOrder] = useState<'top' | 'recent'>('top')
  const yt = useYtSocial(ytId, order === 'recent')
  const [own, setOwn] = useState<OwnComment[] | null | false>(null)
  const [text, setText] = useState('')
  const [alias, setAlias] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState(false)
  // Traductor: todos los comentarios al idioma elegido (o uno por uno con «Traducir»)
  const [trAll, setTrAll] = useState(false)
  const lang = useLangStore((s) => s.lang)
  const setLang = useLangStore((s) => s.setLang)
  const swipe = useSwipeDown(onClose)

  useEffect(() => setAlias(readAlias()), [])

  const loadOwn = useCallback(async () => {
    const r = await callAccount<{ comments: OwnComment[] }>({ action: 'social', item, token: token ?? undefined }).catch(() => null)
    setOwn(r?.ok ? r.comments ?? [] : false)
  }, [item, token])
  useEffect(() => {
    setOwn(null)
    loadOwn()
  }, [loadOwn])

  const rows: Row[] = useMemo(() => {
    const mine: Row[] = (own || []).map((c) => ({ ...c, own: true as const, avatar: '' as const, likes: 0 as const, author: c.alias }))
    const theirs: Row[] = yt?.comments ?? []
    if (order === 'recent') return [...mine, ...theirs].sort((a, b) => b.at - a.at)
    return [...mine, ...theirs]
  }, [own, yt, order])

  const needLogin = () => {
    setError('Inicia sesión (ícono de persona, arriba) para comentar')
    useAccountStore.getState().setOpen(true)
  }

  const send = async () => {
    if (busy || own === false) return
    if (!token) return needLogin()
    const a = alias.trim()
    if (!a) return setError('Escribe tu nombre público (se muestra en vez de tu correo)')
    if (!text.trim()) return
    saveAlias(a)
    setBusy(true)
    setError('')
    const r = await callAccount<{ comment: OwnComment }>({ action: 'comment', token, item, alias: a, text: text.trim() })
    setBusy(false)
    if (!r.ok) {
      if (r.error === 'session') return needLogin()
      return setError(r.error || 'No se pudo publicar')
    }
    setText('')
    setOwn((o) => [r.comment, ...(o || [])])
  }

  const remove = async (id: string) => {
    if (!token) return
    setOwn((o) => (o ? o.filter((c) => c.id !== id) : o))
    await callAccount({ action: 'uncomment', token, id })
  }

  const loading = (ytId && yt === undefined) || own === null
  const count = (yt?.commentCount ?? 0) + (own ? own.length : 0)

  return (
    <div className="fixed inset-0 z-[110] flex flex-col bg-black/60" role="dialog" aria-modal="true" aria-label="Comentarios">
      {/* La canción que suena (tocarla vuelve al reproductor) */}
      <div className="shrink-0 bg-obsidian pt-[max(env(safe-area-inset-top),8px)]">
        <div className="max-w-md mx-auto flex items-center gap-3 px-4 py-2.5">
          <button onClick={onClose} className="flex items-center gap-3 min-w-0 flex-1 text-left" aria-label="Volver al reproductor">
            <span className="relative w-12 h-12 shrink-0 rounded-md overflow-hidden bg-surface-2">
              {thumbnail && <Image src={thumbnail} alt="" fill sizes="48px" className="object-cover" />}
            </span>
            <span className="min-w-0">
              <span className="block text-white font-bold truncate">{title}</span>
              <span className="block text-slate-400 text-sm truncate">{artist}</span>
            </span>
          </button>
          {onCast && (
            <button onClick={onCast} className="w-11 h-11 flex items-center justify-center text-white" aria-label="Escuchar en la TV">
              <Cast className="w-6 h-6" />
            </button>
          )}
          <button onClick={onTogglePlay} className="w-11 h-11 flex items-center justify-center text-white" aria-label={isPlaying ? 'Pausar' : 'Reproducir'}>
            {isPlaying ? <Pause className="w-7 h-7" fill="currentColor" /> : <Play className="w-7 h-7" fill="currentColor" />}
          </button>
        </div>
      </div>

      <div style={swipe.style} className="relative flex-1 min-h-0 w-full max-w-md mx-auto flex flex-col rounded-t-2xl bg-surface-1 border-t border-white/10">
        <div {...swipe.dragProps} className="shrink-0 px-4 pt-2.5">
          <SheetHandle className="-mb-1" />
          <div className="mt-2 flex items-center gap-2">
            <h2 className="flex-1 text-white text-2xl font-bold font-display">
              Comentarios{count > 0 && <span className="ml-2 text-base font-semibold text-slate-400">{compactNum(count)}</span>}
            </h2>
            <button onClick={() => setInfo((v) => !v)} className="w-10 h-10 flex items-center justify-center text-white" aria-label="Sobre los comentarios" aria-expanded={info}>
              <Info className="w-6 h-6" />
            </button>
            <button onClick={onClose} className="w-10 h-10 flex items-center justify-center text-white" aria-label="Cerrar comentarios">
              <X className="w-6 h-6" />
            </button>
          </div>
          <div className="mt-2 mb-3 flex gap-2" role="tablist" aria-label="Orden de los comentarios">
            {(
              [
                ['top', 'Principales'],
                ['recent', 'Más recientes'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={order === k}
                onClick={() => setOrder(k)}
                className={`px-4 py-2 rounded-lg text-sm font-semibold ${order === k ? 'bg-white text-black' : 'bg-surface-2 text-slate-200'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {/* Traductor de los comentarios */}
        <div className="shrink-0 px-4 pb-3 flex items-center gap-2">
          <button
            onClick={() => setTrAll((v) => !v)}
            aria-pressed={trAll}
            className={`h-9 inline-flex items-center gap-2 rounded-full px-3.5 text-sm font-semibold ${trAll ? 'bg-violet-500/25 text-violet-100 border border-violet-400/50' : 'bg-surface-2 text-slate-200 border border-transparent'}`}
          >
            <Languages className="w-4 h-4" /> {trAll ? 'Ver originales' : 'Traducir todos'}
          </button>
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="Idioma de la traducción"
            className="h-9 min-w-0 flex-1 rounded-full bg-surface-2 px-3 text-sm text-slate-200 outline-none"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        {info && (
          <p className="shrink-0 px-4 py-3 bg-surface-2/80 text-sm text-slate-300">
            Los comentarios de YouTube son solo para leer. Lo que escribes aquí queda en {brand} y lo ven todos los que escuchan esta canción. Comenta con respeto.
          </p>
        )}

        <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
          {loading && rows.length === 0 && (
            <li className="py-8 flex justify-center text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin" />
            </li>
          )}
          {!loading && rows.length === 0 && (
            <li className="py-8 text-center text-slate-400 text-sm">{yt?.commentsOff ? 'Los comentarios de YouTube están desactivados en este video. ' : ''}Nadie comentó aún. ¡Sé el primero!</li>
          )}
          {rows.map((c) => (
            <CommentItem key={c.id} c={c} brand={brand} trAll={trAll} onRemove={c.own && c.mine ? () => remove(c.id) : undefined} />
          ))}
        </ul>

        {/* Escribir (queda en la app) */}
        {own !== false && (
          <div className="shrink-0 border-t border-white/8 px-4 pt-2.5 pb-[max(env(safe-area-inset-bottom),12px)] bg-surface-1">
            {error && <p className="mb-2 text-xs text-amber-300">{error}</p>}
            {token && !readAlias() && (
              <input
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                maxLength={40}
                placeholder="Tu nombre público (se ve en vez de tu correo)"
                className="mb-2 w-full rounded-full bg-surface-2 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 outline-none"
              />
            )}
            <div className="flex items-center gap-2">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onFocus={() => !token && needLogin()}
                maxLength={500}
                rows={text.length > 50 ? 3 : 1}
                placeholder={token ? '🤔 Me recuerda a…' : `Inicia sesión para comentar en ${brand}`}
                className="flex-1 resize-none rounded-3xl bg-surface-2 px-4 py-3 text-[15px] text-white placeholder:text-slate-400 outline-none"
              />
              {text.trim() && (
                <button onClick={send} disabled={busy} className="w-11 h-11 shrink-0 rounded-full bg-white text-black flex items-center justify-center disabled:opacity-40" aria-label="Publicar comentario">
                  {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function CommentItem({ c, brand, onRemove, reply = false, trAll = false }: { c: Row; brand: string; onRemove?: () => void; reply?: boolean; trAll?: boolean }) {
  const lang = useLangStore((s) => s.lang)
  const langName = LANGUAGES.find((l) => l.code === lang)?.name?.toLowerCase() ?? lang
  // Traducción hecha (y a qué idioma); «manual»: lo que eligió en este comentario
  const [tr, setTr] = useState<{ lang: string; text: string } | null>(null)
  const [manual, setManual] = useState<boolean | null>(null)
  const [trBusy, setTrBusy] = useState(false)
  const [trFail, setTrFail] = useState(false)
  useEffect(() => setManual(null), [trAll])
  const showTr = manual ?? trAll
  const [replies, setReplies] = useState<YtComment[] | null>(null)
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const nReplies = !c.own ? c.replies ?? 0 : 0

  // Se traduce al mostrarla (y de nuevo si cambia el idioma)
  useEffect(() => {
    if (!showTr || tr?.lang === lang || !c.text.trim()) return
    let alive = true
    setTrBusy(true)
    setTrFail(false)
    translateAll([c.text], lang)
      .then(([out]) => alive && setTr({ lang, text: out }))
      .catch(() => alive && setTrFail(true))
      .finally(() => alive && setTrBusy(false))
    return () => {
      alive = false
    }
  }, [showTr, lang, c.text, tr?.lang])
  const translate = () => setManual(!showTr)
  const toggleReplies = async () => {
    if (open) return setOpen(false)
    setOpen(true)
    if (!replies) setReplies(await loadYtReplies(c.id))
  }
  const name = c.author || '?'

  return (
    <li className={`flex gap-3 ${reply ? 'pt-3' : 'pt-5'}`}>
      {c.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={c.avatar} alt="" referrerPolicy="no-referrer" loading="lazy" className={`${reply ? 'w-7 h-7' : 'w-9 h-9'} rounded-full shrink-0 bg-surface-2`} />
      ) : (
        <span className={`${reply ? 'w-7 h-7' : 'w-9 h-9'} rounded-full shrink-0 bg-violet-500/30 text-violet-100 text-sm font-bold flex items-center justify-center`}>
          {name.replace(/^@/, '').charAt(0).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-slate-400 truncate">
          {name} · {ago(c.at)}
          {c.own && <span className="ml-1.5 text-[11px] font-semibold text-violet-300">en {brand}</span>}
        </p>
        <p className="mt-0.5 text-[15px] leading-snug text-white whitespace-pre-line break-words">{showTr && tr?.lang === lang ? tr.text : c.text}</p>
        <button onClick={translate} className="mt-2 text-sm text-slate-400 inline-flex items-center gap-1.5">
          {trBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {trFail && showTr ? 'No se pudo traducir' : showTr ? 'Ver original' : `Traducir al ${langName}`}
        </button>
        <div className="mt-2 flex items-center gap-5 text-slate-300">
          <span className="inline-flex items-center gap-1.5 text-sm">
            <ThumbsUp className="w-4 h-4" /> {c.likes > 0 ? compactNum(c.likes) : ''}
          </span>
          {onRemove && (
            <button
              onClick={() => (confirm ? onRemove() : (setConfirm(true), setTimeout(() => setConfirm(false), 4000)))}
              className={`inline-flex items-center gap-1 text-sm ${confirm ? 'text-red-300' : 'text-slate-400'}`}
              aria-label={confirm ? 'Toca otra vez para borrar' : 'Borrar mi comentario'}
            >
              <Trash2 className="w-4 h-4" /> {confirm ? 'Toca otra vez' : ''}
            </button>
          )}
        </div>
        {nReplies > 0 && (
          <button onClick={toggleReplies} className="mt-3 inline-flex items-center gap-1 text-[15px] font-bold text-white" aria-expanded={open}>
            {nReplies} {nReplies === 1 ? 'respuesta' : 'respuestas'}
            <ChevronRight className={`w-4 h-4 transition-transform ${open ? 'rotate-90' : ''}`} />
          </button>
        )}
        {open && (
          <ul className="border-l border-white/10 pl-3 mt-1">
            {!replies && (
              <li className="py-2">
                <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
              </li>
            )}
            {replies?.map((r) => <CommentItem key={r.id} c={r} brand={brand} trAll={trAll} reply />)}
          </ul>
        )}
      </div>
    </li>
  )
}
