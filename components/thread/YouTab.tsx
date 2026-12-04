'use client'

import { useEffect, useMemo, useState } from 'react'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import { fillOutline, useThemeBackground } from '@/lib/readableColor'
import Pace from './Pace'
import { useThreadStats } from '@/lib/threadStatsStore'
import { useEasternDay } from '@/lib/easternDay'
import { Calendar, Improvements, Milestones, type DayRow, type MonthRow, type PbRow } from './YouHistory'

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

interface History { days: DayRow[]; milestones: { months: MonthRow[]; ranks: number[]; today: number[] }; splitPbs: PbRow[]; getPbs: PbRow[] }

type Data = { personal: Personal; activity: Activity; history: History; bestRanks: Partial<Record<BestSpan, number>> }

const BEST_SPANS = ['day', 'week', 'month'] as const
type BestSpan = (typeof BEST_SPANS)[number]
interface BestBoard { rows: { rank: number; uuid: string }[] }

const fmt = (n: number) => n.toLocaleString()
const NUM: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' }
const LABEL: React.CSSProperties = { fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--thread-muted)' }

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h3 style={{ ...LABEL, margin: 0 }}>{title}</h3>
      {children}
    </section>
  )
}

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
      post<History>('/api/stats/personal/detail', { counter, threads, kind: 'history' }, ctrl.signal),
    ])
      .then(([personal, activity, boards, history]) => {
        const bestRanks = Object.fromEntries(BEST_SPANS.map((span, i) => [span, boards[i].rows.find(r => r.uuid === counter)?.rank]))
        const d = { personal, activity, history, bestRanks }
        cache.set(key, d)
        setState({ key, data: d })
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [key, counter, thread])
  return state.key === key ? state.data : cache.get(key) ?? null
}

const MILESTONE_KEYS = ['gets', 'assists', 'palindromes', 'repdigits'] as const

interface LedgerRow { key: string; label: string; value: string; sub: string; rank?: number | null; bad?: boolean; good?: boolean }

function weekRange(key: string) {
  const start = new Date(`${key.slice(0, 10)}T00:00:00`)
  const end = new Date(start.getTime() + 6 * 86_400_000)
  const md = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const tail = start.getMonth() === end.getMonth() ? String(end.getDate()) : md(end)
  return `${md(start)} – ${tail}, ${end.getFullYear()}`
}

function Ledger({ rows }: { rows: LedgerRow[] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'baseline', columnGap: 12 }}>
      <span style={{ ...LABEL, gridColumn: '1 / 3', paddingBottom: 6, borderBottom: '1px solid var(--thread-line)' }}>Records</span>
      <span style={{ ...LABEL, textAlign: 'right', paddingBottom: 6, borderBottom: '1px solid var(--thread-line)' }}>Rank</span>
      {rows.map(r => (
        <div key={r.key} style={{ display: 'contents' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--thread-muted)', padding: '4px 0', borderBottom: '1px solid var(--thread-line)', whiteSpace: 'nowrap' }}>{r.label}</span>
          <span style={{ ...NUM, padding: '4px 0', borderBottom: '1px solid var(--thread-line)', fontSize: 13, fontWeight: 900, minWidth: 0 }}><span style={{ color: r.bad ? 'var(--destructive)' : r.good ? 'var(--success)' : undefined }}>{r.value}</span> <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--thread-muted)' }}>{r.sub}</span></span>
          <span style={{ ...NUM, padding: '4px 0', borderBottom: '1px solid var(--thread-line)', textAlign: 'right', fontSize: 12, fontWeight: 800, color: 'var(--thread-muted)' }}>{r.rank ? `#${r.rank}` : r.rank === null ? '—' : ''}</span>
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
          <div key={h} title={`${h}:00
${fmt(n)}`} style={{ flex: 1, height: `${(n / top) * 100}%`, minHeight: n ? 1 : 0, background: color, borderRadius: '2px 2px 0 0', boxShadow: fillOutline(color, bg) }} />
        ))}
      </div>
      <div style={{ position: 'relative', height: 12, fontSize: 10, fontWeight: 700, color: 'var(--thread-muted)' }}>
        {HOUR_TICKS.map(([h, label]) => <span key={h} style={{ position: 'absolute', left: `${(h / 24) * 100}%` }}>{label}</span>)}
      </div>
    </div>
  )
}

