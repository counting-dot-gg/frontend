'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { axisKeys, formatKey, shiftKey, type Dim } from '@/app/stats/shape'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import { fillOutline, lineCasing, useThemeBackground } from '@/lib/readableColor'
import { useChartWindow, visible, WindowStrip } from './chartWindow'
import { AXIS_TICK, fetchSeries, GRID, Tip, type Series } from './ProfileTimeline'
import { Who } from './Who'

export type Grain = 'all' | 'day' | 'week' | 'month' | 'year'

const fmt = (n: number) => n.toLocaleString()
const compact = (n: number) => Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)

const RETRY_MS = 10_000
const ATTEMPTS = 3
const KEEP_MS = 60_000
const responses = new Map<string, Promise<unknown>>()

function post(url: string, body: string): Promise<unknown> {
  const key = `${url}|${body}`
  const known = responses.get(key)
  if (known) return known
  const made = fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  responses.set(key, made)
  made.then(() => setTimeout(() => responses.delete(key), KEEP_MS), () => responses.delete(key))
  return made
}

function usePost<T>(path: string, body: object | null): { data: T | null; failed: boolean } {
  const key = body ? JSON.stringify(body) : ''
  const [state, setState] = useState<{ key: string; data: T | null; failed: boolean }>({ key: '', data: null, failed: false })
  useEffect(() => {
    if (!key) return
    let live = true
    let retry: ReturnType<typeof setTimeout> | undefined
    const attempt = (n: number) => {
      post(`${API}${path}`, key)
        .then(data => { if (live) setState({ key, data: data as T, failed: false }) })
        .catch(() => {
          if (!live) return
          if (n + 1 < ATTEMPTS) retry = setTimeout(() => attempt(n + 1), RETRY_MS)
          else setState({ key, data: null, failed: true })
        })
    }
    attempt(0)
    return () => { live = false; clearTimeout(retry) }
  }, [path, key])
  return state.key === key ? state : { data: null, failed: false }
}

function useCountSeries(uuid: string, grain: Dim): Series | null {
  const [state, setState] = useState<{ key: string; series: Series | null }>({ key: '', series: null })
  const key = `${uuid}|${grain}`
  useEffect(() => {
    const ctrl = new AbortController()
    fetchSeries(uuid, 'counts', grain, ctrl.signal)
      .then(series => setState({ key, series }))
      .catch(() => {})
    return () => ctrl.abort()
  }, [uuid, grain, key])
  return state.key === key ? state.series : null
}

const detailPath = '/api/stats/personal/detail'

function Placeholder({ height }: { height: number }) {
  return <div style={{ height, borderRadius: 10, background: 'rgb(var(--ink-rgb) / 0.04)' }} />
}

function Failed() {
  return <span style={{ fontSize: 13, color: 'var(--danger)', fontWeight: 700 }}>Couldn’t load</span>
}

function periodLabel(grain: Grain, key: string): string {
  if (grain === 'all') return 'All time'
  if (grain === 'week') return `Week of ${formatKey('week', key)}`
  return formatKey(grain, key)
}

const todayKey = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface BoardData {
  key: string
  total: number
  rows: { rank: number; uuid: string; count: number }[]
  counters: CounterInfo[]
}

const STEP_BUTTON: React.CSSProperties = {
  height: 28, padding: '0 11px', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 700,
  border: '1px solid rgb(var(--ink-rgb) / 0.12)', background: 'transparent', color: 'var(--foreground)',
}

const BOARD_TOP = 10
const BOARD_AROUND = 2
const BOARD_GAP = 12
const RANK_ROW = 31
const BEST_ROW = 49
const ASSUMED_RANK = 100

function boardHeight(rank: number | null | undefined, rowHeight: number): number {
  const mine = (rank ?? ASSUMED_RANK) - 1
  const shown = new Set<number>()
  for (let i = 0; i < BOARD_TOP; i++) shown.add(i)
  for (let i = Math.max(0, mine - BOARD_AROUND); i <= mine + BOARD_AROUND; i++) shown.add(i)
  const gap = mine - BOARD_AROUND > BOARD_TOP
  return shown.size * rowHeight + (gap ? BOARD_GAP : 0)
}

