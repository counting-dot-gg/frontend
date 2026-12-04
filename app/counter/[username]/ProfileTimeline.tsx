'use client'

import { useEffect, useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { axisKeys, formatKey, formatSpan, formatSpanAxis, type Dim } from '@/app/stats/shape'
import { API } from '@/lib/apiBase'
import { lineCasing, useThemeBackground } from '@/lib/readableColor'
import Segmented from '@/components/stats/Segmented'
import { useChartWindow, visible, WindowStrip } from './chartWindow'

export type ProfileMetric = 'counts' | 'posts' | 'mistakes' | 'seconds' | 'rate'

const GRAINS: { value: Dim; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
]

export const AXIS_TICK = { fontSize: 11, fill: 'var(--muted-foreground)' }
export const GRID = 'rgb(var(--ink-rgb) / 0.07)'
const compact = (n: number) => Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)

export type Series = Map<string, number>

export async function fetchSeries(uuid: string, measure: string, grain: Dim, signal: AbortSignal): Promise<Series> {
  const res = await fetch(`${API}/api/stats/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    signal,
    body: JSON.stringify({ measure, groupBy: [grain], authors: [uuid], sort: 'keyAsc' }),
  })
  if (!res.ok) throw new Error(String(res.status))
  const data: { rows: [string, number][] } = await res.json()
  return new Map(data.rows.map(([k, v]) => [String(k), Number(v)]))
}

function useSeries(uuid: string, metric: ProfileMetric, grain: Dim) {
  const key = `${uuid}|${metric}|${grain}`
  const [state, setState] = useState<{ key: string; main: Series | null; counts: Series | null; failed: boolean }>({
    key: '', main: null, counts: null, failed: false,
  })
  useEffect(() => {
    const ctrl = new AbortController()
    const [first, second] = metric === 'rate' ? ['counts', 'seconds'] : metric === 'mistakes' ? ['mistakes', 'counts'] : [metric, null]
    Promise.all([
      fetchSeries(uuid, first, grain, ctrl.signal),
      second ? fetchSeries(uuid, second, grain, ctrl.signal) : Promise.resolve(null),
    ])
      .then(([main, counts]) => setState({ key, main, counts, failed: false }))
      .catch(() => { if (!ctrl.signal.aborted) setState({ key, main: null, counts: null, failed: true }) })
    return () => ctrl.abort()
  }, [uuid, metric, grain, key])
  return state.key === key ? state : { key, main: null, counts: null, failed: false }
}

export function Tip({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div style={{
      background: 'var(--surface-raised)', border: '1px solid rgb(var(--ink-rgb) / 0.12)', borderRadius: 8,
      padding: '7px 10px', fontSize: 12, color: 'var(--foreground)', boxShadow: '0 6px 18px rgb(var(--shadow-rgb) / 0.35)',
    }}>
      <div style={{ fontWeight: 800, marginBottom: 2 }}>{title}</div>
      {lines.map(l => <div key={l} style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{l}</div>)}
    </div>
  )
}

export default function ProfileTimeline({ uuid, metric, color }: { uuid: string; metric: ProfileMetric; color: string }) {
  const [grain, setGrain] = useState<Dim>('month')
  const { main, counts, failed } = useSeries(uuid, metric, grain)
  const barColor = metric === 'mistakes' ? 'var(--danger)' : metric === 'seconds' ? 'var(--success)' : color
  const casing = lineCasing(barColor, useThemeBackground())
  const duration = metric === 'seconds'
  const data = useMemo(() => {
    if (!main) return []
    return axisKeys(grain, [...main.keys()]).map(k => {
      const a = main.get(k) ?? 0
      const b = counts?.get(k) ?? 0
      if (metric === 'rate') return { k, v: b > 0 ? Math.round((a / b) * 3_600_000) : 0, rate: null }
      return { k, v: a, rate: metric === 'mistakes' && a + b > 0 ? a / (a + b) : null }
    })
  }, [main, counts, grain, metric])
  const win = useChartWindow(data.length, grain)
  const { start, end } = win
  const shown = useMemo(() => visible(data, start, end, d => d.v), [data, start, end])
  const shownRate = useMemo(() => visible(data, start, end, d => d.rate ?? 0), [data, start, end])
  const keys = useMemo(() => data.map(d => d.k), [data])
  const values = useMemo(() => data.map(d => d.v), [data])
  const show = (v: number) => (duration ? formatSpan(v) : metric === 'rate' ? `${v.toLocaleString()} / h` : v.toLocaleString())
  const axis = (v: number) => (duration ? formatSpanAxis(v) : compact(v))

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 0 4px' }}>
      <div><Segmented value={grain} options={GRAINS} onChange={setGrain} /></div>
      {failed && <span style={{ fontSize: 13, color: 'var(--danger)', fontWeight: 700 }}>Couldn’t load this chart</span>}
      {!main && !failed && <div style={{ height: 220, borderRadius: 10, background: 'rgb(var(--ink-rgb) / 0.04)' }} />}
      {main && (
        <>
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={shown} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="k" tickFormatter={k => formatKey(grain, String(k))} tick={AXIS_TICK} minTickGap={28} tickLine={false} axisLine={false} />
            <YAxis tickFormatter={axis} tick={AXIS_TICK} width={48} tickLine={false} axisLine={false} />
            <Tooltip
              cursor={{ stroke: 'rgb(var(--ink-rgb) / 0.3)', strokeWidth: 1 }}
              content={({ active, payload, label }) =>
                active && payload?.length ? <Tip title={formatKey(grain, String(label))} lines={[show(Number(payload[0].value))]} /> : null}
            />
            {casing && <Line type="monotone" dataKey="v" stroke={casing} strokeWidth={4.5} dot={false} activeDot={false} isAnimationActive={false} />}
            <Line type="monotone" dataKey="v" stroke={barColor} strokeWidth={2.5} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
        {win.active && <WindowStrip win={win} keys={keys} values={values} grain={grain} color={barColor} />}
        </>
      )}
      {main && metric === 'mistakes' && (
        <>
          <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'rgb(var(--ink-rgb) / 0.55)' }}>
            Mistake rate
          </span>
          <ResponsiveContainer width="100%" height={120}>
            <LineChart data={shownRate} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="k" tickFormatter={k => formatKey(grain, String(k))} tick={AXIS_TICK} minTickGap={28} tickLine={false} axisLine={false} />
              <YAxis tickFormatter={v => `${(Number(v) * 100).toFixed(0)}%`} tick={AXIS_TICK} width={48} tickLine={false} axisLine={false} />
              <Tooltip
                cursor={{ stroke: 'rgb(var(--ink-rgb) / 0.3)', strokeWidth: 1 }}
                content={({ active, payload, label }) =>
                  active && payload?.length && payload[0].value !== null
                    ? <Tip title={formatKey(grain, String(label))} lines={[`${(Number(payload[0].value) * 100).toFixed(2)}%`]} />
                    : null}
              />
              <Line type="monotone" dataKey="rate" stroke="var(--danger)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </>
      )}
    </section>
  )
}
