'use client'

import { useEffect, useMemo, useState } from 'react'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import { lineCasing, useThemeBackground } from '@/lib/readableColor'
import { Who } from '@/app/counter/[username]/Who'

type Run = [number, number]

interface Placed { rank: number; uuid: string; time: number }
interface Pair { uuid: string; runs: number; best: number; median: number }

interface MySpeedData {
  solo: boolean
  total: number
  quantiles: { min: number; q1: number; median: number; q3: number } | null
  runs: Run[]
  board: Placed[]
  partners: Pair[]
  counters: CounterInfo[]
}

const WEEK_MS = 7 * 24 * 3600 * 1000
const GAP_MONTHS = 2
const RECENT = 20

const NUM: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' }

export function clock(ms: number): string {
  const s = ms / 1000
  if (s < 60) return s.toFixed(2)
  const m = Math.floor(s / 60)
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`
}

function median(sorted: number[]): number {
  return sorted[sorted.length >> 1]
}

const cache = new Map<string, MySpeedData>()

function useMySpeed(thread: string, counter: string, type: 'speed' | 'splitSpeed', solo: boolean) {
  const key = `${thread}|${counter}|${type}|${solo}`
  const [state, setState] = useState<{ key: string; data: MySpeedData | null }>(() => ({ key, data: cache.get(key) ?? null }))
  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/personal/speed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: JSON.stringify({ thread, counter, type, solo }),
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: MySpeedData) => { cache.set(key, d); setState({ key, data: d }) })
      .catch(() => {})
    return () => ctrl.abort()
  }, [key, thread, counter, type, solo])
  return state.key === key ? state.data : cache.get(key) ?? null
}

function scale(q: MySpeedData['quantiles'], times: number[]) {
  const lo = Math.min(...times)
  const cap = q ? q.q3 + (q.q3 - q.q1) * 2 : Math.max(...times)
  const hi = Math.max(lo * 1.05, Math.min(Math.max(...times), cap))
  return { lo: lo * 0.97, hi }
}

type Month = { at: number; best: number; median: number }

function monthIndex(at: number): number {
  const d = new Date(at)
  return d.getFullYear() * 12 + d.getMonth()
}

function months(runs: Run[]): Month[][] {
  const by = new Map<number, number[]>()
  for (const [at, t] of runs) {
    const m = monthIndex(at)
    const list = by.get(m)
    if (list) list.push(t)
    else by.set(m, [t])
  }
  const sorted = [...by.entries()].sort((a, b) => a[0] - b[0])
  const out: Month[][] = []
  let prev = -Infinity
  for (const [m, times] of sorted) {
    times.sort((a, b) => a - b)
    const point = { at: new Date(Math.floor(m / 12), m % 12, 15).getTime(), best: times[0], median: median(times) }
    if (m - prev > GAP_MONTHS || out.length === 0) out.push([point])
    else out[out.length - 1].push(point)
    prev = m
  }
  return out
}

function History({ runs, q, color }: { runs: Run[]; q: MySpeedData['quantiles']; color: string }) {
  const bg = useThemeBackground()
  const W = 440, H = 170, PAD = 34
  const segments = useMemo(() => months(runs), [runs])
  const { lo, hi } = scale(q, segments.flat().flatMap(w => [w.best, w.median]))
  const t0 = runs[0][0], t1 = Math.max(runs[runs.length - 1][0], t0 + WEEK_MS)
  const x = (at: number) => PAD + ((at - t0) / (t1 - t0)) * (W - PAD - 4)
  const y = (t: number) => 6 + ((Math.min(t, hi) - lo) / (hi - lo)) * (H - 12)
  const medianLine = (seg: Month[]) => {
    const pts = seg.length === 1 ? [{ ...seg[0], at: seg[0].at - 2 * WEEK_MS }, { ...seg[0], at: seg[0].at + 2 * WEEK_MS }] : seg
    return pts.map(p => `${x(p.at).toFixed(1)},${y(p.median).toFixed(1)}`).join(' ')
  }
  const steps: string[] = []
  let best = Infinity
  for (const [at, t] of runs) {
    if (t < best) {
      if (steps.length) steps.push(`${x(at).toFixed(1)},${y(best).toFixed(1)}`)
      best = t
      steps.push(`${x(at).toFixed(1)},${y(best).toFixed(1)}`)
    }
  }
  steps.push(`${(W - 4).toFixed(1)},${y(best).toFixed(1)}`)
  const casing = lineCasing(color, bg)
  const ticks = [lo + (hi - lo) * 0.15, lo + (hi - lo) * 0.85]
  const years: { at: number; label: string }[] = []
  for (let yr = new Date(t0).getFullYear() + 1; yr <= new Date(t1).getFullYear(); yr++) years.push({ at: new Date(yr, 0, 1).getTime(), label: String(yr) })
  return (
    <svg viewBox={`0 0 ${W} ${H + 16}`} width="100%" role="img" aria-label="Monthly median and personal best steps" style={{ display: 'block', overflow: 'visible' }}>
      {ticks.map(t => (
        <g key={t}>
          <line x1={PAD} x2={W} y1={y(t)} y2={y(t)} stroke="rgb(var(--ink-rgb) / 0.08)" />
          <text x={0} y={y(t) + 3} fill="var(--thread-muted)" fontSize={10} fontWeight={700}>{clock(t)}</text>
        </g>
      ))}
      {segments.map((seg, i) => <polyline key={i} points={medianLine(seg)} fill="none" stroke="rgb(var(--ink-rgb) / 0.4)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />)}
      {casing && <polyline points={steps.join(' ')} fill="none" stroke={casing} strokeWidth={4} strokeLinejoin="round" />}
      <polyline points={steps.join(' ')} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
      {years.map(yr => <text key={yr.label} x={x(yr.at)} y={H + 14} fill="var(--thread-muted)" fontSize={10} fontWeight={700} textAnchor="middle">{yr.label}</text>)}
    </svg>
  )
}

function Recent({ runs, q, color }: { runs: Run[]; q: NonNullable<MySpeedData['quantiles']>; color: string }) {
  const W = 440, H = 150
  const times = runs.map(r => r[1])
  const lo = Math.min(q.min, ...times) * 0.98
  const hi = Math.max(...times, lo * 1.05) * 1.04
  const y = (t: number) => 6 + ((Math.min(t, hi) - lo) / (hi - lo)) * (H - 12)
  const inside = (t: number) => t >= lo && t <= hi
  const x = (i: number) => 8 + (i / Math.max(1, runs.length - 1)) * (W - 64)
  const line = times.map((t, i) => `${x(i).toFixed(1)},${y(t).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Recent runs on your usual range" style={{ display: 'block' }}>
      {q.q1 < hi && <rect x={0} y={y(Math.max(q.q1, lo))} width={W - 48} height={Math.max(1, y(q.q3) - y(Math.max(q.q1, lo)))} fill="rgb(var(--ink-rgb) / 0.06)" />}
      {inside(q.median) && <line x1={0} x2={W - 48} y1={y(q.median)} y2={y(q.median)} stroke="rgb(var(--ink-rgb) / 0.4)" strokeDasharray="3 3" />}
      <line x1={0} x2={W - 48} y1={y(q.min)} y2={y(q.min)} stroke={color} />
      <text x={W - 42} y={y(q.min) + 4} fill="var(--thread-ink)" fontSize={11} fontWeight={800}>{clock(q.min)}</text>
      {inside(q.median) && <text x={W - 42} y={y(q.median) + 4} fill="var(--thread-muted)" fontSize={11} fontWeight={800}>{clock(q.median)}</text>}
      <polyline points={line} fill="none" stroke={color} strokeOpacity={0.45} strokeWidth={1.5} strokeLinejoin="round" />
      {times.map((t, i) => (
        <circle key={i} cx={x(i)} cy={y(t)} r={4} fill={t <= q.q1 ? color : 'rgb(var(--ink-rgb) / 0.45)'} stroke="var(--thread-bg, var(--card))" strokeWidth={2} />
      ))}
    </svg>
  )
}

