'use client'

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import Link from 'next/link'
import type { Socket } from 'socket.io-client'
import { API } from '@/lib/apiBase'
import { ensureCounters, lookupCounter } from '@/lib/counterDirectory'
import { useColumns, type ColumnDef } from '@/lib/useColumns'
import { ColumnHeader, ColumnsMenu } from '@/components/ui/ColumnHeaders'
import { getReplayHref, type SpeedRecord } from '@/components/stats/SpeedTable'
import { Bar, SkeletonStyles } from '@/components/Skeleton'
import { groupByGet, isGet, lastFinished, type GetGroup, type Run, type SplitEntry } from './speedFeed'

interface Props {
  splits: SplitEntry[]
  threadName: string
  isLoggedIn?: boolean
  viewerUUID?: string
  socket?: Socket | null
  countsPerSplit?: number
  splitsPerGet?: number
}

interface Person { uuid: string; name: string; avatar?: string }

interface Best { ms: number; href: string; counters: string[] }

interface Bests { splitRecord: Best | null; getRecord: Best | null; splitPb: Best | null; getPb: Best | null }

interface LivePost { vcn: number; at: number; author: string }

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
const WIDTH: Record<string, string> = { who: '76px', cps: '44px', pb: '48px', record: '52px', prev: '50px', mspc: '44px', clock: '64px', time: '68px' }
const COUNT_WIDTH = 92
const GAP = 8
const PAD = 12
const IDLE_MS = 60_000
const TICK_MS = 100
const DEFAULT_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png'

const mono: CSSProperties = { fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }
const LINK: CSSProperties = { textDecoration: 'underline', textDecorationStyle: 'dotted', textDecorationColor: 'var(--thread-line)', textUnderlineOffset: 3 }

