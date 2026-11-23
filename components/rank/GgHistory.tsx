'use client'

import { useEffect, useState } from 'react'
import { API } from '@/lib/apiBase'
import { niceStep, useWidth } from '@/lib/chartSize'
import { RANK_COLORS, RANK_GG, RANK_ORDER, cumulativeGgBeforeRank, type RankName } from '@/lib/rankUtils'

interface GgData {
  startedAt: number | null
  points: [number, number][]
  ranks: [number, RankName, number][]
  total: number
  now: number
}

const PAD = { l: 44, r: 10, t: 10, b: 20 }
const MUTED = 'rgb(var(--ink-rgb) / 0.5)'
const fmt = (n: number) => Math.round(n).toLocaleString()

const cache = new Map<string, GgData>()

function useGg(username: string, seasonId: number | undefined): GgData | null {
  const key = `${username}|${seasonId ?? ''}`
  const [state, setState] = useState<{ key: string; data: GgData | null }>(() => ({ key, data: cache.get(key) ?? null }))
  useEffect(() => {
    const ctrl = new AbortController()
    const season = seasonId != null ? `?seasonId=${seasonId}` : ''
    fetch(`${API}/api/rank/gg/${encodeURIComponent(username)}${season}`, { credentials: 'include', signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Omit<GgData, 'now'>) => {
        const data = { ...d, now: Date.now() }
        cache.set(key, data)
        setState({ key, data })
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [key, username, seasonId])
  return state.key === key ? state.data : cache.get(key) ?? null
}

function day(ms: number) {
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function Lines({ d, now, W, H }: { d: GgData; now: number; W: number; H: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const start = d.startedAt ?? d.points[0]?.[0] ?? now
  const nextRank = RANK_ORDER.find(r => cumulativeGgBeforeRank(r) > d.total)
  const goal = nextRank ? cumulativeGgBeforeRank(nextRank) : null
  const end = Math.max(now, start + 1)
  const top = Math.max(d.total, goal ?? 0, 1) * 1.05
  const x = (ms: number) => PAD.l + ((ms - start) / Math.max(1, end - start)) * (W - PAD.l - PAD.r)
  const y = (gg: number) => PAD.t + (1 - gg / top) * (H - PAD.t - PAD.b)
  const bands = RANK_ORDER.map(r => ({ rank: r, lo: cumulativeGgBeforeRank(r), hi: cumulativeGgBeforeRank(r) + RANK_GG[r] }))
    .filter(b => b.lo < top)
  const step = niceStep(top)
  const thresholds = bands.map(b => b.lo).filter(v => v > 0)
  const ticks = thresholds.length >= 2 ? thresholds : Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).filter(v => v > 0)
  const pts: [number, number][] = [[start, 0]]
  for (const [at, gg] of d.points) pts.push([at, pts[pts.length - 1][1]], [at, gg])
  pts.push([now, d.total])
  const line = (p: [number, number][]) => p.map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const ups = d.ranks.filter(([, rank], i) => rank !== (i === 0 ? 'bronze' : d.ranks[i - 1][1]))
  const months: number[] = []
  for (let m = new Date(start); ; ) {
    m = new Date(m.getFullYear(), m.getMonth() + 1, 1)
    if (m.getTime() >= end) break
    months.push(m.getTime())
  }
  const everyMonth = Math.max(1, Math.ceil(months.length / Math.max(1, Math.floor((W - PAD.l) / 60))))
  const valueAt = (ms: number) => {
    let v = 0
    for (const [at, gg] of d.points) {
      if (at > ms) break
      v = gg
    }
    return v
  }
  const hx = hover === null ? null : x(hover)
  return (
    <svg
      width={W}
      height={H}
      role="img"
      aria-label="GG over the season"
      style={{ display: 'block', overflow: 'visible', touchAction: 'pan-y' }}
      onPointerMove={e => {
        const r = e.currentTarget.getBoundingClientRect()
        const ms = start + ((e.clientX - r.left - PAD.l) / (W - PAD.l - PAD.r)) * (end - start)
        setHover(ms < start || ms > end ? null : ms)
      }}
      onPointerLeave={() => setHover(null)}
    >
      {bands.map(b => (
        <rect key={b.rank} x={PAD.l} width={W - PAD.l - PAD.r} y={y(Math.min(b.hi, top))} height={Math.max(0, y(b.lo) - y(Math.min(b.hi, top)))}
          fill={RANK_COLORS[b.rank]} fillOpacity={0.14} />
      ))}
      {ticks.map(v => (
        <text key={v} x={PAD.l - 6} y={y(v) + 3.5} textAnchor="end" fill={MUTED} fontSize={10} fontWeight={700}>{v.toLocaleString()}</text>
      ))}
      {months.filter((_, i) => i % everyMonth === 0).map(m => (
        <text key={m} x={x(m)} y={H - 4} textAnchor="middle" fill={MUTED} fontSize={10} fontWeight={700}>
          {new Date(m).toLocaleDateString(undefined, { month: 'short' })}
        </text>
      ))}
      <polyline points={line(pts)} fill="none" stroke="var(--ink-1, var(--foreground))" strokeWidth={2.25} strokeLinejoin="round" />
      {ups.map(([at, rank]) => (
        <circle key={at} cx={x(at)} cy={y(valueAt(at))} r={5} fill={RANK_COLORS[rank]} stroke="var(--background)" strokeWidth={2} />
      ))}
      <circle cx={x(now)} cy={y(d.total)} r={4} fill="var(--ink-1, var(--foreground))" />
      {hx !== null && hover !== null && (
        <g pointerEvents="none">
          <line x1={hx} x2={hx} y1={PAD.t} y2={H - PAD.b} stroke="rgb(var(--ink-rgb) / 0.25)" />
          <foreignObject x={hx > W / 2 ? hx - 118 : hx + 8} y={PAD.t} width={110} height={50}>
            <div style={{ background: 'var(--surface-raised, var(--card))', border: '1px solid rgb(var(--ink-rgb) / 0.12)', borderRadius: 8, padding: '5px 9px', fontSize: 12, fontVariantNumeric: 'tabular-nums', color: 'var(--ink-1, var(--foreground))' }}>
              <div style={{ fontWeight: 700, color: MUTED }}>{day(hover)}</div>
              <div style={{ fontWeight: 800 }}>{fmt(valueAt(hover))}</div>
            </div>
          </foreignObject>
        </g>
      )}
    </svg>
  )
}

export default function GgHistory({ username, seasonId }: { username: string; seasonId?: number }) {
  const d = useGg(username, seasonId)
  const [ref, W] = useWidth<HTMLDivElement>()
  const H = W < 500 ? 200 : 240
  if (d && d.points.length === 0) return null
  return (
    <div ref={ref} style={{ width: '100%', height: H }}>
      {d && W > 0 && <Lines d={d} now={d.now} W={W} H={H} />}
    </div>
  )
}
