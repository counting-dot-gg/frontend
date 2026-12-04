'use client'

import Segmented from '@/components/stats/Segmented'
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { API } from '@/lib/apiBase'
import { lineCasing, useThemeBackground } from '@/lib/readableColor'
import { niceStep, useWidth } from '@/lib/chartSize'

function clock(ms: number): string {
  const s = ms / 1000
  if (s < 60) return s.toFixed(2)
  const m = Math.floor(s / 60)
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`
}

type Step = [number, number, number]

interface ThreadSpeed {
  uuid: string
  name: string
  title: string
  color: string
  double: boolean
  runs: number
  steps: Step[]
  typical: [number, number][]
}

type Kind = 'speed' | 'splitSpeed'

const KINDS: { value: Kind; label: string }[] = [{ value: 'speed', label: 'Gets' }, { value: 'splitSpeed', label: 'Splits' }]
const MODES: { value: boolean; label: string }[] = [{ value: false, label: 'Non-double' }, { value: true, label: 'Double' }]
type Line = 'best' | 'typical'
const LINES: { value: Line; label: string }[] = [{ value: 'best', label: 'PB' }, { value: 'typical', label: 'Median' }]
const NUM: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' }
const PAD = { l: 40, r: 8, t: 8, b: 20 }
const chartHeight = (W: number) => (W > 0 && W < 500 ? 260 : 320)
const TABLE_HEAD = 40
const TABLE_ROW = 35
const SKELETON_ROWS = 3
const BLOCK: React.CSSProperties = { borderRadius: 10, background: 'rgb(var(--ink-rgb) / 0.05)' }

const rate = ([, time, size]: Step) => (size / time) * 1000
const best = (t: ThreadSpeed) => t.steps[t.steps.length - 1]
const latest = (t: ThreadSpeed) => t.typical[t.typical.length - 1]?.[1] ?? 0

function fitRange(values: number[]) {
  const hi = Math.max(0.1, ...values)
  const lo = values.length ? Math.min(...values) : 0
  const span = Math.max(hi - lo, hi * 0.2)
  const step = niceStep(span)
  const floor = Math.max(0, Math.floor((lo - span * 0.1) / step) * step)
  return { floor, ceil: hi + span * 0.06, step }
}

interface Speeds { threads: ThreadSpeed[]; now: number }

const cache = new Map<string, Speeds>()

function useSpeeds(counter: string, kind: Kind, double: boolean): { data: Speeds | null; stale: boolean } {
  const key = `${counter}|${kind}|${double}`
  const [state, setState] = useState<{ key: string; data: Speeds | null }>(() => ({ key, data: cache.get(key) ?? null }))
  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/personal/speed/threads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: JSON.stringify({ counter, type: kind, double }),
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { threads: ThreadSpeed[] }) => {
        const data = { threads: d.threads.slice().sort((a, b) => rate(best(b)) - rate(best(a))), now: Date.now() }
        cache.set(key, data)
        setState({ key, data })
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [key, counter, kind, double])
  if (state.key === key) return { data: state.data, stale: false }
  const hit = cache.get(key)
  return hit ? { data: hit, stale: false } : { data: state.data, stale: true }
}

function Chart({ threads, now, hot, setHot, line }: { threads: ThreadSpeed[]; now: number; hot: string | null; setHot: (u: string | null) => void; line: Line }) {
  const [ref, W] = useWidth<HTMLDivElement>()
  return (
    <div ref={ref} style={{ width: '100%', height: chartHeight(W) }}>
      {W > 0 && <Lines threads={threads} now={now} hot={hot} setHot={setHot} line={line} W={W} H={chartHeight(W)} />}
    </div>
  )
}

function Skeleton() {
  const [ref, W] = useWidth<HTMLDivElement>()
  return (
    <div ref={ref} className="cgg-skeleton" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ ...BLOCK, height: chartHeight(W) }} />
      <div style={{ ...BLOCK, height: TABLE_HEAD + SKELETON_ROWS * TABLE_ROW }} />
    </div>
  )
}

function Lines({ threads, now, hot, setHot, line, W, H }: { threads: ThreadSpeed[]; now: number; hot: string | null; setHot: (u: string | null) => void; line: Line; W: number; H: number }) {
  const bg = useThemeBackground()
  const t0 = Math.min(...threads.map(t => Math.min(t.steps[0][0], t.typical[0]?.[0] ?? Infinity)))
  const plotted = line === 'best'
    ? threads.flatMap(t => t.steps.map(rate))
    : threads.flatMap(t => t.typical.map(m => m[1]))
  const { floor, ceil, step } = fitRange(plotted)
  const x = (ms: number) => PAD.l + ((ms - t0) / Math.max(1, now - t0)) * (W - PAD.l - PAD.r)
  const y = (r: number) => PAD.t + (1 - (r - floor) / (ceil - floor)) * (H - PAD.t - PAD.b)
  const ticks = Array.from({ length: Math.floor((ceil - floor) / step + 1e-9) + 1 }, (_, i) => +(floor + i * step).toFixed(6))
  const last = ticks[ticks.length - 1]
  const years: number[] = []
  for (let yr = new Date(t0).getFullYear() + 1; new Date(yr, 0, 1).getTime() < now; yr++) years.push(yr)
  const path = (t: ThreadSpeed) => {
    const pts: string[] = []
    t.steps.forEach((s, i) => {
      if (i > 0) pts.push(`${x(s[0]).toFixed(1)},${y(rate(t.steps[i - 1])).toFixed(1)}`)
      pts.push(`${x(s[0]).toFixed(1)},${y(rate(s)).toFixed(1)}`)
    })
    pts.push(`${x(now).toFixed(1)},${y(rate(best(t))).toFixed(1)}`)
    return [pts.join(' ')]
  }
  const months = (t: ThreadSpeed) => {
    const pts = t.typical.map(([at, r]) => `${x(at).toFixed(1)},${y(r).toFixed(1)}`)
    pts.push(`${x(now).toFixed(1)},${y(latest(t)).toFixed(1)}`)
    return t.typical.length ? [pts.join(' ')] : []
  }
  const shape = line === 'best' ? path : months
  const order = hot ? [...threads.filter(t => t.uuid !== hot), ...threads.filter(t => t.uuid === hot)] : threads
  return (
    <svg width={W} height={H} role="img" aria-label="Personal best counts per second by thread" style={{ display: 'block', overflow: 'visible' }} onMouseLeave={() => setHot(null)}>
      {ticks.map(v => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="rgb(var(--ink-rgb) / 0.08)" />
          <text x={PAD.l - 6} y={y(v) + 3.5} textAnchor="end" fill="var(--ink-4)" fontSize={10} fontWeight={700}>{v === last ? `${v}/s` : v}</text>
        </g>
      ))}
      {years.map(yr => (
        <text key={yr} x={x(new Date(yr, 0, 1).getTime())} y={H - 4} textAnchor="middle" fill="var(--ink-4)" fontSize={10} fontWeight={700}>{yr}</text>
      ))}
      {order.map(t => {
        const on = hot === t.uuid
        const dim = hot !== null && !on
        const casing = lineCasing(t.color, bg)
        const parts = shape(t)
        return (
          <g key={t.uuid} onMouseEnter={() => setHot(t.uuid)} style={{ cursor: 'pointer' }}>
            {parts.map((pts, i) => (
              <g key={i}>
                <polyline points={pts} fill="none" stroke="transparent" strokeWidth={10} />
                {casing && !dim && <polyline points={pts} fill="none" stroke={casing} strokeWidth={on ? 5 : 3.5} strokeLinejoin="round" strokeLinecap="round" />}
                {pts.includes(' ')
                  ? <polyline points={pts} fill="none" stroke={t.color || 'var(--ink-1)'} strokeOpacity={dim ? 0.15 : 1} strokeWidth={on ? 3 : 1.75} strokeLinejoin="round" strokeLinecap="round" />
                  : <circle cx={Number(pts.split(',')[0])} cy={Number(pts.split(',')[1])} r={on ? 4 : 3} fill={t.color || 'var(--ink-1)'} fillOpacity={dim ? 0.15 : 1} />}
              </g>
            ))}
          </g>
        )
      })}
    </svg>
  )
}

const TH: React.CSSProperties = { padding: '0 0 6px 14px', fontSize: 11, fontWeight: 700, color: 'var(--ink-4)', textAlign: 'right', borderBottom: '1px solid var(--line)' }
const TD: React.CSSProperties = { ...NUM, padding: '7px 0 7px 14px', fontSize: 13, fontWeight: 700, textAlign: 'right', borderBottom: '1px solid var(--line)', whiteSpace: 'nowrap' }

function Table({ threads, hot, setHot }: { threads: ThreadSpeed[]; hot: string | null; setHot: (u: string | null) => void }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse' }} onMouseLeave={() => setHot(null)}>
      <thead>
        <tr>
          <th style={{ ...TH, paddingLeft: 0, textAlign: 'left' }}>Thread</th>
          <th style={TH}>PB c/s</th>
          <th style={TH}>Median c/s</th>
          <th style={TH}>PB</th>
          <th style={TH}>Runs</th>
        </tr>
      </thead>
      <tbody>
        {threads.map(t => {
          const b = best(t)
          return (
            <tr key={t.uuid} onMouseEnter={() => setHot(t.uuid)} style={{ background: hot === t.uuid ? 'rgb(var(--ink-rgb) / 0.05)' : undefined }}>
              <td style={{ ...TD, paddingLeft: 0, textAlign: 'left', maxWidth: 0, width: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: t.color, marginRight: 8, verticalAlign: -1, boxShadow: 'inset 0 0 0 1px rgb(var(--ink-rgb) / 0.15)' }} />
                <Link href={`/thread/${encodeURIComponent(t.name)}`} style={{ color: 'inherit', textDecoration: 'none' }}>{t.title || t.name}</Link>
              </td>
              <td style={{ ...TD, fontWeight: 900 }}>{rate(b).toFixed(2)}</td>
              <td style={TD}>{latest(t) ? latest(t).toFixed(2) : ''}</td>
              <td style={TD}>{clock(b[1])}</td>
              <td style={{ ...TD, color: 'var(--ink-4)' }}>{t.runs.toLocaleString()}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default function SpeedTab({ counter }: { counter: string }) {
  const [kind, setKind] = useState<Kind>('speed')
  const [double, setDouble] = useState(false)
  const [line, setLine] = useState<Line>('best')
  const [hot, setHot] = useState<string | null>(null)
  const { data, stale } = useSpeeds(counter, kind, double)
  const shown = useMemo(() => data?.threads ?? [], [data])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Segmented options={KINDS} value={kind} onChange={setKind} />
        <Segmented options={MODES} value={double} onChange={setDouble} />
        <Segmented options={LINES} value={line} onChange={setLine} />
      </div>
      {!data ? (
        <Skeleton />
      ) : shown.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--ink-4)', opacity: stale ? 0.5 : 1 }}>No runs</div>
      ) : (
        <div className="cgg-fade" aria-busy={stale} style={{ display: 'flex', flexDirection: 'column', gap: 16, opacity: stale ? 0.5 : 1, transition: 'opacity 150ms' }}>
          <Chart threads={shown} now={data.now} hot={hot} setHot={setHot} line={line} />
          <Table threads={shown} hot={hot} setHot={setHot} />
        </div>
      )}
    </div>
  )
}
