'use client'

import { useEffect, useId, useState } from 'react'
import { API } from '@/lib/apiBase'
import { lineCasing, useThemeBackground } from '@/lib/readableColor'
import { niceStep, useWidth } from '@/lib/chartSize'

export interface PaceData {
  today: [number, number][]
  now: number
  minutes: number
  usual: number[]
  best: { day: string; hours: number[] } | null
}

const MUTED = 'var(--thread-muted, var(--muted-foreground))'
const INK = 'var(--thread-ink, var(--foreground))'
const PAD = { l: 40, r: 56, t: 10, b: 20 }
const BEST_CAP = 4
const QUIET_DAY = 10
const HOUR_TICKS = [[0, '12a'], [6, '6a'], [12, '12p'], [18, '6p']] as const
const fmt = (n: number) => n.toLocaleString()
const compact = (n: number) => Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)

const cache = new Map<string, PaceData>()

function usePace(counter: string, threads: string[] | undefined): PaceData | null {
  const only = threads?.join(',') ?? ''
  const key = `${counter}|${only}`
  const [state, setState] = useState<{ key: string; data: PaceData | null }>(() => ({ key, data: cache.get(key) ?? null }))
  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/personal/detail`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: JSON.stringify({ counter, kind: 'pace', ...(only ? { threads: only.split(',') } : {}) }),
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: PaceData) => { cache.set(key, d); setState({ key, data: d }) })
      .catch(() => {})
    return () => ctrl.abort()
  }, [key, counter, only])
  return state.key === key ? state.data : cache.get(key) ?? null
}

function clockOf(minute: number) {
  const h = Math.floor(minute / 60) % 24
  const m = Math.floor(minute % 60)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`
}

function hourly(curve: number[], minutes: number) {
  return [[0, 0], ...curve.map((v, h) => [((h + 1) * minutes) / 24, v])] as [number, number][]
}

function at(curve: [number, number][], minute: number) {
  let v = 0
  for (let i = 0; i < curve.length; i++) {
    const [m, c] = curve[i]
    if (m > minute) {
      const [pm, pc] = curve[i - 1] ?? [0, 0]
      return pc + ((c - pc) * (minute - pm)) / Math.max(1, m - pm)
    }
    v = c
  }
  return v
}

function stepAt(today: [number, number][], minute: number) {
  let v = 0
  for (const [m, c] of today) {
    if (m > minute) break
    v = c
  }
  return v
}

function spread(ys: number[], gap: number) {
  const order = ys.map((y, i) => [y, i]).sort((a, b) => a[0] - b[0])
  for (let k = 1; k < order.length; k++) order[k][0] = Math.max(order[k][0], order[k - 1][0] + gap)
  const out = ys.slice()
  for (const [y, i] of order) out[i] = y
  return out
}

type Rgb = [number, number, number]

