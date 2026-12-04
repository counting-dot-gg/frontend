'use client'

import { useMemo, useState, type CSSProperties } from 'react'
import Segmented from '@/components/stats/Segmented'
import { useWidth } from '@/lib/chartSize'
import { secs } from '@/lib/speedTime'

export type DayRow = [string, number, number]
export type MonthRow = [string, number, number, number, number]
export type PbRow = [number, number, string, string]

const DAY_MS = 86_400_000
const fmt = (n: number) => n.toLocaleString()
const MUTED = 'var(--thread-muted)'
const EMPTY = 'rgb(var(--ink-rgb) / 0.07)'
const NUM: CSSProperties = { fontVariantNumeric: 'tabular-nums' }
const HEAD: CSSProperties = { fontSize: 11, color: MUTED, fontWeight: 600 }

function utc(key: string) {
  return Date.parse(`${key.slice(0, 10)}T00:00:00Z`)
}

function keyOf(ms: number) {
  return new Date(ms).toISOString().slice(0, 10)
}

function longDay(key: string) {
  return new Date(utc(key)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

function level(n: number, cuts: number[]) {
  if (n <= 0) return 0
  return 1 + cuts.filter(c => n > c).length
}

const SHADES = [0, 0.3, 0.5, 0.75, 1]

export function Calendar({ days, today, color }: { days: Map<string, number>; today: string; color: string }) {
  const [ref, W] = useWidth<HTMLDivElement>()
  const years = useMemo(() => {
    const first = [...days.keys()].sort()[0]?.slice(0, 4) ?? today.slice(0, 4)
    const out: string[] = []
    for (let y = Number(today.slice(0, 4)); y >= Number(first); y--) out.push(String(y))
    return out
  }, [days, today])
  const [range, setRange] = useState('past')
  const { start, end } = range === 'past'
    ? { start: utc(today) - 364 * DAY_MS, end: utc(today) }
    : { start: utc(`${range}-01-01`), end: Math.min(utc(`${range}-12-31`), utc(today)) }
  const first = start - new Date(start).getUTCDay() * DAY_MS
  const weeks = Math.ceil((end - first + DAY_MS) / (7 * DAY_MS))
  const gap = 1
  const cell = W > 0 ? Math.max(4, Math.min(13, Math.floor(W / weeks) - gap)) : 0
  const inRange: number[] = []
  for (let t = start; t <= end; t += DAY_MS) inRange.push(days.get(keyOf(t)) ?? 0)
  const nonzero = inRange.filter(n => n > 0).sort((a, b) => a - b)
  const cuts = [0.25, 0.5, 0.75].map(q => nonzero[Math.floor(q * (nonzero.length - 1))] ?? 0)
  const total = inRange.reduce((a, n) => a + n, 0)
  const months: { week: number; label: string }[] = []
  for (let w = 0; w < weeks; w++) {
    const t = first + w * 7 * DAY_MS
    const d = new Date(Math.max(t, start))
    if (w === 0 || d.getUTCDate() <= 7) {
      const label = d.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' })
      if (!months.length || months[months.length - 1].label !== label) months.push({ week: w, label })
    }
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ ...NUM, fontSize: 13, fontWeight: 900 }}>{fmt(total)}</span>
        <span style={{ ...NUM, fontSize: 12, color: MUTED, fontWeight: 600 }}>{fmt(nonzero.length)} days</span>
        <span style={{ flexGrow: 1 }} />
        <Segmented compact options={[{ value: 'past', label: '12 mo' }, ...years.map(y => ({ value: y, label: y }))]} value={range} onChange={setRange} />
      </div>
      <div ref={ref} style={{ width: '100%' }}>
        {cell > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ position: 'relative', height: 12, fontSize: 10, fontWeight: 700, color: MUTED }}>
              {months.map(m => <span key={m.week} style={{ position: 'absolute', left: m.week * (cell + gap) }}>{m.label}</span>)}
            </div>
            <div style={{ display: 'grid', gridTemplateRows: `repeat(7, ${cell}px)`, gridAutoFlow: 'column', gridAutoColumns: `${cell}px`, gap }}>
              {Array.from({ length: weeks * 7 }, (_, i) => {
                const t = first + i * DAY_MS
                if (t < start || t > end) return <span key={i} />
                const key = keyOf(t)
                const n = days.get(key) ?? 0
                const shade = SHADES[level(n, cuts)]
                return (
                  <span
                    key={i}
                    title={`${longDay(key)}\n${fmt(n)}`}
                    style={{ borderRadius: 2, background: n > 0 ? color : EMPTY, opacity: n > 0 ? shade : 1, outline: key === today ? `1px solid ${MUTED}` : undefined }}
                  />
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function Spark({ values, labels, color }: { values: number[]; labels: string[]; color: string }) {
  const top = Math.max(1, ...values)
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1, height: 18 }}>
      {values.map((v, i) => (
        <span key={i} title={`${labels[i]}\n${fmt(v)}`} style={{ flex: 1, minWidth: 1, height: `${(v / top) * 100}%`, minHeight: v ? 1 : 0, background: color, borderRadius: '1px 1px 0 0' }} />
      ))}
    </div>
  )
}

const MILESTONES = ['Gets', 'Assists', 'Palindromes', 'Repdigits'] as const

function filled(rows: MonthRow[], today: string): MonthRow[] {
  if (!rows.length) return rows
  const byMonth = new Map(rows.map(r => [r[0].slice(0, 7), r]))
  const out: MonthRow[] = []
  let [y, m] = rows[0][0].slice(0, 7).split('-').map(Number)
  const end = today.slice(0, 7)
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`
    out.push(byMonth.get(key) ?? [`${key}-01`, 0, 0, 0, 0])
    if (key >= end) break
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  return out
}

export function Milestones({ months: raw, ranks, live, today, color }: { months: MonthRow[]; ranks: number[]; live: number[]; today: string; color: string }) {
  const months = filled(raw, today)
  const labels = months.map(m => new Date(utc(m[0])).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' }))
  const rows = MILESTONES.map((name, i) => {
    const series = months.map(m => (m.slice(1) as number[])[i])
    if (series.length) series[series.length - 1] = Math.max(0, series[series.length - 1] + live[i])
    return { name, series, total: series.reduce((a, n) => a + n, 0), rank: ranks[i] }
  }).filter(r => r.total > 0)
  if (!rows.length) return null
  const grid: CSSProperties = { display: 'grid', gridTemplateColumns: '84px 56px 36px minmax(0, 1fr)', alignItems: 'center', columnGap: 10 }
  return (
    <div>
      <div style={{ ...grid, ...HEAD, paddingBottom: 4, borderBottom: '1px solid var(--thread-line)' }}>
        <span />
        <span style={{ textAlign: 'right' }}>Total</span>
        <span style={{ textAlign: 'right' }}>Rank</span>
        <span>By month</span>
      </div>
      {rows.map(r => (
        <div key={r.name} style={{ ...grid, padding: '4px 0', borderBottom: '1px solid var(--thread-line)' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: MUTED }}>{r.name}</span>
          <span style={{ ...NUM, fontSize: 13, fontWeight: 900, textAlign: 'right' }}>{fmt(r.total)}</span>
          <span style={{ ...NUM, fontSize: 12, fontWeight: 800, color: MUTED, textAlign: 'right' }}>#{r.rank}</span>
          <Spark values={r.series} labels={labels} color={color} />
        </div>
      ))}
    </div>
  )
}

interface Step { at: number; value: number; label: string }

function Steps({ steps, lowerIsBetter, color }: { steps: Step[]; lowerIsBetter: boolean; color: string }) {
  const [ref, W] = useWidth<HTMLDivElement>()
  const H = 44
  const pad = 4
  const vs = steps.map(s => Math.log(Math.max(1, s.value)))
  const lo = Math.min(...vs)
  const hi = Math.max(...vs)
  const x = (i: number) => pad + (i / steps.length) * (W - 2 * pad)
  const y = (i: number) => {
    const f = hi === lo ? 0.5 : (vs[i] - lo) / (hi - lo)
    return pad + (lowerIsBetter ? f : 1 - f) * (H - 2 * pad)
  }
  const pts: string[] = []
  steps.forEach((_, i) => {
    if (i > 0) pts.push(`${x(i)},${y(i - 1)}`)
    pts.push(`${x(i)},${y(i)}`)
  })
  pts.push(`${x(steps.length)},${y(steps.length - 1)}`)
  return (
    <div ref={ref} style={{ width: '100%', height: H }}>
      {W > 0 && (
        <svg width={W} height={H} style={{ display: 'block', overflow: 'visible' }}>
          <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
          {steps.map((s, i) => (
            <circle key={i} cx={x(i)} cy={y(i)} r={i === steps.length - 1 ? 3.5 : 2.5} fill={color}>
              <title>{`${new Date(s.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}\n${s.label}`}</title>
            </circle>
          ))}
        </svg>
      )}
    </div>
  )
}

export function Improvements({ splitPbs, getPbs, days, color }: { splitPbs: PbRow[]; getPbs: PbRow[]; days: [string, number][]; color: string }) {
  const bestDays: Step[] = []
  for (const [key, n] of days) {
    if (n > (bestDays[bestDays.length - 1]?.value ?? 0)) bestDays.push({ at: utc(key), value: n, label: fmt(n) })
  }
  const speed = (rows: PbRow[]): Step[] => rows.map(([at, ms]) => ({ at, value: ms, label: secs(ms) }))
  const rows = [
    { name: 'Split PB', steps: speed(splitPbs), lower: true },
    { name: 'Get PB', steps: speed(getPbs), lower: true },
    { name: 'Best day', steps: bestDays, lower: false },
  ].filter(r => r.steps.length > 0)
  if (!rows.length) return null
  const grid: CSSProperties = { display: 'grid', gridTemplateColumns: '84px 64px 28px minmax(0, 1fr)', alignItems: 'center', columnGap: 10 }
  return (
    <div>
      <div style={{ ...grid, ...HEAD, paddingBottom: 4, borderBottom: '1px solid var(--thread-line)' }}>
        <span />
        <span style={{ textAlign: 'right' }}>Now</span>
        <span style={{ textAlign: 'right' }}>PBs</span>
        <span>History</span>
      </div>
      {rows.map(r => (
        <div key={r.name} style={{ ...grid, padding: '6px 0', borderBottom: '1px solid var(--thread-line)' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: MUTED }}>{r.name}</span>
          <span style={{ ...NUM, fontSize: 13, fontWeight: 900, textAlign: 'right' }}>{r.steps[r.steps.length - 1].label}</span>
          <span style={{ ...NUM, fontSize: 12, fontWeight: 800, color: MUTED, textAlign: 'right' }}>{r.steps.length}</span>
          <Steps steps={r.steps} lowerIsBetter={r.lower} color={color} />
        </div>
      ))}
    </div>
  )
}
