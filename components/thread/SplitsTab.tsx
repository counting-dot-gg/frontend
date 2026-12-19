'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import Link from 'next/link'
import type { Socket } from 'socket.io-client'
import { API } from '@/lib/apiBase'
import { ensureCounters, lookupCounter } from '@/lib/counterDirectory'
import { useColumns, type ColumnDef } from '@/lib/useColumns'
import { ColumnHeader, ColumnsMenu } from '@/components/ui/ColumnHeaders'
import { getReplayHref, type SpeedRecord } from '@/components/stats/SpeedTable'
import { Bar, SkeletonStyles } from '@/components/Skeleton'
import SpeedRecords from './SpeedRecords'
import WideTabs from './WideTabs'
import { secs } from '@/lib/speedTime'
import { useThreadStats } from '@/lib/threadStatsStore'
import { dayStart, useEasternDay } from '@/lib/easternDay'
import { groupByGet, isGet, lastFinished, type GetGroup, type Run, type SplitEntry } from './speedFeed'
import { isDecimalValidationType } from '@/lib/validationTypes'

interface Props {
  splits: SplitEntry[]
  threadName: string
  isLoggedIn?: boolean
  viewerUUID?: string
  socket?: Socket | null
  countsPerSplit?: number
  splitsPerGet?: number
  loadedPosts?: () => Iterable<CountPost>
  threadUUID?: string
  validationType?: string
  doubleThread?: boolean
  userRoles?: string[]
}

interface CountPost { thread?: string; rawCount?: string; isValidCount?: boolean; stricken?: boolean; validCountNumber?: number; timestamp?: string; authorUUID?: string }

interface Person { uuid: string; name: string; avatar?: string }

interface Best { ms: number; href?: string; label?: string; counters: string[]; rank?: number }

interface Bests {
  splitRecord: Best | null; getRecord: Best | null; splitPb: Best | null; getPb: Best | null; hourRecord: Best | null; hourPb: Best | null
  splitToday: Best | null; getToday: Best | null; hourToday: Best | null
}

interface LivePost { vcn: number; at: number; author: string; text?: string }

const COLUMNS: ColumnDef[] = [
  { key: 'who', label: 'Counters', on: true },
  { key: 'cps', label: 'Counts per second', on: true },
  { key: 'pb', label: '± your PB' },
  { key: 'record', label: '± world record' },
  { key: 'prev', label: '± previous' },
  { key: 'mspc', label: 'ms per count' },
  { key: 'clock', label: 'Finished' },
  { key: 'time', label: 'Time', on: true, locked: true },
]

const HEAD: Record<string, string> = { who: 'Counters', cps: 'c/s', pb: '±PB', record: '±WR', prev: '±Prev', mspc: 'ms/c', clock: 'Finished', time: 'Time' }
const WIDTH: Record<string, string> = { who: '76px', cps: '44px', pb: '60px', record: '62px', prev: '60px', mspc: '44px', clock: '64px', time: '80px' }
const COUNT_WIDTH = 92
const COUNT_WIDTH_MAX = 170
const COUNT_CHAR_PX = 6.5
const GAP = 8
const PAD = 12
const IDLE_MS = 60_000
const TICK_MS = 100
const DEFAULT_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png'

const mono: CSSProperties = { fontFamily: 'var(--font-sans)', fontVariantNumeric: 'tabular-nums' }
const LINK: CSSProperties = { textDecoration: 'underline', textDecorationStyle: 'dotted', textDecorationColor: 'var(--thread-line)', textUnderlineOffset: 3 }

function rate(cps: number) {
  return cps < 0.01 ? '—' : cps.toFixed(2)
}

function signed(diff: number) {
  return `${diff < 0 ? '−' : '+'}${(Math.abs(diff) / 1000).toFixed(3)}`
}

function shownNumber(raw: string, decimal: boolean) {
  return decimal && /^\d+$/.test(raw) ? Number(raw).toLocaleString() : raw
}

function template(shown: string[], countWidth: number) {
  const cols = shown.map(k => WIDTH[k])
  cols.splice(shown[0] === 'who' ? 1 : 0, 0, 'minmax(0, 1fr)')
  return [`${countWidth + PAD}px`, ...cols, '14px'].join(' ')
}

function countWidthFor(numbers: string[], decimal: boolean) {
  const longest = Math.max(0, ...numbers.map(n => shownNumber(n, decimal).length))
  return Math.round(Math.min(COUNT_WIDTH_MAX, Math.max(COUNT_WIDTH, longest * COUNT_CHAR_PX)))
}

