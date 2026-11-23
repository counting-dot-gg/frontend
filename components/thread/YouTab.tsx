'use client'

import { useEffect, useMemo, useState } from 'react'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import { fillOutline, textHalo, useThemeBackground } from '@/lib/readableColor'
import { Who } from '@/app/counter/[username]/Who'
import Pace from './Pace'

interface Neighbour { uuid: string; count: number }
interface Standing { rank: number; count: number; total: number; above: Neighbour | null; below: Neighbour | null }
interface Best { key: string; value: number }

interface Personal {
  standing: { all: Standing | null }
  bests: { day: Best | null; week: Best | null; month: Best | null }
  partners: Neighbour[]
  counters: CounterInfo[]
}

interface Activity {
  posts: number
  counts: number
  mistakes: number
  days: number
  first: string | null
  last: string | null
  hours: number[]
}

type Data = { personal: Personal; activity: Activity; bestRanks: Partial<Record<BestSpan, number>> }

const BEST_SPANS = ['day', 'week', 'month'] as const
type BestSpan = (typeof BEST_SPANS)[number]
interface BestBoard { rows: { rank: number; uuid: string }[] }

const fmt = (n: number) => n.toLocaleString()
const NUM: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' }
const HOUR_TICKS = [[0, '12a'], [6, '6a'], [12, '12p'], [18, '6p']] as const

function day(key: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) {
  return new Date(`${key.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, opts)
}

const cache = new Map<string, Data>()

async function post<T>(path: string, body: unknown, signal: AbortSignal): Promise<T> {
  const r = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', signal, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

function useYou(counter: string, thread: string): Data | null {
  const key = `${counter}|${thread}`
  const [state, setState] = useState<{ key: string; data: Data | null }>(() => ({ key, data: cache.get(key) ?? null }))
  useEffect(() => {
    const ctrl = new AbortController()
    const threads = [thread]
    Promise.all([
      post<Personal>('/api/stats/personal', { counter, threads }, ctrl.signal),
      post<Activity>('/api/stats/personal/detail', { counter, threads, kind: 'activity' }, ctrl.signal),
      Promise.all(BEST_SPANS.map(span => post<BestBoard>('/api/stats/personal/detail', { counter, threads, kind: 'bests', span }, ctrl.signal))),
    ])
      .then(([personal, activity, boards]) => {
        const bestRanks = Object.fromEntries(BEST_SPANS.map((span, i) => [span, boards[i].rows.find(r => r.uuid === counter)?.rank]))
        const d = { personal, activity, bestRanks }
        cache.set(key, d)
        setState({ key, data: d })
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [key, counter, thread])
  return state.key === key ? state.data : cache.get(key) ?? null
}

function Gap({ s, me, counters }: { s: Standing; me: string; counters: Map<string, CounterInfo> }) {
  const bg = useThemeBackground()
  const rows = [
    ...(s.above ? [{ ...s.above, mine: false }] : []),
    { uuid: me, count: s.count, mine: true },
    ...(s.below ? [{ ...s.below, mine: false }] : []),
  ]
  const top = rows[0].count
  const delta = (n: number) => `${n > s.count ? '+' : '−'}${fmt(Math.abs(n - s.count))}`
  const at = rows.findIndex(r => r.mine)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {rows.map((r, i) => {
        const c = counters.get(r.uuid)
        return (
          <div key={r.uuid} className="cgg-delta-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 7.5rem) minmax(0, 1fr) 5.4rem 4.6rem', alignItems: 'center', columnGap: 10, maskImage: r.mine ? undefined : i < at ? 'linear-gradient(to bottom, rgb(0 0 0 / 0.2), #000 90%)' : 'linear-gradient(to top, rgb(0 0 0 / 0.2), #000 90%)' }}>
            <span style={{ minWidth: 0, overflow: 'hidden', fontSize: 13 }}><Who c={c} uuid={r.uuid} /></span>
            <span style={{ height: r.mine ? 12 : 9, display: 'flex' }}>
              <span style={{ width: `${(r.count / top) * 100}%`, borderRadius: '0 3px 3px 0', background: c?.color || 'var(--thread-ink)', boxShadow: fillOutline(c?.color, bg) }} />
            </span>
            <span style={{ ...NUM, fontSize: 13, fontWeight: r.mine ? 900 : 700, textAlign: 'right', color: r.mine ? 'var(--thread-ink)' : 'var(--thread-muted)' }}>{fmt(r.count)}</span>
            <span className="cgg-delta" style={{ ...NUM, fontSize: 12, fontWeight: 800, textAlign: 'right', color: 'var(--thread-muted)' }}>{r.mine ? '' : delta(r.count)}</span>
          </div>
        )
      })}
    </div>
  )
}

interface LedgerRow { key: string; value: string; sub: string; rank?: number; bad?: boolean }

function weekRange(key: string) {
  const start = new Date(`${key.slice(0, 10)}T00:00:00`)
  const end = new Date(start.getTime() + 6 * 86_400_000)
  const md = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const tail = start.getMonth() === end.getMonth() ? String(end.getDate()) : md(end)
  return `${md(start)} – ${tail}, ${end.getFullYear()}`
}

function Ledger({ rows }: { rows: LedgerRow[] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--thread-line)' }}>
      {rows.map(r => (
        <div key={r.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'baseline', columnGap: 10, padding: '9px 0', borderBottom: '1px solid var(--thread-line)' }}>
          <span style={{ ...NUM, fontSize: 15, fontWeight: 900, minWidth: 0 }}><span style={{ color: r.bad ? 'var(--destructive)' : undefined }}>{r.value}</span> <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--thread-muted)' }}>{r.sub}</span></span>
          <span style={{ ...NUM, fontSize: 12, fontWeight: 800, color: 'var(--thread-muted)' }}>{r.rank ? `#${r.rank}` : ''}</span>
        </div>
      ))}
    </div>
  )
}