function Board({ rows, me, counters }: { rows: Placed[]; me: string; counters: Map<string, CounterInfo> }) {
  const i = rows.findIndex(r => r.uuid === me)
  if (i < 0) return null
  const best = rows[0].time
  const bg = 'rgb(var(--ink-rgb) / 0.05)'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      {rows.map((r, j) => {
        const c = counters.get(r.uuid)
        const mine = j === i
        return (
          <div key={r.uuid} className="cgg-delta-row" style={{ display: 'grid', gridTemplateColumns: '22px minmax(0, 7.5rem) minmax(0, 1fr) auto 3.6rem', alignItems: 'center', columnGap: 10, maskImage: mine ? undefined : j < i ? 'linear-gradient(to bottom, rgb(0 0 0 / 0.25), #000 90%)' : 'linear-gradient(to top, rgb(0 0 0 / 0.25), #000 90%)' }}>
            <span style={{ ...NUM, fontSize: 12, fontWeight: 800, color: 'var(--thread-muted)', textAlign: 'right' }}>{r.rank}</span>
            <span style={{ minWidth: 0, overflow: 'hidden', fontSize: 13 }}><Who c={c} uuid={r.uuid} /></span>
            <span style={{ height: mine ? 10 : 7, background: bg, borderRadius: '0 3px 3px 0', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${(best / r.time) * 100}%`, background: c?.color || 'var(--thread-ink)' }} />
            </span>
            <span style={{ ...NUM, fontSize: 13, fontWeight: mine ? 900 : 700, textAlign: 'right' }}>{clock(r.time)}</span>
            <span className="cgg-delta" style={{ ...NUM, fontSize: 12, fontWeight: 800, textAlign: 'right', color: 'var(--thread-muted)' }}>{mine ? '' : `${r.time < rows[i].time ? '−' : '+'}${clock(Math.abs(r.time - rows[i].time))}`}</span>
          </div>
        )
      })}
    </div>
  )
}

const TH: React.CSSProperties = { padding: '0 0 6px', fontSize: 11, fontWeight: 700, color: 'var(--thread-muted)', textAlign: 'right', borderBottom: '1px solid var(--thread-line)' }
const TD: React.CSSProperties = { ...NUM, padding: '7px 0 7px 12px', fontSize: 13, fontWeight: 700, textAlign: 'right', borderBottom: '1px solid var(--thread-line)', whiteSpace: 'nowrap' }

function Partners({ pairs, counters }: { pairs: Pair[]; counters: Map<string, CounterInfo> }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'auto' }}>
      <thead>
        <tr>
          <th style={{ ...TH, textAlign: 'left' }}>Name</th>
          <th style={TH}>PB</th>
          <th style={TH}>Median</th>
          <th style={TH}>Runs</th>
        </tr>
      </thead>
      <tbody>
        {pairs.map(p => (
          <tr key={p.uuid}>
            <td style={{ ...TD, paddingLeft: 0, textAlign: 'left', maxWidth: 0, width: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}><Who c={counters.get(p.uuid)} uuid={p.uuid} /></td>
            <td style={{ ...TD, fontWeight: 900 }}>{clock(p.best)}</td>
            <td style={TD}>{clock(p.median)}</td>
            <td style={{ ...TD, color: 'var(--thread-muted)' }}>{p.runs.toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function MySpeed({ thread, counter, type, solo }: {
  thread: string
  counter: string
  type: 'speed' | 'splitSpeed'
  solo: boolean
}) {
  const data = useMySpeed(thread, counter, type, solo)
  const counters = useMemo(() => new Map((data?.counters ?? []).map(c => [c.uuid, c])), [data])
  if (!data) return <div className="cgg-skeleton" style={{ marginBottom: 16 }}><div style={{ height: 180, borderRadius: 10, background: 'rgb(var(--ink-rgb) / 0.05)' }} /></div>
  if (data.runs.length === 0 || !data.quantiles) return null
  const me = counters.get(counter)
  const color = me?.color || 'var(--thread-accent)'
  const mine = data.board.find(r => r.uuid === counter)
  const last = data.runs.slice(-RECENT)
  return (
    <section className="cgg-fade" style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 20, paddingBottom: 16, borderBottom: '1px solid var(--thread-line)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ ...NUM, fontSize: 28, fontWeight: 900, letterSpacing: '-0.02em', color }}>{clock(data.quantiles.min)}</span>
        {mine && <span style={{ ...NUM, fontSize: 15, fontWeight: 900 }}>#{mine.rank}<span style={{ fontSize: 12, fontWeight: 700, color: 'var(--thread-muted)' }}>/{data.total.toLocaleString()}</span></span>}
      </div>
      <History runs={data.runs} q={data.quantiles} color={color} />
      <Recent runs={last} q={data.quantiles} color={color} />
      {data.board.length > 1 && <Board rows={data.board} me={counter} counters={counters} />}
      {data.partners.length > 0 && (
        <div style={{ paddingTop: 6, borderTop: '1px solid var(--thread-line)' }}>
          <Partners pairs={data.partners} counters={counters} />
        </div>
      )}
    </section>
  )
}