export function Board({ uuid, grain, periodKey, onKey, color, rank }: {
  uuid: string
  grain: Grain
  periodKey: string | null
  onKey?: (key: string) => void
  color: string
  rank?: number | null
}) {
  const { data, failed } = usePost<BoardData>(detailPath, { counter: uuid, kind: 'board', grain, key: periodKey ?? undefined })
  const counters = useMemo(() => new Map((data?.counters ?? []).map(c => [c.uuid, c])), [data])
  const key = data?.key ?? periodKey
  const dim = grain === 'all' ? null : grain
  const next = dim && key ? shiftKey(dim, key, 1) : null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 28 }}>
        {dim && key && onKey && <button style={STEP_BUTTON} onClick={() => onKey(shiftKey(dim, key, -1))}>Prev</button>}
        <span style={{ fontSize: 14, fontWeight: 800, flex: 1, textAlign: dim && onKey ? 'center' : 'left' }}>
          {key ? periodLabel(grain, key) : ''}
        </span>
        {dim && key && onKey && (
          <button style={{ ...STEP_BUTTON, opacity: next && next > todayKey() ? 0.35 : 1 }} disabled={!next || next > todayKey()} onClick={() => next && onKey(next)}>
            Next
          </button>
        )}
      </div>
      {failed && <Failed />}
      {!data && !failed && <Placeholder height={boardHeight(rank, RANK_ROW)} />}
      {data && data.rows.length === 0 && <span style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>No counts</span>}
      {data && data.rows.length > 0 && (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
          {data.rows.map((r, i) => {
            const mine = r.uuid === uuid
            const gap = i > 0 && r.rank !== data.rows[i - 1].rank + 1
            return (
              <li
                key={r.uuid}
                style={{
                  display: 'grid', gridTemplateColumns: '3.2em minmax(0, 1fr) auto', alignItems: 'center', gap: 10,
                  padding: '5px 8px', borderRadius: 7, fontSize: 14,
                  marginTop: gap ? 12 : 0,
                  borderTop: gap ? '1px dashed rgb(var(--ink-rgb) / 0.15)' : undefined,
                  background: mine ? `color-mix(in srgb, ${color} 16%, transparent)` : undefined,
                }}
              >
                <span style={{ fontWeight: 900, fontVariantNumeric: 'tabular-nums', color: 'rgb(var(--ink-rgb) / 0.6)' }}>#{r.rank}</span>
                <Who c={counters.get(r.uuid)} uuid={r.uuid} />
                <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{fmt(r.count)}</span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

function CountBars({ data, grain, color, selected, onPick, height = 200 }: {
  data: { k: string; v: number }[]
  grain: Dim
  color: string
  selected?: string | null
  onPick?: (key: string) => void
  height?: number
}) {
  const outline = fillOutline(color, useThemeBackground())
  const focus = data.findIndex(d => d.k === selected)
  const win = useChartWindow(data.length, grain, focus)
  const { start, end } = win
  const shown = useMemo(() => visible(data, start, end, d => d.v, 'max', focus), [data, start, end, focus])
  const keys = useMemo(() => data.map(d => d.k), [data])
  const values = useMemo(() => data.map(d => d.v), [data])
  return (
    <>
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={shown}
        margin={{ top: 6, right: 8, bottom: 0, left: 0 }}
        barCategoryGap={grain === 'day' ? 0 : 2}
        onClick={e => { if (onPick && e?.activeLabel != null) onPick(String(e.activeLabel)) }}
        style={{ cursor: onPick ? 'pointer' : undefined }}
      >
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="k" tickFormatter={k => formatKey(grain, String(k))} tick={AXIS_TICK} minTickGap={28} tickLine={false} axisLine={false} />
        <YAxis tickFormatter={v => compact(Number(v))} tick={AXIS_TICK} width={48} tickLine={false} axisLine={false} />
        <Tooltip
          cursor={{ fill: 'rgb(var(--ink-rgb) / 0.06)' }}
          content={({ active, payload, label }) =>
            active && payload?.length ? <Tip title={formatKey(grain, String(label))} lines={[fmt(Number(payload[0].value))]} /> : null}
        />
        {selected && <ReferenceArea x1={selected} x2={selected} fill="rgb(var(--ink-rgb) / 0.12)" stroke="none" ifOverflow="extendDomain" />}
        <Bar dataKey="v" fill={color} stroke={outline ? 'rgb(var(--ink-rgb) / 0.4)' : undefined} radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
    {win.active && <WindowStrip win={win} keys={keys} values={values} grain={grain} color={color} />}
    </>
  )
}

function RankLine({ rows, grain, color, selected, onPick, cumulative, height = 180 }: {
  rows: [string, number, number][]
  height?: number
  grain: Dim
  cumulative: boolean
  color: string
  selected?: string | null
  onPick?: (key: string) => void
}) {
  const casing = lineCasing(color, useThemeBackground())
  const data = useMemo(() => rows.map(([k, rank, count]) => ({ k, rank, count })), [rows])
  const at = data.find(d => d.k === selected)
  const focus = data.findIndex(d => d.k === selected)
  const win = useChartWindow(data.length, grain, focus)
  const { start, end } = win
  const shown = useMemo(() => visible(data, start, end, d => -d.rank, cumulative ? 'last' : 'max', focus), [data, start, end, focus, cumulative])
  const keys = useMemo(() => data.map(d => d.k), [data])
  const values = useMemo(() => {
    const worst = Math.max(...data.map(d => d.rank))
    return data.map(d => worst + 1 - d.rank)
  }, [data])
  return (
    <>
    <ResponsiveContainer width="100%" height={height}>
      <LineChart
        data={shown}
        margin={{ top: 8, right: 10, bottom: 0, left: 0 }}
        onClick={e => { if (onPick && e?.activeLabel != null) onPick(String(e.activeLabel)) }}
        style={{ cursor: onPick ? 'pointer' : undefined }}
      >
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="k" tickFormatter={k => formatKey(grain, String(k))} tick={AXIS_TICK} minTickGap={28} tickLine={false} axisLine={false} />
        <YAxis reversed allowDecimals={false} domain={[1, 'dataMax']} tickFormatter={v => `#${v}`} tick={AXIS_TICK} width={40} tickLine={false} axisLine={false} />
        <Tooltip
          cursor={{ stroke: 'rgb(var(--ink-rgb) / 0.3)', strokeWidth: 1 }}
          content={({ active, payload, label }) => {
            const p = payload?.[0]?.payload as { rank: number; count: number } | undefined
            return active && p ? <Tip title={formatKey(grain, String(label))} lines={[`#${p.rank}`, fmt(p.count)]} /> : null
          }}
        />
        {casing && <Line type={cumulative ? 'stepAfter' : 'linear'} dataKey="rank" stroke={casing} strokeWidth={cumulative ? 5 : 3.5} dot={false} isAnimationActive={false} activeDot={false} />}
        <Line
          type={cumulative ? 'stepAfter' : 'linear'}
          dataKey="rank"
          stroke={color}
          strokeWidth={cumulative ? 2 : 1.25}
          dot={cumulative ? false : { r: 2, fill: color, strokeWidth: 0 }}
          isAnimationActive={false}
        />
        {at && <ReferenceDot x={at.k} y={at.rank} r={5} fill={color} stroke="var(--foreground)" strokeWidth={2} />}
      </LineChart>
    </ResponsiveContainer>
    {win.active && <WindowStrip win={win} keys={keys} values={values} grain={grain} color={color} />}
    </>
  )
}

const PANEL: React.CSSProperties = {
  display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 22, alignItems: 'start',
  padding: 16, borderRadius: 12, border: '1px solid rgb(var(--ink-rgb) / 0.1)', background: 'rgb(var(--ink-rgb) / 0.02)',
}

export function PeriodPanel({ uuid, grain, ranks, initialKey, color, rank, boardOnly = false }: {
  uuid: string
  rank?: number | null
  grain: Grain
  ranks: boolean
  boardOnly?: boolean
  initialKey: string | null
  color: string
}) {
  const [periodKey, setPeriodKey] = useState<string | null>(initialKey)
  const axis: Dim = grain === 'all' || grain === 'month' ? 'month' : grain
  const navigable = grain !== 'all'
  const rankData = usePost<{ rows: [string, number, number][] }>(detailPath, ranks && !boardOnly ? { counter: uuid, kind: 'ranks', grain } : null)
  const series = useCountSeries(uuid, axis)
  const bars = useMemo(
    () => (series ? axisKeys(axis, [...series.keys()]).map(k => ({ k, v: series.get(k) ?? 0 })) : null),
    [series, axis],
  )
  const pick = navigable ? setPeriodKey : undefined
  return (
    <section style={boardOnly ? { ...PANEL, gridTemplateColumns: 'minmax(0, 1fr)' } : PANEL}>
      {!boardOnly && <div style={{ minWidth: 0 }}>
        {ranks
          ? rankData.failed ? <Failed /> : rankData.data ? <RankLine rows={rankData.data.rows} grain={axis} cumulative={grain === 'all'} color={color} selected={periodKey} onPick={pick} /> : <Placeholder height={180} />
          : bars ? <CountBars data={bars} grain={axis} color={color} selected={periodKey} onPick={pick} /> : <Placeholder height={200} />}
      </div>}
      <Board uuid={uuid} grain={grain} periodKey={navigable ? periodKey : null} onKey={navigable ? setPeriodKey : undefined} color={color} rank={rank} />
    </section>
  )
}

export type RollingSpan = 'r24h' | 'r7d' | 'r30d' | 'r365d'
export type BestSpan = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year' | RollingSpan

export const ROLLING_SPANS: RollingSpan[] = ['r24h', 'r7d', 'r30d', 'r365d']
const ROLLING_MINUTES: Record<RollingSpan, number> = { r24h: 24 * 60, r7d: 7 * 24 * 60, r30d: 30 * 24 * 60, r365d: 365 * 24 * 60 }

const BEST_HEADING: Record<BestSpan, string> = {
  second: 'Best seconds', minute: 'Best minutes', hour: 'Best hours', day: 'Best days', week: 'Best weeks', month: 'Best months', year: 'Best years',
  r24h: 'Best 24 hours', r7d: 'Best 7 days', r30d: 'Best 30 days', r365d: 'Best 365 days',
}

const isRolling = (span: BestSpan): span is RollingSpan => span.startsWith('r')

const keyDate = (key: string) => new Date(key.length === 10 ? `${key}T00:00:00` : key.replace(' ', 'T'))

export function rollingParts(span: RollingSpan, key: string): [string, string] {
  const start = keyDate(key)
  const end = new Date(start.getTime() + ROLLING_MINUTES[span] * 60_000)
  const sameYear = start.getFullYear() === end.getFullYear()
  const at = (d: Date, year: boolean) => d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(year ? { year: 'numeric' } : {}) })
  return [`${at(start, !sameYear)} –`, at(end, true)]
}

export function rollingRange(span: RollingSpan, key: string): string {
  return rollingParts(span, key).join(' ')
}

export function useRolling(uuid: string): Partial<Record<RollingSpan, Moment>> | null {
  return usePost<Partial<Record<RollingSpan, Moment>>>(detailPath, { counter: uuid, kind: 'rolling' }).data
}

function bestWhen(span: BestSpan, key: string): string {
  if (isRolling(span)) return rollingRange(span, key)
  if (span === 'year') return key
  const d = keyDate(key)
  if (span === 'hour') return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric' })
  if (span === 'minute') return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  if (span === 'second') return d.toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })
  if (span === 'month') return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

interface BestBoardData {
  total: number
  rows: { rank: number; uuid: string; count: number; key: string }[]
  counters: CounterInfo[]
}

function BestBoard({ uuid, span, color, rank }: { uuid: string; span: BestSpan; color: string; rank?: number | null }) {
  const { data, failed } = usePost<BestBoardData>(detailPath, { counter: uuid, kind: 'bests', span })
  const counters = useMemo(() => new Map((data?.counters ?? []).map(c => [c.uuid, c])), [data])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <span style={{ fontSize: 14, fontWeight: 800, minHeight: 28, display: 'flex', alignItems: 'center' }}>{BEST_HEADING[span]}</span>
      {failed && <Failed />}
      {!data && !failed && <Placeholder height={boardHeight(rank, BEST_ROW)} />}
      {data && (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column' }}>
          {data.rows.map((r, i) => {
            const mine = r.uuid === uuid
            const gap = i > 0 && r.rank !== data.rows[i - 1].rank + 1
            return (
              <li
                key={r.uuid}
                style={{
                  display: 'grid', gridTemplateColumns: '3.2em minmax(0, 1fr) auto', alignItems: 'center', columnGap: 10,
                  padding: '5px 8px', borderRadius: 7, fontSize: 14,
                  marginTop: gap ? 12 : 0,
                  borderTop: gap ? '1px dashed rgb(var(--ink-rgb) / 0.15)' : undefined,
                  background: mine ? `color-mix(in srgb, ${color} 16%, transparent)` : undefined,
                }}
              >
                <span style={{ fontWeight: 900, fontVariantNumeric: 'tabular-nums', color: 'rgb(var(--ink-rgb) / 0.6)' }}>#{r.rank}</span>
                <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                  <Who c={counters.get(r.uuid)} uuid={r.uuid} />
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.5)' }}>{bestWhen(span, r.key)}</span>
                </span>
                <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{fmt(r.count)}</span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

export function BestPanel({ uuid, span, initialKey, color, rank }: { uuid: string; span: BestSpan; initialKey: string | null; color: string; rank?: number | null }) {
  const charted = span !== 'hour' && span !== 'minute' && span !== 'second' && !isRolling(span)
  const series = useCountSeries(uuid, charted ? (span as Dim) : 'month')
  const bars = useMemo(
    () => (series && charted ? axisKeys(span as Dim, [...series.keys()]).map(k => ({ k, v: series.get(k) ?? 0 })) : null),
    [series, span, charted],
  )
  return (
    <section style={PANEL}>
      {charted && <div style={{ minWidth: 0 }}>{bars ? <CountBars data={bars} grain={span as Dim} color={color} selected={initialKey} /> : <Placeholder height={200} />}</div>}
      <BestBoard uuid={uuid} span={span} color={color} rank={rank} />
    </section>
  )
}

export function CountTrend({ uuid, color }: { uuid: string; color: string }) {
  const casing = lineCasing(color, useThemeBackground())
  const { data, failed } = usePost<{ rows: [string, number, number][] }>(detailPath, { counter: uuid, kind: 'ranks', grain: 'all' })
  const rows = useMemo(() => (data?.rows ?? []).map(([k, , count]) => ({ k, count })), [data])
  if (failed) return <Failed />
  if (!data) return <Placeholder height={130} />
  return (
    <ResponsiveContainer width="100%" height={130}>
      <LineChart data={rows} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="k" tickFormatter={k => formatKey('month', String(k))} tick={AXIS_TICK} minTickGap={28} tickLine={false} axisLine={false} />
        <YAxis allowDecimals={false} tickFormatter={v => Intl.NumberFormat(undefined, { notation: 'compact' }).format(v)} tick={AXIS_TICK} width={40} tickLine={false} axisLine={false} />
        <Tooltip
          cursor={{ stroke: 'rgb(var(--ink-rgb) / 0.3)', strokeWidth: 1 }}
          content={({ active, payload, label }) => {
            const p = payload?.[0]?.payload as { count: number } | undefined
            return active && p ? <Tip title={formatKey('month', String(label))} lines={[fmt(p.count)]} /> : null
          }}
        />
        {casing && <Line type="monotone" dataKey="count" stroke={casing} strokeWidth={5} dot={false} isAnimationActive={false} activeDot={false} />}
        <Line type="monotone" dataKey="count" stroke={color} strokeWidth={3} dot={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}

export type RatioKind = 'accuracy' | 'double' | 'odd'

export function RatioTrend({ uuid, ratio, color }: { uuid: string; ratio: RatioKind; color: string }) {
  const casing = lineCasing(color, useThemeBackground())
  const { data, failed } = usePost<{ rows: [string, number, number][] }>(detailPath, { counter: uuid, kind: 'ratio', ratio })
  const rows = useMemo(() => (data?.rows ?? []).map(([k, part, total]) => ({ k, part, total, pct: total ? (part / total) * 100 : 0 })), [data])
  if (failed) return <Failed />
  if (!data) return <section style={PANEL}><Placeholder height={180} /></section>
  return (
    <section style={PANEL}>
      <ResponsiveContainer width="100%" height={180}>
        <LineChart data={rows} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="k" tickFormatter={k => formatKey('month', String(k))} tick={AXIS_TICK} minTickGap={28} tickLine={false} axisLine={false} />
          <YAxis domain={[0, 100]} tickFormatter={v => `${v}%`} tick={AXIS_TICK} width={40} tickLine={false} axisLine={false} />
          <Tooltip
            cursor={{ stroke: 'rgb(var(--ink-rgb) / 0.3)', strokeWidth: 1 }}
            content={({ active, payload, label }) => {
              const p = payload?.[0]?.payload as { part: number; total: number; pct: number } | undefined
              return active && p ? <Tip title={formatKey('month', String(label))} lines={[`${p.pct.toFixed(1)}%`, `${fmt(p.part)} / ${fmt(p.total)}`]} /> : null
            }}
          />
          {casing && <Line type="monotone" dataKey="pct" stroke={casing} strokeWidth={5} dot={false} isAnimationActive={false} activeDot={false} />}
          <Line type="monotone" dataKey="pct" stroke={color} strokeWidth={3} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </section>
  )
}

export function RankTrend({ uuid, color }: { uuid: string; color: string }) {
  const { data, failed } = usePost<{ rows: [string, number, number][] }>(detailPath, { counter: uuid, kind: 'ranks', grain: 'all' })
  if (failed) return <Failed />
  return data ? <RankLine rows={data.rows} grain="month" cumulative color={color} height={130} /> : <Placeholder height={130} />
}

export function PartnerPanel({ uuid, partner, color }: { uuid: string; partner: string; color: string }) {
  const { data, failed } = usePost<{ rows: [string, number][] }>(detailPath, { counter: uuid, kind: 'partner', partner })
  const bars = useMemo(() => {
    if (!data) return null
    const m = new Map(data.rows.map(([k, v]) => [k, v]))
    return axisKeys('month', [...m.keys()]).map(k => ({ k, v: m.get(k) ?? 0 }))
  }, [data])
  if (failed) return <Failed />
  return bars ? <CountBars data={bars} grain="month" color={color} height={160} /> : <Placeholder height={160} />
}

interface Zoomed {
  cells: number[]
  cellSize: number
  step: number
}

export type Edge = { at: number; thread: string; uuid: string }
export type Edges = { first: Edge | null; last: Edge | null }

export function useEdges(uuid: string): Edges | null {
  return usePost<Edges>(detailPath, { counter: uuid, kind: 'edges' }).data
}

export type Moment = { key: string; value: number }
export type Moments = { hour: Moment | null; minute: Moment | null; second: Moment | null }

export function useMoments(uuid: string): Moments | null {
  return usePost<Moments>(detailPath, { counter: uuid, kind: 'moments' }).data
}

export function useEndingsZoom(uuid: string, digits: number, path: number[], double: boolean) {
  const known = path.length * 2
  const prefix = path.reduce((acc, p) => acc * 100 + p, 0)
  return usePost<Zoomed>(detailPath, path.length ? { counter: uuid, kind: 'endings', digits, known, prefix, double } : null)
}

export function useTiers<T>(uuid: string, double: boolean): T | null {
  return usePost<{ endings: T }>(detailPath, { counter: uuid, kind: 'tiers', double }).data?.endings ?? null
}