function withSpacer(shown: string[], cells: ReactNode[]) {
  const out = [...cells]
  out.splice(shown[0] === 'who' ? 1 : 0, 0, <span key="spacer" />)
  return out
}

type Rgba = [number, number, number, number]

let probe: CanvasRenderingContext2D | null = null

function parseColor(c: string): Rgba | null {
  if (!c || c === 'transparent') return null
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!probe) return null
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = '#000'
  probe.fillStyle = c
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
  return [r, g, b, a / 255]
}

function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3]
  return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1]
}

function mix(from: Rgba, to: Rgba, t: number): Rgba {
  return [0, 1, 2, 3].map(i => from[i] + (to[i] - from[i]) * t) as Rgba
}

const STOP = /(?:rgba?|lab|lch|oklab|oklch|color|hsla?)\([^()]*\)|#[0-9a-f]{3,8}\b/gi

function gradientAt(image: string, t: number): Rgba | null {
  if (!image.startsWith('linear-gradient(') || /linear-gradient\((?:to |-?[\d.]+(?:deg|turn|rad))/.test(image)) return null
  const stops = (image.match(STOP) ?? []).map(parseColor).filter((c): c is Rgba => c != null)
  if (!stops.length) return null
  if (stops.length === 1) return stops[0]
  const at = Math.min(1, Math.max(0, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(at))
  return mix(stops[i], stops[i + 1], at - i)
}

function surfaceOf(el: HTMLElement | null): string {
  const layers: Rgba[] = []
  const mid = el ? el.getBoundingClientRect().top + Math.min(el.clientHeight, window.innerHeight) / 2 : 0
  for (let node = el; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (style.backgroundImage !== 'none') {
      const box = node.getBoundingClientRect()
      const g = gradientAt(style.backgroundImage, (mid - box.top) / Math.max(1, box.height))
      if (g && g[3] > 0) layers.push(g)
    }
    const c = parseColor(style.backgroundColor)
    if (!c || c[3] === 0) continue
    layers.push(c)
    if (c[3] >= 1) break
  }
  if (!layers.length || layers[layers.length - 1][3] < 1) return 'var(--background)'
  const [r, g, b] = layers.reduceRight<Rgba>((under, top) => over(top, under), layers[layers.length - 1])
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`
}

function useSurface() {
  const ref = useRef<HTMLDivElement>(null)
  const [color, setColor] = useState('var(--background)')
  useLayoutEffect(() => {
    const find = () => setColor(surfaceOf(ref.current))
    find()
    const watch = new MutationObserver(find)
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-night-mode', 'style'] })
    window.addEventListener('resize', find)
    return () => {
      watch.disconnect()
      window.removeEventListener('resize', find)
    }
  }, [])
  return { ref, color }
}

function usePeople(uuids: string[]) {
  const [, setVersion] = useState(0)
  const key = uuids.join(',')
  useEffect(() => {
    const wanted = key ? key.split(',') : []
    if (!wanted.length) return
    let live = true
    ensureCounters(wanted).then(() => { if (live) setVersion(v => v + 1) })
    return () => { live = false }
  }, [key])
  return useCallback((uuid: string): Person => {
    const c = lookupCounter(uuid)
    return { uuid, name: c?.name ?? '', avatar: c?.avatarUrl }
  }, [])
}

async function best(threadName: string, type: 'speed' | 'splitSpeed', viewer?: string, from?: number): Promise<Best | null> {
  const body: Record<string, unknown> = { thread: threadName, type, limit: 1, realOnly: true, best: true }
  if (viewer) body.selectedUserUUIDs = [viewer]
  if (from !== undefined) body.from = from
  const res = await fetch(`${API}/api/stats/speed`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`speed ${res.status}`)
  const d = await res.json()
  const r: SpeedRecord | undefined = d.records?.[0]
  return r ? { ms: r.time, href: getReplayHref(threadName, r), counters: r.qualifiedCounters ?? [] } : null
}

interface HourRow { uuid: string; count: number; bestDay: string }

function hourBest(rows: HourRow[], who: (r: HourRow) => boolean): Best | null {
  const top = rows.find(who)
  if (!top) return null
  const tied = rows.filter(r => who(r) && r.count === top.count && r.bestDay === top.bestDay).map(r => r.uuid)
  return { ms: top.count, label: top.count.toLocaleString(), counters: tied }
}

function placed(b: Best | null, rows: HourRow[]): Best | null {
  return b && { ...b, rank: 1 + rows.filter(r => r.count > b.ms).length }
}

async function place(threadName: string, type: 'speed' | 'splitSpeed', viewer: string): Promise<{ rank: number } | null> {
  const res = await fetch(`${API}/api/stats/personal/speed`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thread: threadName, counter: viewer, type, solo: false }),
  })
  if (!res.ok) throw new Error(`place ${res.status}`)
  const d: { board?: { rank: number; uuid: string }[] } = await res.json()
  const mine = d.board?.find(b => b.uuid === viewer)
  return mine ? { rank: mine.rank } : null
}

function withPlace(b: Best | null, p: { rank: number } | null): Best | null {
  return b && p ? { ...b, ...p } : b
}

async function hours(threadUUID: string | undefined, viewer?: string): Promise<{ record: Best | null; pb: Best | null }> {
  if (!threadUUID) return { record: null, pb: null }
  const res = await fetch(`${API}/api/stats/days`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grain: 'hour', threads: [threadUUID] }),
  })
  if (!res.ok) throw new Error(`hours ${res.status}`)
  const rows: HourRow[] = (await res.json()).rows ?? []
  return { record: hourBest(rows, () => true), pb: viewer ? placed(hourBest(rows, r => r.uuid === viewer), rows) : null }
}

const BESTS_REFRESH_MS = 5 * 60_000
const BESTS_RETRY_MS = [10_000, 30_000, 60_000]

const NO_BESTS: Bests = {
  splitRecord: null, getRecord: null, splitPb: null, getPb: null, hourRecord: null, hourPb: null,
  splitToday: null, getToday: null, hourToday: null,
}

function useBests(threadName: string, threadUUID: string | undefined, viewer: string | undefined, todayStart: number) {
  const [bests, setBests] = useState<Bests | null>(null)
  useEffect(() => {
    let live = true
    let retry: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    const load = () => Promise.all([
      best(threadName, 'splitSpeed'),
      best(threadName, 'speed'),
      viewer ? best(threadName, 'splitSpeed', viewer) : null,
      viewer ? best(threadName, 'speed', viewer) : null,
      hours(threadUUID, viewer),
      viewer ? place(threadName, 'splitSpeed', viewer) : null,
      viewer ? place(threadName, 'speed', viewer) : null,
      viewer ? best(threadName, 'splitSpeed', viewer, todayStart) : null,
      viewer ? best(threadName, 'speed', viewer, todayStart) : null,
    ])
      .then(([splitRecord, getRecord, splitPb, getPb, hour, splitPlace, getPlace, splitToday, getToday]) => {
        if (live) {
          failures = 0
          setBests({
            splitRecord, getRecord, splitPb: withPlace(splitPb, splitPlace), getPb: withPlace(getPb, getPlace), hourRecord: hour.record, hourPb: hour.pb,
            splitToday, getToday, hourToday: null,
          })
        }
      })
      .catch(() => {
        if (!live) return
        clearTimeout(retry)
        const wait = BESTS_RETRY_MS[failures]
        failures += 1
        if (wait != null) retry = setTimeout(load, wait)
      })
    load()
    const id = setInterval(load, BESTS_REFRESH_MS)
    return () => { live = false; clearInterval(id); clearTimeout(retry) }
  }, [threadName, threadUUID, viewer, todayStart])
  return bests
}

function fastest(entries: SplitEntry[], get: boolean, viewer?: string): Best | null {
  let found: SplitEntry | null = null
  for (const e of entries) {
    if (isGet(e) !== get || !e.replay || !(e.split > 0)) continue
    if (viewer && !(e.counters ?? []).includes(viewer)) continue
    if (!found || e.split < found.split) found = e
  }
  return found ? { ms: found.split, href: found.replay!, counters: found.counters ?? [] } : null
}

function quicker(saved: Best | null, seen: Best | null) {
  return seen && (!saved || seen.ms < saved.ms) ? seen : saved
}

function beaten(saved: Best | null, seen: Best | null) {
  return saved && seen && seen.ms < saved.ms ? seen : saved
}

interface DailyEntry { counter?: { uuid?: string }; hour?: number; bestHour?: number }

function hourToday(daily: DailyEntry[], viewer?: string): Best | null {
  const mine = viewer ? daily.find(e => e.counter?.uuid === viewer) : undefined
  const n = Math.max(mine?.hour ?? 0, mine?.bestHour ?? 0)
  return n > 0 && viewer ? { ms: n, label: n.toLocaleString(), counters: [viewer] } : null
}

function withLiveBests(saved: Bests, splits: SplitEntry[], viewer: string | undefined, todayStart: number, daily: DailyEntry[]): Bests {
  const today = splits.filter(e => (e.at ?? 0) >= todayStart)
  return {
    ...saved,
    splitToday: viewer ? quicker(saved.splitToday, fastest(today, false, viewer)) : null,
    getToday: viewer ? quicker(saved.getToday, fastest(today, true, viewer)) : null,
    hourToday: hourToday(daily, viewer),
    splitRecord: beaten(saved.splitRecord, fastest(splits, false)),
    getRecord: beaten(saved.getRecord, fastest(splits, true)),
    splitPb: viewer ? quicker(saved.splitPb, fastest(splits, false, viewer)) : saved.splitPb,
    getPb: viewer ? quicker(saved.getPb, fastest(splits, true, viewer)) : saved.getPb,
  }
}

function asLive(p: CountPost | undefined): LivePost | null {
  if (!p?.isValidCount || p.stricken || p.validCountNumber == null || !p.authorUUID) return null
  const at = Number(p.timestamp)
  return Number.isFinite(at) ? { vcn: p.validCountNumber, at, author: p.authorUUID, text: p.rawCount || undefined } : null
}

function useLive(socket: Socket | null | undefined, threadUUID: string | undefined, since: number | null, sinceAt: number | null, loadedPosts?: () => Iterable<CountPost>) {
  const [posts, setPosts] = useState<LivePost[]>([])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!socket) return
    const onPost = (data: { post?: CountPost }) => {
      const from = data?.post?.thread
      if (from && threadUUID && from !== threadUUID) return
      const p = asLive(data?.post)
      if (p) setPosts(prev => [...prev.filter(q => q.vcn !== p.vcn).slice(-400), p])
    }
    socket.on('post', onPost)
    return () => { socket.off('post', onPost) }
  }, [socket, threadUUID])
  const merged = new Map<number, LivePost>()
  for (const p of loadedPosts?.() ?? []) {
    const l = asLive(p)
    if (l) merged.set(l.vcn, l)
  }
  for (const p of posts) merged.set(p.vcn, p)
  const recent = since == null ? [] : [...merged.values()].filter(p => p.vcn > since).sort((a, b) => a.vcn - b.vcn)
  const latest = recent[recent.length - 1]
  const lastAt = latest?.at ?? (since == null ? null : sinceAt)
  const active = lastAt != null && now - lastAt < IDLE_MS
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [active])
  if (!latest) {
    if (!active || since == null || lastAt == null) return null
    return { vcn: since, text: '—', now: Math.max(now, lastAt), who: [] as string[], active }
  }
  const counts = new Map<string, number>()
  for (const p of recent) counts.set(p.author, (counts.get(p.author) ?? 0) + 1)
  const top = Math.max(0, ...counts.values())
  const who = [...counts.entries()].filter(([, c]) => c * 4 >= top).sort((a, b) => b[1] - a[1]).map(([u]) => u)
  return { vcn: latest.vcn, text: latest.text ?? String(latest.vcn), now: active ? Math.max(now, latest.at) : latest.at, who, active }
}

function Faces({ who, surface, max = 4 }: { who: Person[]; surface: string; max?: number }) {
  const shown = who.slice(0, max)
  const more = who.length - shown.length
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', flex: 'none' }}>
      {shown.map((p, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={p.uuid}
          src={p.avatar ?? DEFAULT_AVATAR}
          alt={p.name}
          title={p.name}
          width={18}
          height={18}
          style={{ borderRadius: '50%', marginLeft: i ? -5 : 0, boxShadow: `0 0 0 2px ${surface}` }}
        />
      ))}
      {more > 0 && <span style={{ marginLeft: 4, fontSize: 11, color: 'var(--thread-muted)' }}>+{more}</span>}
    </span>
  )
}

function Delta({ diff, size }: { diff: number | null; size: number }) {
  if (diff == null || !Number.isFinite(diff)) return <Muted>—</Muted>
  return <span style={{ ...mono, fontSize: size, fontWeight: 700, textAlign: 'right', color: diff < 0 ? 'var(--success)' : 'var(--danger)' }}>{signed(diff)}</span>
}

function Muted({ children }: { children: ReactNode }) {
  return <span style={{ ...mono, fontSize: 11, color: 'var(--thread-muted)', textAlign: 'right', whiteSpace: 'nowrap' }}>{children}</span>
}

function TimeLink({ ms, href, color, size, live }: { ms: number; href?: string; color: string; size: number; live?: boolean }) {
  const style: CSSProperties = { ...mono, fontSize: size, fontWeight: 800, color, textAlign: 'right' }
  const text = live ? secs(Math.floor(ms / 1000) * 1000, 0) : secs(ms, 3)
  return href ? <Link href={href} style={{ ...style, ...LINK }}>{text}</Link> : <span style={style}>{text}</span>
}

interface Row extends Run {
  get: boolean
  live?: boolean
  pending?: boolean
  projected?: number | null
  you: boolean
  who: Person[]
}

interface Ctx { bests: Bests; loading: boolean; surface: string; pin?: string; countWidth: number; decimal: boolean }

function cell(key: string, r: Row, { bests, loading, surface }: Ctx) {
  const pb = (r.get ? bests.getPb : bests.splitPb)?.ms ?? null
  const record = (r.get ? bests.getRecord : bests.splitRecord)?.ms ?? null
  const ms = r.live ? r.projected ?? null : r.ms
  const small = r.get ? 12 : 11
  if (r.pending && key !== 'who') {
    return key === 'time'
      ? <span key={key} style={{ ...mono, fontSize: r.get ? 15 : 13, color: 'var(--thread-muted)', textAlign: 'right' }}>—</span>
      : <span key={key} />
  }
  if (loading && (key === 'pb' || key === 'record')) return <Bar key={key} w={36} h={10} style={{ justifySelf: 'end' }} />
  switch (key) {
    case 'who': return <Faces key={key} who={r.who} surface={surface} />
    case 'cps': return <Muted key={key}>{r.counts > 0 && r.ms > 0 ? rate(r.counts / (r.ms / 1000)) : ''}</Muted>
    case 'pb': return <Delta key={key} diff={r.you && ms != null && pb != null ? ms - pb : null} size={small} />
    case 'record': return <Delta key={key} diff={ms != null && record != null ? ms - record : null} size={small} />
    case 'prev': return <Delta key={key} diff={!r.live && r.prev != null ? r.ms - r.prev : null} size={small} />
    case 'mspc': return <Muted key={key}>{r.counts > 0 ? Math.round(r.ms / r.counts) : ''}</Muted>
    case 'clock': return <Muted key={key}>{!r.live && r.at ? new Date(r.at).toLocaleTimeString([], { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''}</Muted>
    default: {
      const color = r.live ? 'var(--thread-ink)'
        : record != null && r.ms <= record ? 'var(--gold)'
        : r.you && pb != null && r.ms <= pb ? 'var(--success)'
        : 'var(--thread-ink)'
      return <TimeLink key={key} ms={r.ms} href={r.live ? undefined : r.replay} color={color} size={r.get ? 15 : 13} live={r.live} />
    }
  }
}

function Line({ r, shown, ctx, open, onToggle }: { r: Row; shown: string[]; ctx: Ctx; open?: boolean; onToggle?: () => void }) {
  const tint = r.get && open ? 'var(--thread-accent-soft)' : undefined
  const toggles = r.get && !!onToggle
  const onRowClick = (e: MouseEvent<HTMLDivElement>) => {
    if (!(e.target as HTMLElement).closest('a')) onToggle?.()
  }
  const number = (
    <span style={{ ...mono, fontSize: r.get ? 13 : 12, fontWeight: r.get ? 800 : 400, color: r.get || r.live ? 'var(--thread-ink)' : 'var(--thread-muted)', paddingLeft: r.get ? 0 : 12, minWidth: 0, overflowWrap: 'break-word', lineHeight: 1.25 }}>
      {r.number ? shownNumber(r.number, ctx.decimal) : ''}
    </span>
  )
  return (
    <div
      onClick={toggles ? onRowClick : undefined}
      style={{
        cursor: toggles ? 'pointer' : undefined,
        display: 'grid', gridTemplateColumns: template(shown, ctx.countWidth), alignItems: 'center', columnGap: GAP,
        padding: `${r.get ? 8 : 5}px ${PAD}px ${r.get ? 8 : 5}px 0`, background: tint,
        borderBottom: r.live && !r.get ? 'none' : '1px solid var(--thread-line)',
      }}
    >
      <span style={{ position: 'sticky', left: 0, zIndex: 1, alignSelf: 'stretch', display: 'flex', alignItems: 'center', paddingLeft: PAD, background: ctx.pin ? (tint ? `linear-gradient(${tint}, ${tint}), ${ctx.pin}` : ctx.pin) : undefined }}>
        {toggles
          ? <button type="button" aria-expanded={open} style={{ padding: 0, background: 'none', border: 'none', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}>{number}</button>
          : number}
      </span>
      {withSpacer(shown, shown.map(k => cell(k, r, ctx)))}
      <span />
    </div>
  )
}

function aheadOf(projected: number | null, target: Best | null): boolean | null {
  return projected == null || target == null ? null : projected < target.ms
}

function Progress({ counts, of, ahead }: { counts: number; of: number; ahead: boolean | null }) {
  const color = ahead ? 'var(--success)' : 'var(--thread-muted)'
  return (
    <div style={{ padding: `0 ${PAD}px 6px ${PAD + 12}px`, borderBottom: '1px solid var(--thread-line)' }}>
      <div style={{ position: 'relative', height: 3, background: 'var(--thread-line)', borderRadius: 2 }}>
        <div style={{ position: 'absolute', inset: 0, width: `${Math.min(100, (counts / of) * 100)}%`, background: color, borderRadius: 2 }} />
      </div>
    </div>
  )
}

function BestCell({ b, people, surface, color = 'var(--thread-ink)' }: { b: Best | null; people?: (u: string) => Person; surface: string; color?: string }) {
  if (!b) return <span style={{ ...mono, fontSize: 13, color: 'var(--thread-muted)' }}>—</span>
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
      {b.href
        ? <Link href={b.href} style={{ ...mono, fontSize: 13, fontWeight: 800, color, ...LINK }}>{b.label ?? secs(b.ms, 3)}</Link>
        : <span style={{ ...mono, fontSize: 13, fontWeight: 800, color }}>{b.label ?? secs(b.ms, 3)}</span>}
      {b.rank != null && (
        <span style={{ ...mono, fontSize: 11, fontWeight: 700, color: 'var(--thread-muted)', whiteSpace: 'nowrap' }}>
          #{b.rank}
        </span>
      )}
      {people && <Faces who={b.counters.map(people)} surface={surface} max={3} />}
    </span>
  )
}

function BestSlot({ b, loading, people, surface, color }: { b: Best | null; loading: boolean; people?: (u: string) => Person; surface: string; color?: string }) {
  return loading ? <Bar w={56} h={14} /> : <BestCell b={b} people={people} surface={surface} color={color} />
}

function matchesPb(today: Best | null, pb: Best | null, higherIsBetter: boolean) {
  if (!today || !pb) return false
  return higherIsBetter ? today.ms >= pb.ms : today.ms <= pb.ms
}

const LABEL: CSSProperties = { fontSize: 12, fontWeight: 700, color: 'var(--thread-ink)' }
const HEADING: CSSProperties = { fontSize: 11, color: 'var(--thread-muted)' }

function shortDay(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

type View = 'runs' | 'records'
const VIEWS: { value: View; label: string }[] = [{ value: 'runs', label: 'Runs' }, { value: 'records', label: 'Records' }]

function BestsBlock({ bests, loading, people, surface, dayLabel }: { bests: Bests; loading: boolean; people: (u: string) => Person; surface: string; dayLabel?: string }) {
  const rows: [string, Best | null, Best | null, Best | null, boolean][] = [
    ['Split', bests.splitToday, bests.splitPb, bests.splitRecord, false],
    ['Get', bests.getToday, bests.getPb, bests.getRecord, false],
    ['Hour', bests.hourToday, bests.hourPb, bests.hourRecord, true],
  ]
  const withToday = !!dayLabel
  const columns = withToday ? '44px minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.5fr)' : '44px minmax(0, 1fr) minmax(0, 1.5fr)'
  return (
    <div style={{ display: 'grid', gridTemplateColumns: columns, alignItems: 'center', gap: '4px 10px', padding: `0 ${PAD}px 8px`, borderBottom: '1px solid var(--thread-line)' }}>
      {loading && <SkeletonStyles />}
      <span />
      {withToday && <span style={HEADING}>{dayLabel}</span>}
      <span style={HEADING}>PB</span>
      <span style={HEADING}>WR</span>
      {rows.map(([label, today, pb, wr, higher]) => (
        <Fragment key={label}>
          <span style={LABEL}>{label}</span>
          {withToday && <BestSlot b={today} loading={loading} surface={surface} color={matchesPb(today, pb, higher) ? 'var(--success)' : undefined} />}
          <BestSlot b={pb} loading={loading} surface={surface} />
          <BestSlot b={wr} loading={loading} people={people} surface={surface} />
        </Fragment>
      ))}
    </div>
  )
}

function nextGetNumber(groups: GetGroup[], perGet: number) {
  const [last, before] = [groups[1]?.head?.number, groups[2]?.head?.number]
  if (!last || !/^\d+$/.test(last)) return ''
  const step = before && /^\d+$/.test(before) ? Number(last) - Number(before) : perGet
  return String(Number(last) + (step > 0 ? step : perGet))
}

export default function SplitsTab({ splits, threadName, isLoggedIn = false, viewerUUID, socket, countsPerSplit = 100, splitsPerGet = 10, loadedPosts, threadUUID, validationType, doubleThread, userRoles }: Props) {
  const { ref, color: surface } = useSurface()
  const cols = useColumns('speed-live', COLUMNS, isLoggedIn)
  const shown = cols.shown
  const day = useEasternDay()
  const todayStart = useMemo(() => dayStart(day), [day])
  const dayLabel = isLoggedIn && viewerUUID ? `${shortDay(day)} PB` : undefined
  const { dailyHOC } = useThreadStats()
  const savedBests = useBests(threadName, threadUUID, isLoggedIn ? viewerUUID : undefined, todayStart)
  const loading = savedBests == null
  const bests = useMemo(
    () => withLiveBests(savedBests ?? NO_BESTS, splits, isLoggedIn ? viewerUUID : undefined, todayStart, dailyHOC),
    [savedBests, splits, isLoggedIn, viewerUUID, todayStart, dailyHOC],
  )
  const groups = useMemo(() => groupByGet(splits, countsPerSplit, splitsPerGet), [splits, countsPerSplit, splitsPerGet])
  const finished = lastFinished(splits)
  const live = useLive(socket, threadUUID, finished?.validCountNumber ?? null, finished?.at ?? null, loadedPosts)
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(new Map())
  const isOpen = (key: string, byDefault: boolean) => opened.get(key) ?? byDefault
  const toggle = (key: string, byDefault: boolean) => setOpened(m => new Map(m).set(key, !isOpen(key, byDefault)))
  const [scrolled, setScrolled] = useState(false)
  const [view, setView] = useState<View>('runs')

  const uuids = useMemo(() => {
    const all = new Set<string>()
    for (const s of splits) for (const u of s.counters ?? []) all.add(u)
    for (const b of [bests.splitRecord, bests.getRecord, bests.hourRecord]) for (const u of b?.counters ?? []) all.add(u)
    for (const u of live?.who ?? []) all.add(u)
    return [...all].sort()
  }, [splits, bests, live?.who])
  const people = usePeople(uuids)

  const decimal = !validationType || isDecimalValidationType(validationType)
  const countWidth = useMemo(() => countWidthFor(splits.map(s => s.number), decimal), [splits, decimal])
  const ctx: Ctx = { bests, loading, surface, pin: scrolled ? surface : undefined, countWidth, decimal }
  const toRow = (r: Run, get: boolean): Row => ({ ...r, get, you: !!viewerUUID && r.counters.includes(viewerUUID), who: r.counters.map(people) })

  const [current, ...older] = groups
  const perGet = countsPerSplit * splitsPerGet
  const liveCounts = live && finished?.validCountNumber != null ? live.vcn - finished.validCountNumber : 0
  const liveMs = live && finished?.at != null ? Math.max(0, live.now - finished.at) : 0
  const splitProjected = liveCounts > 5 ? (liveMs / liveCounts) * countsPerSplit : null
  const doneMs = current.splits.reduce((a, s) => a + s.ms, 0)
  const getCounts = current.splits.length * countsPerSplit + liveCounts
  const getMs = doneMs + liveMs
  const getProjected = getCounts > countsPerSplit / 2 ? (getMs / getCounts) * perGet : null
  const currentNumber = nextGetNumber(groups, perGet)
  const currentOpen = isOpen(currentNumber, true)
  const viewerIn = !!viewerUUID && (live?.who.includes(viewerUUID) ?? false)

  const tabs = <WideTabs options={VIEWS} value={view} onChange={setView} />
  const records = (
    <>
      {view === 'records' && <div style={{ paddingTop: 10 }}><BestsBlock bests={bests} loading={loading} people={people} surface={surface} dayLabel={dayLabel} /></div>}
      <SpeedRecords active={view === 'records'} threadName={threadName} validationType={validationType} doubleThread={doubleThread} userRoles={userRoles} viewerUUID={isLoggedIn ? viewerUUID : undefined} />
    </>
  )

  if (!splits.length) {
    return (
      <div ref={ref} style={{ flex: 1, overflowY: 'auto', paddingBottom: 10 }}>
        {tabs}
        {view === 'runs' && <div style={{ padding: `12px ${PAD}px`, fontSize: 12, color: 'var(--thread-muted)' }}>No splits yet</div>}
        {records}
      </div>
    )
  }

  return (
    <div ref={ref} style={{ flex: 1, overflowY: 'auto', paddingBottom: 10 }}>
      {tabs}
      {view === 'runs' && (
        <div>
        <div style={{ overflowX: 'auto', background: surface }} onScroll={e => setScrolled(e.currentTarget.scrollLeft > 0)}>
          <div style={{ width: 'max-content', minWidth: '100%' }}>
            <div style={{ display: 'grid', gridTemplateColumns: template(shown, countWidth), alignItems: 'center', columnGap: GAP, padding: `8px ${PAD}px 4px 0`, fontSize: 11, color: 'var(--thread-muted)', borderBottom: '1px solid var(--thread-line)' }}>
              <span style={{ position: 'sticky', left: 0, zIndex: 1, background: ctx.pin, paddingLeft: PAD }}>Count</span>
              {withSpacer(shown, shown.map((k, i) => (
                <ColumnHeader
                  key={k}
                  label={HEAD[k]}
                  column={cols.all.find(c => c.key === k)!}
                  index={i}
                  count={shown.length}
                  align={k === 'who' ? 'left' : 'right'}
                  onShift={dir => cols.shift(k, dir)}
                  onHide={() => cols.setOn(k, false)}
                />
              )))}
              <ColumnsMenu columns={cols.all} onToggle={cols.setOn} />
            </div>
            {(live || current.splits.length > 0) && <Line
              r={{ ...toRow({ number: '—', ms: getMs, counts: getCounts, counters: [], prev: null }, true), live: !!live?.active, pending: !live?.active, projected: getProjected, you: viewerIn || current.splits.some(s => !!viewerUUID && s.counters.includes(viewerUUID)) }}
              shown={shown}
              ctx={ctx}
              open={currentOpen}
              onToggle={() => toggle(currentNumber, true)}
            />}
            {currentOpen && live && finished?.validCountNumber != null && (
              <>
                <Line
                  r={{ ...toRow({ number: live.text, ms: liveMs, counts: liveCounts, counters: live.who, prev: null }, false), live: true, projected: splitProjected, you: viewerIn }}
                  shown={shown}
                  ctx={ctx}
                />
                <Progress counts={liveCounts} of={countsPerSplit} ahead={aheadOf(splitProjected, viewerIn ? bests.splitPb : bests.splitRecord)} />
              </>
            )}
            {currentOpen && current.splits.map((s, i) => <Line key={`c${i}-${s.number}`} r={toRow(s, false)} shown={shown} ctx={ctx} />)}
            {older.map((g, i) => {
              const head = g.head!
              const open = isOpen(head.number, false)
              const whoAll = [...new Set(g.splits.flatMap(s => s.counters))]
              return (
                <Fragment key={`g${i}-${head.number}`}>
                  <Line r={{ ...toRow({ ...head, counters: open ? [] : head.counters.length ? head.counters : whoAll }, true), you: !!viewerUUID && (head.counters.includes(viewerUUID) || whoAll.includes(viewerUUID)) }} shown={shown} ctx={ctx} open={open} onToggle={() => toggle(head.number, false)} />
                  {open && g.splits.map((s, j) => <Line key={`g${i}s${j}-${s.number}`} r={toRow(s, false)} shown={shown} ctx={ctx} />)}
                </Fragment>
              )
            })}
          </div>
        </div>
        </div>
      )}
      {records}
    </div>
  )
}