function secs(ms: number) {
  const s = ms / 1000
  if (s < 60) return s.toFixed(2)
  if (s < 3600) {
    const m = Math.floor(s / 60)
    return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`
  }
  const h = Math.floor(s / 3600)
  const m = Math.floor((s - h * 3600) / 60)
  return `${h}:${String(m).padStart(2, '0')}:${(s - h * 3600 - m * 60).toFixed(0).padStart(2, '0')}`
}

function rate(cps: number) {
  return cps < 0.01 ? '—' : cps.toFixed(2)
}

function signed(diff: number) {
  return `${diff < 0 ? '−' : '+'}${(Math.abs(diff) / 1000).toFixed(1)}`
}

function shownNumber(raw: string) {
  return /^\d+$/.test(raw) ? Number(raw).toLocaleString() : raw
}

function template(shown: string[]) {
  const cols = shown.map(k => WIDTH[k])
  cols.splice(shown[0] === 'who' ? 1 : 0, 0, 'minmax(0, 1fr)')
  return [`${COUNT_WIDTH + PAD}px`, ...cols, '14px'].join(' ')
}

function withSpacer(shown: string[], cells: ReactNode[]) {
  const out = [...cells]
  out.splice(shown[0] === 'who' ? 1 : 0, 0, <span key="spacer" />)
  return out
}

type Rgba = [number, number, number, number]

function parseColor(c: string): Rgba | null {
  const m = c.match(/rgba?\(([^)]+)\)/)
  if (!m) return null
  const [r, g, b, a = '1'] = m[1].split(/[\s,/]+/).filter(Boolean)
  return [Number(r), Number(g), Number(b), Number(a)]
}

function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3]
  return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1]
}

function surfaceOf(el: HTMLElement | null): string {
  const layers: Rgba[] = []
  for (let node = el; node; node = node.parentElement) {
    const c = parseColor(getComputedStyle(node).backgroundColor)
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
    return () => watch.disconnect()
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

async function best(threadName: string, type: 'speed' | 'splitSpeed', viewer?: string): Promise<Best | null> {
  const body: Record<string, unknown> = { thread: threadName, type, limit: 1, realOnly: true }
  if (viewer) body.selectedUserUUIDs = [viewer]
  const res = await fetch(`${API}/api/stats/speed`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) return null
  const d = await res.json()
  const r: SpeedRecord | undefined = d.records?.[0]
  return r ? { ms: r.time, href: getReplayHref(threadName, r), counters: r.qualifiedCounters ?? [] } : null
}

const BESTS_REFRESH_MS = 5 * 60_000

const NO_BESTS: Bests = { splitRecord: null, getRecord: null, splitPb: null, getPb: null }

function useBests(threadName: string, viewer?: string) {
  const [bests, setBests] = useState<Bests | null>(null)
  useEffect(() => {
    let live = true
    const load = () => Promise.all([
      best(threadName, 'splitSpeed'),
      best(threadName, 'speed'),
      viewer ? best(threadName, 'splitSpeed', viewer) : null,
      viewer ? best(threadName, 'speed', viewer) : null,
    ])
      .then(([splitRecord, getRecord, splitPb, getPb]) => { if (live) setBests({ splitRecord, getRecord, splitPb, getPb }) })
      .catch(() => { if (live) setBests(b => b ?? NO_BESTS) })
    load()
    const id = setInterval(load, BESTS_REFRESH_MS)
    return () => { live = false; clearInterval(id) }
  }, [threadName, viewer])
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

function withLiveBests(saved: Bests, splits: SplitEntry[], viewer?: string): Bests {
  return {
    splitRecord: quicker(saved.splitRecord, fastest(splits, false)),
    getRecord: quicker(saved.getRecord, fastest(splits, true)),
    splitPb: viewer ? quicker(saved.splitPb, fastest(splits, false, viewer)) : saved.splitPb,
    getPb: viewer ? quicker(saved.getPb, fastest(splits, true, viewer)) : saved.getPb,
  }
}

function useLive(socket: Socket | null | undefined, since: number | null) {
  const [posts, setPosts] = useState<LivePost[]>([])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!socket) return
    const onPost = (data: { post?: { isValidCount?: boolean; validCountNumber?: number; timestamp?: string; authorUUID?: string } }) => {
      const p = data?.post
      if (!p?.isValidCount || p.validCountNumber == null || !p.authorUUID) return
      const at = Number(p.timestamp)
      if (!Number.isFinite(at)) return
      setPosts(prev => [...prev.slice(-400), { vcn: p.validCountNumber!, at, author: p.authorUUID! }])
    }
    socket.on('post', onPost)
    return () => { socket.off('post', onPost) }
  }, [socket])
  const recent = since == null ? [] : posts.filter(p => p.vcn > since)
  const latest = recent[recent.length - 1]
  const active = !!latest && now - latest.at < IDLE_MS
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(id)
  }, [active])
  if (!active || !latest) return null
  const counts = new Map<string, number>()
  for (const p of recent) counts.set(p.author, (counts.get(p.author) ?? 0) + 1)
  const top = Math.max(0, ...counts.values())
  const who = [...counts.entries()].filter(([, c]) => c * 4 >= top).sort((a, b) => b[1] - a[1]).map(([u]) => u)
  return { vcn: latest.vcn, now, who }
}

function Faces({ who, surface }: { who: Person[]; surface: string }) {
  const shown = who.slice(0, 4)
  const more = who.length - shown.length
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center' }}>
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

function TimeLink({ ms, href, color, size }: { ms: number; href?: string; color: string; size: number }) {
  const style: CSSProperties = { ...mono, fontSize: size, fontWeight: 800, color, textAlign: 'right' }
  return href ? <Link href={href} style={{ ...style, ...LINK }}>{secs(ms)}</Link> : <span style={style}>{secs(ms)}</span>
}

interface Row extends Run {
  get: boolean
  live?: boolean
  projected?: number | null
  you: boolean
  who: Person[]
}

interface Ctx { bests: Bests; loading: boolean; surface: string; pin?: string }

function cell(key: string, r: Row, { bests, loading, surface }: Ctx) {
  const pb = (r.get ? bests.getPb : bests.splitPb)?.ms ?? null
  const record = (r.get ? bests.getRecord : bests.splitRecord)?.ms ?? null
  const ms = r.live ? r.projected ?? null : r.ms
  const small = r.get ? 12 : 11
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
      return <TimeLink key={key} ms={r.ms} href={r.live ? undefined : r.replay} color={color} size={r.get ? 15 : 13} />
    }
  }
}

function Line({ r, shown, ctx, open, onToggle }: { r: Row; shown: string[]; ctx: Ctx; open?: boolean; onToggle?: () => void }) {
  const tint = r.get && open ? 'var(--thread-accent-soft)' : undefined
  const number = (
    <span style={{ ...mono, fontSize: r.get ? 13 : 12, fontWeight: r.get ? 800 : 400, color: r.get || r.live ? 'var(--thread-ink)' : 'var(--thread-muted)', paddingLeft: r.get ? 0 : 12, whiteSpace: 'nowrap' }}>
      {r.number ? shownNumber(r.number) : ''}
    </span>
  )
  return (
    <div
      style={{
        display: 'grid', gridTemplateColumns: template(shown), alignItems: 'center', columnGap: GAP,
        padding: `${r.get ? 8 : 5}px ${PAD}px ${r.get ? 8 : 5}px 0`, background: tint,
        borderBottom: r.live && !r.get ? 'none' : '1px solid var(--thread-line)',
      }}
    >
      <span style={{ position: 'sticky', left: 0, zIndex: 1, alignSelf: 'stretch', display: 'flex', alignItems: 'center', paddingLeft: PAD, background: ctx.pin ? (tint ? `linear-gradient(${tint}, ${tint}), ${ctx.pin}` : ctx.pin) : undefined }}>
        {r.get && onToggle
          ? <button type="button" onClick={onToggle} aria-expanded={open} style={{ padding: 0, background: 'none', border: 'none', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}>{number}</button>
          : number}
      </span>
      {withSpacer(shown, shown.map(k => cell(k, r, ctx)))}
      <span />
    </div>
  )
}

function Progress({ counts, of, ahead }: { counts: number; of: number; ahead: boolean | null }) {
  const color = ahead == null ? 'var(--thread-muted)' : ahead ? 'var(--success)' : 'var(--danger)'
  return (
    <div style={{ padding: `0 ${PAD}px 6px ${PAD + 12}px`, borderBottom: '1px solid var(--thread-line)' }}>
      <div style={{ position: 'relative', height: 3, background: 'var(--thread-line)', borderRadius: 2 }}>
        <div style={{ position: 'absolute', inset: 0, width: `${Math.min(100, (counts / of) * 100)}%`, background: color, borderRadius: 2 }} />
      </div>
    </div>
  )
}

function BestCell({ b, people, surface }: { b: Best | null; people?: (u: string) => Person; surface: string }) {
  if (!b) return <span style={{ ...mono, fontSize: 13, color: 'var(--thread-muted)' }}>—</span>
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      <Link href={b.href} style={{ ...mono, fontSize: 13, fontWeight: 800, color: 'var(--thread-ink)', ...LINK }}>{secs(b.ms)}</Link>
      {people && <Faces who={b.counters.map(people)} surface={surface} />}
    </span>
  )
}

function BestSlot({ b, loading, people, surface }: { b: Best | null; loading: boolean; people?: (u: string) => Person; surface: string }) {
  return loading ? <Bar w={56} h={14} /> : <BestCell b={b} people={people} surface={surface} />
}

function BestsBlock({ bests, loading, people, surface }: { bests: Bests; loading: boolean; people: (u: string) => Person; surface: string }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '56px 1fr 1fr', alignItems: 'center', gap: '4px 8px', padding: `0 ${PAD}px 8px`, borderBottom: '1px solid var(--thread-line)' }}>
      <span />
      <span style={{ fontSize: 11, color: 'var(--thread-muted)' }}>Split</span>
      <span style={{ fontSize: 11, color: 'var(--thread-muted)' }}>Get</span>
      {loading && <SkeletonStyles />}
      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--thread-ink)' }}>PB</span>
      <BestSlot b={bests.splitPb} loading={loading} surface={surface} />
      <BestSlot b={bests.getPb} loading={loading} surface={surface} />
      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)' }}>WR</span>
      <BestSlot b={bests.splitRecord} loading={loading} people={people} surface={surface} />
      <BestSlot b={bests.getRecord} loading={loading} people={people} surface={surface} />
    </div>
  )
}

function nextGetNumber(groups: GetGroup[], perGet: number) {
  const [last, before] = [groups[1]?.head?.number, groups[2]?.head?.number]
  if (!last || !/^\d+$/.test(last)) return ''
  const step = before && /^\d+$/.test(before) ? Number(last) - Number(before) : perGet
  return String(Number(last) + (step > 0 ? step : perGet))
}

export default function SplitsTab({ splits, threadName, isLoggedIn = false, viewerUUID, socket, countsPerSplit = 100, splitsPerGet = 10 }: Props) {
  const { ref, color: surface } = useSurface()
  const cols = useColumns('speed-live', COLUMNS, isLoggedIn)
  const shown = cols.shown
  const savedBests = useBests(threadName, isLoggedIn ? viewerUUID : undefined)
  const loading = savedBests == null
  const bests = useMemo(() => withLiveBests(savedBests ?? NO_BESTS, splits, isLoggedIn ? viewerUUID : undefined), [savedBests, splits, isLoggedIn, viewerUUID])
  const groups = useMemo(() => groupByGet(splits, countsPerSplit, splitsPerGet), [splits, countsPerSplit, splitsPerGet])
  const finished = lastFinished(splits)
  const live = useLive(socket, finished?.validCountNumber ?? null)
  const [opened, setOpened] = useState<number | null>(null)
  const [scrolled, setScrolled] = useState(false)

  const uuids = useMemo(() => {
    const all = new Set<string>()
    for (const s of splits) for (const u of s.counters ?? []) all.add(u)
    for (const b of [bests.splitRecord, bests.getRecord]) for (const u of b?.counters ?? []) all.add(u)
    for (const u of live?.who ?? []) all.add(u)
    return [...all].sort()
  }, [splits, bests, live?.who])
  const people = usePeople(uuids)

  const ctx: Ctx = { bests, loading, surface, pin: scrolled ? surface : undefined }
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
  const viewerIn = !!viewerUUID && (live?.who.includes(viewerUUID) ?? false)

  if (!splits.length) {
    return (
      <div ref={ref} style={{ flex: 1, overflowY: 'auto', padding: '10px 0' }}>
        <BestsBlock bests={bests} loading={loading} people={people} surface={surface} />
        <div style={{ padding: `12px ${PAD}px`, fontSize: 12, color: 'var(--thread-muted)' }}>No splits yet</div>
      </div>
    )
  }

  return (
    <div ref={ref} style={{ flex: 1, overflowY: 'auto', padding: '10px 0' }}>
      <BestsBlock bests={bests} loading={loading} people={people} surface={surface} />
      <div style={{ overflowX: 'auto' }} onScroll={e => setScrolled(e.currentTarget.scrollLeft > 0)}>
        <div style={{ width: 'max-content', minWidth: '100%' }}>
          <div style={{ display: 'grid', gridTemplateColumns: template(shown), alignItems: 'center', columnGap: GAP, padding: `8px ${PAD}px 4px 0`, fontSize: 11, color: 'var(--thread-muted)', borderBottom: '1px solid var(--thread-line)' }}>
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
            r={{ ...toRow({ number: nextGetNumber(groups, perGet), ms: getMs, counts: getCounts, counters: [], prev: null }, true), live: !!live, projected: getProjected, you: viewerIn || current.splits.some(s => !!viewerUUID && s.counters.includes(viewerUUID)) }}
            shown={shown}
            ctx={ctx}
            open
          />}
          {live && finished?.validCountNumber != null && (
            <>
              <Line
                r={{ ...toRow({ number: String(live.vcn), ms: liveMs, counts: liveCounts, counters: live.who, prev: null }, false), live: true, projected: splitProjected, you: viewerIn }}
                shown={shown}
                ctx={ctx}
              />
              <Progress counts={liveCounts} of={countsPerSplit} ahead={splitProjected == null || bests.splitPb == null ? null : splitProjected < bests.splitPb.ms} />
            </>
          )}
          {current.splits.map((s, i) => <Line key={`c${i}-${s.number}`} r={toRow(s, false)} shown={shown} ctx={ctx} />)}
          {older.map((g, i) => {
            const open = opened === i
            const head = g.head!
            const whoAll = [...new Set(g.splits.flatMap(s => s.counters))]
            return (
              <Fragment key={`g${i}-${head.number}`}>
                <Line r={{ ...toRow({ ...head, counters: open ? [] : head.counters.length ? head.counters : whoAll }, true), you: !!viewerUUID && (head.counters.includes(viewerUUID) || whoAll.includes(viewerUUID)) }} shown={shown} ctx={ctx} open={open} onToggle={() => setOpened(open ? null : i)} />
                {open && g.splits.map((s, j) => <Line key={`g${i}s${j}-${s.number}`} r={toRow(s, false)} shown={shown} ctx={ctx} />)}
              </Fragment>
            )
          })}
        </div>
      </div>
    </div>
  )
}