function Lines({ d, color, bg: fixedBg, W, H }: { d: PaceData; color: string; bg?: Rgb; W: number; H: number }) {
  const themeBg = useThemeBackground()
  const bg = fixedBg ?? themeBg
  const [hover, setHover] = useState<number | null>(null)
  const clip = useId()
  const usual = d.usual.length ? hourly(d.usual, d.minutes) : null
  const best = d.best ? hourly(d.best.hours, d.minutes) : null
  const now = Math.min(d.now, d.minutes)
  const mine = d.today.length ? d.today[d.today.length - 1][1] : 0
  const usualEnd = d.usual[d.usual.length - 1] ?? 0
  const bestEnd = d.best ? d.best.hours[d.best.hours.length - 1] : 0
  const floor = Math.max(mine, usualEnd, 1)
  const top = Math.max(floor, Math.min(bestEnd, floor * BEST_CAP)) * 1.06
  const step = niceStep(top)
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step)
  const x = (m: number) => PAD.l + (m / d.minutes) * (W - PAD.l - PAD.r)
  const y = (v: number) => PAD.t + (1 - Math.min(v, top) / top) * (H - PAD.t - PAD.b)
  const line = (pts: [number, number][]) => pts.map(([m, v]) => `${x(m).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const todayPts: [number, number][] = [[0, 0]]
  for (const [m, c] of d.today) {
    todayPts.push([m, todayPts[todayPts.length - 1][1]], [m, c])
  }
  todayPts.push([now, mine])
  const casing = lineCasing(color, bg)
  const ends = [
    ...(best ? [{ v: bestEnd, fill: MUTED }] : []),
    ...(usual ? [{ v: usualEnd, fill: MUTED }] : []),
  ]
  const endYs = spread(ends.map(e => y(e.v) + 4), 12)
  const hx = hover === null ? null : x(hover)
  const tipLeft = hx !== null && hx > W / 2
  return (
    <svg
      width={W}
      height={H}
      role="img"
      aria-label="Counts so far today against your usual day and your best day"
      style={{ display: 'block', overflow: 'visible', touchAction: 'pan-y' }}
      onPointerMove={e => {
        const r = e.currentTarget.getBoundingClientRect()
        const m = ((e.clientX - r.left - PAD.l) / (W - PAD.l - PAD.r)) * d.minutes
        setHover(m < 0 || m > d.minutes ? null : m)
      }}
      onPointerLeave={() => setHover(null)}
    >
      <defs>
        <clipPath id={clip}><rect x={0} y={PAD.t - 2} width={W} height={H - PAD.t - PAD.b + 4} /></clipPath>
      </defs>
      {ticks.map(v => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="rgb(var(--ink-rgb) / 0.08)" />
          <text x={PAD.l - 6} y={y(v) + 3.5} textAnchor="end" fill={MUTED} fontSize={10} fontWeight={700}>{compact(v)}</text>
        </g>
      ))}
      {HOUR_TICKS.map(([h, label]) => (
        <text key={h} x={x((h * d.minutes) / 24)} y={H - 4} textAnchor={h === 0 ? 'start' : 'middle'} fill={MUTED} fontSize={10} fontWeight={700}>{label}</text>
      ))}
      <g clipPath={`url(#${clip})`}>
        {best && <polyline points={line(best)} fill="none" stroke="rgb(var(--ink-rgb) / 0.22)" strokeWidth={1.5} strokeLinejoin="round" />}
        {usual && <polyline points={line(usual)} fill="none" stroke="rgb(var(--ink-rgb) / 0.5)" strokeWidth={1.5} strokeDasharray="4 3" strokeLinejoin="round" />}
        {casing && <polyline points={line(todayPts)} fill="none" stroke={casing} strokeWidth={4.5} strokeLinejoin="round" />}
        <polyline points={line(todayPts)} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />
      </g>
      <circle cx={x(now)} cy={y(mine)} r={4.5} fill={color} stroke="var(--thread-bg, var(--background))" strokeWidth={2} />
      {ends.map((e, i) => (
        <text key={i} x={W - PAD.r + 6} y={endYs[i]} fill={e.fill} fontSize={11} fontWeight={800} style={{ fontVariantNumeric: 'tabular-nums' }}>{compact(e.v)}</text>
      ))}
      <text x={x(now) + 8} y={y(mine) - 8} fill={INK} fontSize={13} fontWeight={900} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(mine)}</text>
      {hx !== null && hover !== null && (
        <g pointerEvents="none">
          <line x1={hx} x2={hx} y1={PAD.t} y2={H - PAD.b} stroke="rgb(var(--ink-rgb) / 0.25)" />
          <foreignObject x={tipLeft ? hx - 138 : hx + 8} y={PAD.t} width={130} height={86}>
            <div style={{ background: 'var(--surface-raised, var(--card))', border: '1px solid rgb(var(--ink-rgb) / 0.12)', borderRadius: 8, padding: '6px 9px', fontSize: 12, fontVariantNumeric: 'tabular-nums', color: INK }}>
              <div style={{ fontWeight: 800, marginBottom: 2 }}>{clockOf(hover)}</div>
              {hover <= now && <TipRow mark={<span style={{ width: 14, height: 3, borderRadius: 2, background: color }} />} label="Today" value={stepAt(d.today, hover)} />}
              {usual && <TipRow mark={<span style={{ width: 14, borderTop: '2px dashed rgb(var(--ink-rgb) / 0.5)' }} />} label="Usual" value={Math.round(at(usual, hover))} />}
              {best && <TipRow mark={<span style={{ width: 14, height: 2, background: 'rgb(var(--ink-rgb) / 0.3)' }} />} label="Best" value={Math.round(at(best, hover))} />}
            </div>
          </foreignObject>
        </g>
      )}
    </svg>
  )
}

function TipRow({ mark, label, value }: { mark: React.ReactNode; label: string; value: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {mark}
      <span style={{ color: MUTED, fontWeight: 600 }}>{label}</span>
      <span style={{ marginLeft: 'auto', fontWeight: 700 }}>{fmt(value)}</span>
    </div>
  )
}

function Key({ mark, label }: { mark: React.ReactNode; label: string }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>{mark}{label}</span>
}

function Legend({ color, heading }: { color: string; heading: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6, fontSize: 11, fontWeight: 600, color: MUTED }}>
      {heading}
      <span style={{ flexGrow: 1 }} />
      <Key mark={<span style={{ width: 14, height: 3, borderRadius: 2, background: color }} />} label="Today" />
      <Key mark={<span style={{ width: 14, borderTop: '2px dashed rgb(var(--ink-rgb) / 0.5)' }} />} label="Usual" />
      <Key mark={<span style={{ width: 14, height: 2, background: 'rgb(var(--ink-rgb) / 0.3)' }} />} label="Best" />
    </div>
  )
}

export function PaceChart({ d, color, bg, heading }: { d: PaceData | null; color: string; bg?: Rgb; heading?: React.ReactNode }) {
  const [ref, W] = useWidth<HTMLDivElement>()
  const H = W < 500 ? 170 : 200
  if (d && !d.today.length && (d.usual[d.usual.length - 1] ?? 0) < QUIET_DAY) return null
  return (
    <div>
      {heading && <Legend color={color} heading={heading} />}
      <div ref={ref} style={{ width: '100%', height: H }}>
        {d && W > 0 && <Lines d={d} color={color} bg={bg} W={W} H={H} />}
      </div>
    </div>
  )
}

export default function Pace({ counter, threads, color, heading }: { counter: string; threads?: string[]; color: string; heading?: React.ReactNode }) {
  return <PaceChart d={usePace(counter, threads)} color={color} heading={heading} />
}
