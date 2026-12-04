'use client'

import { useEffect, useState } from 'react'
import { API } from '@/lib/apiBase'
import { niceStep, useWidth } from '@/lib/chartSize'
import { PaceChart, type PaceData } from '@/components/thread/Pace'

export type SitePeriod = 'today' | 'month' | 'year' | 'all'

type Rows = { rows: [string, number][] }

const CARD = '#FFF4DF'
const INK = '#241C12'
const TODAY = '#D9480F'
const MUTED = 'rgba(36,28,18,0.55)'
const PAD = { l: 40, r: 8, t: 10, b: 20 }
const CARD_RGB: [number, number, number] = [255, 244, 223]

const SCOPE = {
  '--ink-rgb': '36 28 18',
  '--thread-muted': MUTED,
  '--thread-ink': INK,
  '--thread-bg': CARD,
  '--surface-raised': CARD,
  '--card': CARD,
} as React.CSSProperties

const cache = new Map<SitePeriod, PaceData | Rows>()

function useSite(period: SitePeriod): PaceData | Rows | null {
  const [state, setState] = useState<{ period: SitePeriod; data: PaceData | Rows | null }>(() => ({ period, data: cache.get(period) ?? null }))
  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/site`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: JSON.stringify(period === 'today' ? {} : { span: period }),
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: PaceData | Rows) => { cache.set(period, d); setState({ period, data: d }) })
      .catch(() => {})
    return () => ctrl.abort()
  }, [period])
  return state.period === period ? state.data : cache.get(period) ?? null
}

function dateOf(key: string) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

const compact = (n: number) => Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)

function labelOf(period: SitePeriod, key: string) {
  const d = dateOf(key)
  if (period === 'all') return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
  if (period === 'year') return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} week`
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

function tickOf(period: SitePeriod, key: string, prev: string | undefined): string | null {
  const d = dateOf(key)
  if (period === 'all') return !prev || dateOf(prev).getFullYear() !== d.getFullYear() ? String(d.getFullYear()) : null
  if (period === 'year') return !prev || dateOf(prev).getMonth() !== d.getMonth() ? d.toLocaleDateString(undefined, { month: 'short' }) : null
  return d.getDate() === 1 || d.getDay() === 0 ? String(d.getDate()) : null
}

function Bars({ rows, period, W, H }: { rows: [string, number][]; period: SitePeriod; W: number; H: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const top = Math.max(1, ...rows.map(r => r[1])) * 1.06
  const step = niceStep(top)
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step)
  const slot = (W - PAD.l - PAD.r) / Math.max(1, rows.length)
  const gap = slot > 6 ? 2 : slot > 3 ? 1 : 0
  const y = (v: number) => PAD.t + (1 - v / top) * (H - PAD.t - PAD.b)
  const base = y(0)
  const labels = rows.map(([k], i) => tickOf(period, k, rows[i - 1]?.[0]))
  const minGap = 30
  const shownTicks: { l: string; cx: number }[] = []
  labels.forEach((l, i) => {
    const cx = PAD.l + slot * (i + 0.5)
    const prev = shownTicks[shownTicks.length - 1]
    if (l && (!prev || cx - prev.cx >= minGap)) shownTicks.push({ l, cx })
  })
  const hr = hover === null ? null : rows[hover]
  const hx = hover === null ? 0 : PAD.l + slot * (hover + 0.5)
  return (
    <svg
      width={W}
      height={H}
      role="img"
      aria-label="Counts across the site"
      style={{ display: 'block', overflow: 'visible', touchAction: 'pan-y' }}
      onPointerMove={e => {
        const r = e.currentTarget.getBoundingClientRect()
        const i = Math.floor((e.clientX - r.left - PAD.l) / slot)
        setHover(i >= 0 && i < rows.length ? i : null)
      }}
      onPointerLeave={() => setHover(null)}
    >
      {ticks.map(v => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="rgba(36,28,18,0.1)" />
          <text x={PAD.l - 6} y={y(v) + 3.5} textAnchor="end" fill={MUTED} fontSize={10} fontWeight={700}>{compact(v)}</text>
        </g>
      ))}
      {rows.map(([k, v], i) => {
        const h = Math.max(0, base - y(v))
        return (
          <rect key={k} x={PAD.l + slot * i + gap / 2} y={base - h} width={Math.max(0.5, slot - gap)} height={h}
            rx={Math.min(2, (slot - gap) / 2)} fill={TODAY} fillOpacity={hover === null || hover === i ? 1 : 0.45} />
        )
      })}
      {shownTicks.map((t, i) => (
        <text key={i} x={t.cx} y={H - 4} textAnchor="middle" fill={MUTED} fontSize={10} fontWeight={700}>{t.l}</text>
      ))}
      {hr && (
        <foreignObject x={hx > W / 2 ? hx - 158 : hx + 8} y={PAD.t} width={150} height={50} pointerEvents="none">
          <div style={{ background: CARD, border: '1.5px solid rgba(36,28,18,0.3)', borderRadius: 8, padding: '5px 9px', fontSize: 12, fontVariantNumeric: 'tabular-nums', color: INK }}>
            <div style={{ fontWeight: 700, color: MUTED }}>{labelOf(period, hr[0])}</div>
            <div style={{ fontWeight: 800 }}>{hr[1].toLocaleString()}</div>
          </div>
        </foreignObject>
      )}
    </svg>
  )
}

function BarChart({ rows, period }: { rows: [string, number][]; period: SitePeriod }) {
  const [ref, W] = useWidth<HTMLDivElement>()
  const H = W < 500 ? 170 : 200
  return (
    <div ref={ref} style={{ width: '100%', height: H }}>
      {W > 0 && <Bars rows={rows} period={period} W={W} H={H} />}
    </div>
  )
}

export interface LiveToday {
  total: number
  trail: [number, number][]
  now: number
}

function withLive(d: PaceData, live: LiveToday | undefined): PaceData {
  if (!live) return d
  const now = Math.min(d.minutes, Math.max(d.now, Math.floor(live.now)))
  const last = d.today.length ? d.today[d.today.length - 1] : null
  const known = last?.[1] ?? 0
  if (live.total <= known) return { ...d, now }
  const after = last?.[0] ?? -1
  const extra: [number, number][] = []
  let remaining = live.total
  for (let i = live.trail.length - 1; i >= 0 && remaining > known; i--) {
    const [m, n] = live.trail[i]
    const minute = Math.min(now, Math.max(after, Math.floor(m)))
    extra.unshift([minute, remaining])
    remaining -= n
  }
  if (remaining > known) extra.unshift([extra[0]?.[0] ?? now, remaining])
  const today = [...d.today]
  for (const [m, c] of extra) {
    if (today.length && today[today.length - 1][0] === m) today[today.length - 1] = [m, c]
    else today.push([m, c])
  }
  return { ...d, today, now }
}

export default function SiteCharts({ period, live }: { period: SitePeriod; live?: LiveToday }) {
  const d = useSite(period)
  return (
    <div style={{ ...SCOPE, margin: '4px 0 14px' }}>
      {period === 'today'
        ? <PaceChart d={d && 'usual' in d ? withLive(d, live) : null} color={TODAY} bg={CARD_RGB} />
        : d && 'rows' in d
          ? (d.rows.length ? <BarChart rows={d.rows} period={period} /> : null)
          : <div style={{ height: 170 }} />}
    </div>
  )
}