export default function YouTab({ counter, thread }: { counter: string; thread: string }) {
  const data = useYou(counter, thread)
  const { dailyHOC } = useThreadStats()
  const mine = dailyHOC.find(e => e.counter?.uuid === counter)
  const counters = useMemo(() => new Map((data?.personal.counters ?? []).map(c => [c.uuid, c])), [data])
  const today = useEasternDay()
  if (!data) {
    return (
      <div className="cgg-skeleton" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {[60, 90, 180].map(h => <div key={h} style={{ height: h, borderRadius: 10, background: 'rgb(var(--ink-rgb) / 0.05)' }} />)}
      </div>
    )
  }
  const { personal: p, activity: a, history: h } = data
  const s = p.standing.all
  if (!s) return <div style={{ fontSize: 12, color: 'var(--thread-muted)' }}>No counts here yet</div>
  const me = counters.get(counter)
  const color = me?.color || 'var(--thread-accent)'
  const boardLive = dailyHOC.length > 0
  const fetchedToday = h.days.find(d => d[0] === today)
  const todayCounts = boardLive ? mine?.counts ?? 0 : fetchedToday?.[1] ?? 0
  const todayMistakes = boardLive ? mine?.mistakes ?? 0 : fetchedToday?.[2] ?? 0
  const before = h.days.filter(d => d[0] < today)
  const todayRank = boardLive && todayCounts > 0 ? 1 + dailyHOC.filter(e => e.counts > todayCounts).length : null
  const allTime = before.reduce((n, d) => n + d[1], 0) + todayCounts
  const mistakes = before.reduce((n, d) => n + d[2], 0) + todayMistakes
  const daysCounted = before.filter(d => d[1] > 0).length + (todayCounts > 0 ? 1 : 0)
  const dayCounts = new Map(before.map(d => [d[0], d[1]] as [string, number]))
  dayCounts.set(today, todayCounts)
  const bestDay = p.bests.day
  const beaten = !!bestDay && bestDay.key.slice(0, 10) !== today && todayCounts > bestDay.value
  const bestLabel: Record<BestSpan, string> = { day: 'Best day', week: 'Best week', month: 'Best month' }
  const when: Record<BestSpan, (key: string) => string> = {
    day: key => day(key),
    week: weekRange,
    month: key => day(key, { month: 'short', year: 'numeric' }),
  }
  const toBeat = bestDay && !beaten && todayCounts > 0 && bestDay.key.slice(0, 10) !== today ? bestDay.value - todayCounts + 1 : 0
  const ledger: LedgerRow[] = [
    { key: 'today', label: 'Today', value: fmt(todayCounts), sub: toBeat > 0 ? `${fmt(toBeat)} to beat` : '', good: beaten, rank: todayRank },
    { key: 'all', label: 'All time', value: fmt(allTime), sub: '', rank: s.rank },
    ...BEST_SPANS.flatMap((span): LedgerRow[] => {
      const b = p.bests[span]
      if (span === 'day' && beaten) return [{ key: span, label: bestLabel[span], value: fmt(todayCounts), sub: 'Today', good: true }]
      return b ? [{ key: span, label: bestLabel[span], value: fmt(b.value), sub: when[span](b.key), rank: data.bestRanks[span] }] : []
    }),
    ...(mistakes > 0 ? [{ key: 'mistakes', label: 'Mistakes', value: fmt(mistakes), sub: `${((mistakes / (mistakes + allTime)) * 100).toFixed(1)}%`, bad: true }] : []),
    ...(a.first && a.last ? [{ key: 'days', label: 'Days counted', value: fmt(daysCounted), sub: `${day(a.first)} – ${day(todayCounts > 0 ? today : a.last)}` }] : []),
  ]
  const liveMilestones = MILESTONE_KEYS.map((k, i) => (boardLive ? (mine?.[k] ?? 0) - (h.milestones.today[i] ?? 0) : 0))
  return (
    <div className="cgg-fade" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <Ledger rows={ledger} />
      <Pace counter={counter} threads={[thread]} color={color} heading={<span style={LABEL}>Today</span>} />
      <Section title="Activity"><Calendar days={dayCounts} today={today} color={color} /></Section>
      <Section title="Milestones"><Milestones months={h.milestones.months} ranks={h.milestones.ranks} live={liveMilestones} today={today} color={color} /></Section>
      <Section title="Personal bests"><Improvements splitPbs={h.splitPbs} getPbs={h.getPbs} days={[...dayCounts.entries()].sort((x, y) => x[0].localeCompare(y[0]))} color={color} /></Section>
      {a.hours.some(n => n > 0) && (
        <Section title="By hour"><Hours hours={a.hours} color={color} /></Section>
      )}
    </div>
  )
}