function Hours({ hours, color }: { hours: number[]; color: string }) {
  const bg = useThemeBackground()
  const top = Math.max(1, ...hours)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 72, borderBottom: '1px solid var(--thread-line)' }}>
        {hours.map((n, h) => (
          <div key={h} title={`${h}:00 · ${fmt(n)}`} style={{ flex: 1, height: `${(n / top) * 100}%`, minHeight: n ? 1 : 0, background: color, borderRadius: '2px 2px 0 0', boxShadow: fillOutline(color, bg) }} />
        ))}
      </div>
      <div style={{ position: 'relative', height: 12, fontSize: 10, fontWeight: 700, color: 'var(--thread-muted)' }}>
        {HOUR_TICKS.map(([h, label]) => <span key={h} style={{ position: 'absolute', left: `${(h / 24) * 100}%` }}>{label}</span>)}
      </div>
    </div>
  )
}

function Partners({ partners, counters }: { partners: Neighbour[]; counters: Map<string, CounterInfo> }) {
  const bg = useThemeBackground()
  const top = Math.max(...partners.map(p => p.count))
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, max-content) minmax(40px, 1fr) auto', columnGap: 12, rowGap: 8, alignItems: 'center' }}>
      {partners.map(p => {
        const c = counters.get(p.uuid)
        return [
          <span key={`${p.uuid}n`} style={{ minWidth: 0, overflow: 'hidden', fontSize: 13 }}><Who c={c} uuid={p.uuid} /></span>,
          <span key={`${p.uuid}b`} style={{ height: 9, display: 'flex' }}><span style={{ width: `${Math.max(2, (p.count / top) * 100)}%`, borderRadius: '0 3px 3px 0', background: c?.color || 'var(--thread-ink)', boxShadow: fillOutline(c?.color, bg) }} /></span>,
          <span key={`${p.uuid}c`} style={{ ...NUM, fontSize: 13, fontWeight: 900, textAlign: 'right' }}>{fmt(p.count)}</span>,
        ]
      })}
    </div>
  )
}

export default function YouTab({ counter, thread }: { counter: string; thread: string }) {
  const data = useYou(counter, thread)
  const bg = useThemeBackground()
  const counters = useMemo(() => new Map((data?.personal.counters ?? []).map(c => [c.uuid, c])), [data])
  if (!data) {
    return (
      <div className="cgg-skeleton" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {[60, 90, 180].map(h => <div key={h} style={{ height: h, borderRadius: 10, background: 'rgb(var(--ink-rgb) / 0.05)' }} />)}
      </div>
    )
  }
  const { personal: p, activity: a } = data
  const s = p.standing.all
  if (!s) return <div style={{ fontSize: 12, color: 'var(--thread-muted)' }}>No counts here yet</div>
  const me = counters.get(counter)
  const color = me?.color || 'var(--thread-accent)'
  const when: Record<BestSpan, (key: string) => string> = {
    day: key => day(key),
    week: weekRange,
    month: key => day(key, { month: 'short', year: 'numeric' }),
  }
  const ledger: LedgerRow[] = [
    ...BEST_SPANS.flatMap(span => {
      const b = p.bests[span]
      return b ? [{ key: span, value: fmt(b.value), sub: when[span](b.key), rank: data.bestRanks[span] }] : []
    }),
    ...(a.posts > 0 && a.mistakes > 0 ? [{ key: 'mistakes', value: fmt(a.mistakes), sub: `${((a.mistakes / a.posts) * 100).toFixed(1)}%`, bad: true }] : []),
    ...(a.first && a.last ? [{ key: 'days', value: fmt(a.days), sub: `${day(a.first)} – ${day(a.last)}` }] : []),
  ]
  return (
    <div className="cgg-fade" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ ...NUM, fontSize: 32, fontWeight: 900, letterSpacing: '-0.03em' }}>#{s.rank}</span>
        <span style={{ ...NUM, fontSize: 12, fontWeight: 700, color: 'var(--thread-muted)' }}>/{fmt(s.total)}</span>
        <span style={{ flexGrow: 1 }} />
        <span style={{ ...NUM, fontSize: 22, fontWeight: 900, color, textShadow: textHalo(me?.color, bg) }}>{fmt(s.count)}</span>
      </div>
      {(s.above || s.below) && <Gap s={s} me={counter} counters={counters} />}
      <Pace counter={counter} threads={[thread]} color={color} />
      <Ledger rows={ledger} />
      {a.hours.some(n => n > 0) && (
        <Hours hours={a.hours} color={color} />
      )}
      {p.partners.length > 0 && (
        <Partners partners={p.partners} counters={counters} />
      )}
    </div>
  )
}
