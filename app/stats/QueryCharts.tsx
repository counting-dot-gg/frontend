'use client'

import { Fragment, useMemo, useState } from 'react'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { avatarUrl, displayName, type CounterInfo } from '@/lib/counterUtils'
import {
  counterMap, dimLabel, formatKey, formatRate, formatSpan, formatSpanAxis, formatValue, isDuration, isEntity, isPerson, isRate, isSummable, nounFor,
  type Dim, type QueryResult, type QueryThread,
} from './shape'
import { fillOutline, lineCasing, textHalo, useThemeBackground } from '@/lib/readableColor'
import { OTHER, availableOptions, buildFrame, donutSlices, drawnKind, foldSeries, type DrawnKind, type Frame, type View } from './view'

const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`)
const SERIES_LIGHT = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948']
const SERIES_DARK = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767']
const OTHER_COLOUR = 'rgb(var(--ink-rgb) / 0.28)'

const AXIS_TICK = { fontSize: 11, fill: 'var(--muted-foreground)' }
const GRID = 'rgb(var(--ink-rgb) / 0.07)'
const TABLE_PREVIEW_ROWS = 50
const ROW_HEIGHT = 26
const NAME_WIDTH = 120
const LABEL_CHARS = 16

interface SeriesColors {
  colors: string[]
  casings: (string | undefined)[]
}

function useSeriesColors(dim: Dim | null, keys: string[], counters: Map<string, CounterInfo>): SeriesColors {
  const bg = useThemeBackground()
  return useMemo(() => {
    const palette = bg[0] > 128 ? SERIES_LIGHT : SERIES_DARK
    const person = !!dim && isPerson(dim)
    const colors = keys.map((k, i) => {
      if (k === OTHER) return OTHER_COLOUR
      return (person ? counters.get(k)?.color : undefined) || (person ? palette[i % palette.length] : SERIES[i % SERIES.length])
    })
    const casings = keys.map((k, i) => (person && k !== OTHER ? lineCasing(colors[i], bg) : undefined))
    return { colors, casings }
  }, [dim, keys, counters, bg])
}

const fmt = (n: number) => n.toLocaleString()
const compact = (n: number) => Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)
const percent = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`

type Names = { counters: Map<string, CounterInfo>; threads: Map<string, QueryThread>; endings?: Record<string, string>; me?: string }

const MINE_BG = 'color-mix(in oklch, var(--primary) 12%, transparent)'

function EntityName({ dim, id, counters, threads, endings }: {
  dim: Dim
  id: string
  counters: Map<string, CounterInfo>
  threads: Map<string, QueryThread>
  endings?: Record<string, string>
}) {
  if (dim === 'pair') {
    const [a, b] = id.split('|')
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <EntityName dim="counter" id={a} counters={counters} threads={threads} />
        <span style={{ color: 'var(--muted-foreground)' }}>&amp;</span>
        <EntityName dim="counter" id={b ?? ''} counters={counters} threads={threads} />
      </span>
    )
  }
  if (isPerson(dim)) {
    const c = counters.get(id)
    if (!c) return <span style={{ color: 'var(--muted-foreground)' }}>{id.slice(0, 8)}</span>
    return <CounterName c={c} />
  }
  if (dim === 'thread') {
    const t = threads.get(id)
    return t
      ? <a href={`/thread/${encodeURIComponent(t.name)}`} style={{ color: 'var(--foreground)', fontWeight: 600, textDecoration: 'none' }}>{t.title}</a>
      : <span style={{ color: 'var(--muted-foreground)' }}>#{id}</span>
  }
  return <span>{formatKey(dim, id, endings)}</span>
}

function CounterName({ c }: { c: CounterInfo }) {
  const bg = useThemeBackground()
  const color = c.color || 'var(--foreground)'
  const halo = textHalo(c.color, bg)
  const avatar = avatarUrl(c, 32)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      {avatar
        ? <img src={avatar} alt="" width={18} height={18} style={{ borderRadius: '50%', flexShrink: 0 }} />
        : <span style={{ width: 18, height: 18, borderRadius: '50%', background: color, flexShrink: 0 }} />}
      {c.username ? (
        <a href={`/counter/${encodeURIComponent(c.username)}`} style={{
          color, textShadow: halo, fontWeight: 700, textDecoration: 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {displayName(c)}
        </a>
      ) : (
        <span style={{ color: 'var(--muted-foreground)', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {displayName(c)}
        </span>
      )}
    </span>
  )
}

export function entityText(dim: Dim, id: string, counters: Map<string, CounterInfo>, threads: Map<string, QueryThread>): string {
  if (dim === 'pair') return id.split('|').map(k => entityText('counter', k, counters, threads)).join(' & ')
  if (isPerson(dim)) {
    const c = counters.get(id)
    return c ? displayName(c) : id.slice(0, 8)
  }
  if (dim === 'thread') return threads.get(id)?.title ?? `#${id}`
  return formatKey(dim, id)
}

function TipBox({ title, lines }: { title: string; lines: { color?: string; label?: string; text: string }[] }) {
  return (
    <div style={{
      background: 'var(--surface-raised)', border: '1px solid rgb(var(--ink-rgb) / 0.12)', borderRadius: 8,
      padding: '7px 10px', fontSize: 12, color: 'var(--foreground)', boxShadow: '0 6px 18px rgb(var(--shadow-rgb) / 0.35)',
    }}>
      <div style={{ fontWeight: 700, marginBottom: 3 }}>{title}</div>
      {lines.map((l, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, fontVariantNumeric: 'tabular-nums' }}>
          {l.color && <span style={{ width: 8, height: 8, borderRadius: 2, background: l.color }} />}
          {l.label && <span style={{ color: 'var(--muted-foreground)' }}>{l.label}</span>}
          <span style={{ marginLeft: 'auto', fontWeight: 600 }}>{l.text}</span>
        </div>
      ))}
    </div>
  )
}

export function Hero({ result }: { result: QueryResult }) {
  const v = Number(result.rows[0]?.[0] ?? 0)
  return (
    <div style={{ padding: '18px 0 6px' }}>
      <div style={{ fontSize: 'clamp(2.4rem, 9vw, 3.6rem)', fontWeight: 900, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
        {formatValue(result.measure, v)}
      </div>
      {isSummable(result.measure) && (
        <div style={{ color: 'var(--muted-foreground)', fontWeight: 600, marginTop: 6 }}>{nounFor(result.measure, v)}</div>
      )}
    </div>
  )
}


function keyText(dim: Dim | null, key: string, names: Names): string {
  if (key === OTHER) return 'Other'
  if (!dim) return ''
  return isEntity(dim) ? entityText(dim, key, names.counters, names.threads) : formatKey(dim, key, names.endings)
}

function Legend({ keys, dim, names, colors, casings }: {
  keys: string[]
  dim: Dim | null
  names: Names
  colors: string[]
  casings: (string | undefined)[]
}) {
  if (keys.length < 2) return null
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginBottom: 10, fontSize: 12 }}>
      {keys.map((k, i) => (
        <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, background: colors[i], boxShadow: casings[i] ? `0 0 0 1px ${casings[i]}` : undefined }} />
          <span style={{ color: 'var(--foreground)', fontWeight: 600 }}>{keyText(dim, k, names)}</span>
        </span>
      ))}
    </div>
  )
}

function RankedRow({ rank, dim, id, value, max, names, show }: {
  rank: number
  dim: Dim
  id: string
  value: number
  max: number
  names: Names
  show: (v: number) => string
}) {
  const bg = useThemeBackground()
  const own = isPerson(dim) ? names.counters.get(id)?.color : undefined
  const fill = own || SERIES[0]
  const outline = own ? fillOutline(own, bg) : undefined
  return (
    <li className="q-rank-row" style={isPerson(dim) && id === names.me ? { background: MINE_BG } : undefined}>
      <span style={{ color: 'var(--muted-foreground)', fontVariantNumeric: 'tabular-nums', fontSize: 13, fontWeight: 700, textAlign: 'right' }}>{rank}</span>
      <span style={{ fontSize: 14, minWidth: 0, overflow: 'hidden' }}>
        <EntityName dim={dim} id={id} counters={names.counters} threads={names.threads} endings={names.endings} />
      </span>
      <span className="q-rank-bar" style={{ height: 8, borderRadius: 4, background: 'rgb(var(--ink-rgb) / 0.06)', overflow: 'hidden' }}>
        <span style={{ display: 'block', width: `${(value / max) * 100}%`, height: '100%', borderRadius: 4, background: fill, boxShadow: outline }} />
      </span>
      <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800, fontSize: 14, textAlign: 'right' }}>{show(value)}</span>
    </li>
  )
}

function RankedBars({ frame, names, show }: { frame: Frame; names: Names; show: (v: number) => string }) {
  const max = Math.max(1e-9, ...frame.xKeys.map(x => frame.value(x, '')))
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      <style>{`
        .q-rank-row { display: grid; grid-template-columns: 32px minmax(0, 220px) minmax(0, 1fr) 110px; align-items: center; gap: 14px; min-height: 42px; border-bottom: 1px solid rgb(var(--ink-rgb) / 0.06); }
        @media (max-width: 640px) {
          .q-rank-row { grid-template-columns: 26px minmax(0, 1fr) auto; gap: 4px 10px; padding: 8px 0; }
          .q-rank-bar { grid-column: 2 / 4; grid-row: 2; height: 4px !important; }
        }
      `}</style>
      {frame.xKeys.map((x, i) => (
        <RankedRow key={x} rank={i + 1} dim={frame.xDim} id={x} value={frame.value(x, '')} max={max} names={names} show={show} />
      ))}
    </ol>
  )
}

function XYChart({ kind, frame, view, names, show, axis }: {
  kind: 'bar' | 'line' | 'area'
  frame: Frame
  view: View
  names: Names
  show: (v: number) => string
  axis: (v: number) => string
}) {
  const folded = useMemo(() => foldSeries(frame, frame.sDim && isPerson(frame.sDim) ? Infinity : undefined), [frame])
  const keys = folded.keys
  const { colors, casings } = useSeriesColors(frame.sDim, keys, names.counters)
  const data = useMemo(
    () => frame.xKeys.map(x => {
      const row: Record<string, string | number | null> = { k: x }
      keys.forEach((s, i) => {
        const v = folded.value(x, s)
        row[`s${i}`] = view.log && v <= 0 ? null : v
      })
      return row
    }),
    [frame, keys, folded, view.log],
  )
  const horizontal = isEntity(frame.xDim)
  const stacked = view.stack && keys.length > 1 && kind !== 'line'
  const xName = (k: string) => keyText(frame.xDim, k, names)
  const valueAxis = {
    tickFormatter: axis, tick: AXIS_TICK, tickLine: false, axisLine: false,
    scale: view.log ? ('log' as const) : ('auto' as const),
    domain: view.log ? (['auto', 'auto'] as [string, string]) : undefined,
    allowDataOverflow: view.log,
  }
  const tooltip = (
    <Tooltip
      cursor={kind === 'bar' ? { fill: 'rgb(var(--ink-rgb) / 0.05)' } : { stroke: 'rgb(var(--ink-rgb) / 0.3)', strokeWidth: 1 }}
      content={({ active, payload, label }) =>
        active && payload?.length
          ? <TipBox
              title={xName(String(label))}
              lines={[...payload]
                .map(p => ({ p, i: Number(String(p.dataKey).slice(1)) }))
                .filter(({ p, i }, at, all) => p.value !== null && p.value !== undefined && keys[i] !== undefined && all.findIndex(q => q.p.dataKey === p.dataKey) === at)
                .sort((a, b) => Number(b.p.value) - Number(a.p.value))
                .map(({ p, i }) => ({ color: keys.length > 1 ? colors[i] : undefined, label: keyText(frame.sDim, keys[i], names), text: show(Number(p.value)) }))}
            />
          : null}
    />
  )
  const height = horizontal ? Math.max(220, frame.xKeys.length * ROW_HEIGHT + 40) : 320
  const margin = { top: 8, right: 12, bottom: 4, left: 0 }
  const grid = <CartesianGrid vertical={horizontal} horizontal={!horizontal} stroke={GRID} />
  const categoryAxis = horizontal
    ? <YAxis type="category" dataKey="k" width={NAME_WIDTH} tick={AXIS_TICK} tickLine={false} axisLine={false} interval={0}
        tickFormatter={k => xName(String(k)).slice(0, LABEL_CHARS)} />
    : <XAxis dataKey="k" tickFormatter={k => xName(String(k))} tick={AXIS_TICK} minTickGap={24} tickLine={false} axisLine={false} />
  const numberAxis = horizontal
    ? <XAxis type="number" {...valueAxis} />
    : <YAxis width={48} {...valueAxis} />
  return (
    <div>
      <Legend keys={keys} dim={frame.sDim} names={names} colors={colors} casings={casings} />
      <ResponsiveContainer width="100%" height={height}>
        {kind === 'bar' ? (
          <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={margin} barCategoryGap={keys.length > 1 && !stacked ? '18%' : 2}>
            {grid}{categoryAxis}{numberAxis}{tooltip}
            {keys.map((s, i) => (
              <Bar
                key={s}
                dataKey={`s${i}`}
                fill={colors[i]}
                stroke={casings[i]}
                strokeWidth={casings[i] ? 1 : 0}
                stackId={stacked ? 'a' : undefined}
                radius={stacked && i < keys.length - 1 ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        ) : kind === 'area' ? (
          <AreaChart data={data} margin={margin}>
            {grid}{categoryAxis}{numberAxis}{tooltip}
            {keys.map((s, i) => (
              <Area
                key={s}
                type="monotone"
                dataKey={`s${i}`}
                stroke={colors[i]}
                strokeWidth={2}
                fill={colors[i]}
                fillOpacity={stacked ? 0.55 : keys.length > 1 ? 0.08 : 0.14}
                stackId={stacked ? 'a' : undefined}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        ) : (
          <LineChart data={data} margin={margin}>
            {grid}{categoryAxis}{numberAxis}{tooltip}
            {keys.map((s, i) => casings[i] && (
              <Line
                key={`casing-${s}`}
                type="monotone"
                dataKey={`s${i}`}
                stroke={casings[i]}
                strokeWidth={3.5}
                dot={false}
                activeDot={false}
                legendType="none"
                tooltipType="none"
                connectNulls
                isAnimationActive={false}
              />
            ))}
            {keys.map((s, i) => (
              <Line
                key={s}
                type="monotone"
                dataKey={`s${i}`}
                stroke={colors[i]}
                strokeWidth={2}
                dot={frame.xKeys.length <= 31 ? { r: 2.5, strokeWidth: 0, fill: colors[i] } : false}
                activeDot={{ r: 4, stroke: 'var(--background)', strokeWidth: 2 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  )
}

function Heatmap({ frame, view, names, show, measure }: {
  frame: Frame
  view: View
  names: Names
  show: (v: number) => string
  measure: QueryResult['measure']
}) {
  const rows = frame.series.filter(s => s !== OTHER)
  const cols = frame.xKeys
  const max = Math.max(1e-9, ...cols.flatMap(c => rows.map(r => frame.value(c, r))))
  const scale = (v: number) => (view.log ? Math.log1p(v) / Math.log1p(max) : v / max)
  const [hover, setHover] = useState<{ row: string; col: string } | null>(null)
  const every = Math.max(1, Math.ceil(cols.length / 12))
  const square = cols.length <= 31
  const rowLabel = (r: string) => keyText(frame.sDim, r, names).slice(0, LABEL_CHARS)
  const colLabel = (c: string) => keyText(frame.xDim, c, names).replace(':00', '')
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: `minmax(34px, max-content) repeat(${cols.length}, minmax(0, 1fr))`, gap: cols.length > 40 ? 1 : 2 }}>
        <span />
        {cols.map((c, i) => (
          <span key={c} style={{ fontSize: 9, color: 'var(--muted-foreground)', textAlign: 'center', whiteSpace: 'nowrap', overflow: 'visible' }}>
            {i % every === 0 ? colLabel(c) : ''}
          </span>
        ))}
        {rows.map(row => (
          <div key={row} style={{ display: 'contents' }}>
            <span style={{ fontSize: 11, color: 'var(--muted-foreground)', alignSelf: 'center', whiteSpace: 'nowrap', paddingRight: 4 }}>
              {rowLabel(row)}
            </span>
            {cols.map(col => {
              const pct = Math.round(scale(frame.value(col, row)) * 100)
              const on = hover?.row === row && hover?.col === col
              return (
                <span
                  key={col}
                  onMouseEnter={() => setHover({ row, col })}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => setHover({ row, col })}
                  style={{
                    aspectRatio: square ? '1' : undefined, height: square ? undefined : 16, borderRadius: square ? 3 : 1, minHeight: 10,
                    background: `color-mix(in oklch, var(--series-seq-high) ${pct}%, var(--series-seq-low))`,
                    outline: on ? '2px solid var(--foreground)' : 'none', position: on ? 'relative' : undefined,
                  }}
                />
              )
            })}
          </div>
        ))}
      </div>
      <div style={{ minHeight: 20, marginTop: 8, fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
        {hover && (
          <span>
            <strong>{keyText(frame.sDim, hover.row, names)} in {keyText(frame.xDim, hover.col, names)}</strong>
            <span style={{ marginLeft: '0.8em' }}>{show(frame.value(hover.col, hover.row))}</span>
            {!view.pct && isSummable(measure) && ` ${nounFor(measure, frame.value(hover.col, hover.row))}`}
          </span>
        )}
      </div>
    </div>
  )
}

function Donut({ frame, names, measure }: { frame: Frame; names: Names; measure: QueryResult['measure'] }) {
  const slices = useMemo(() => donutSlices(frame), [frame])
  const keys = useMemo(() => slices.map(s => s.key), [slices])
  const { colors } = useSeriesColors(frame.xDim, keys, names.counters)
  const total = slices.reduce((t, s) => t + s.value, 0)
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 20 }}>
      <div style={{ position: 'relative', width: 220, height: 220, flexShrink: 0 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="key" innerRadius="62%" outerRadius="100%" startAngle={90} endAngle={-270}
              stroke="var(--background)" strokeWidth={2} isAnimationActive={false}>
              {slices.map((s, i) => <Cell key={s.key} fill={colors[i]} />)}
            </Pie>
            <Tooltip content={({ active, payload }) => {
              const p = payload?.[0]
              if (!active || !p) return null
              const key = String(p.name)
              const v = Number(p.value)
              return <TipBox title={keyText(frame.xDim, key, names)} lines={[{ text: `${fmt(v)} (${percent(total ? v / total : 0)})` }]} />
            }} />
          </PieChart>
        </ResponsiveContainer>
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', textAlign: 'center' }}>
          <div>
            <div style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{compact(total)}</div>
            <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{nounFor(measure, total)}</div>
          </div>
        </div>
      </div>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 5, flex: '1 1 200px', minWidth: 0 }}>
        {slices.map((s, i) => (
          <li key={s.key} style={{ display: 'grid', gridTemplateColumns: '10px minmax(0, 1fr) auto auto', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: colors[i] }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{keyText(frame.xDim, s.key, names)}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--muted-foreground)' }}>{fmt(s.value)}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, minWidth: 48, textAlign: 'right' }}>{percent(total ? s.value / total : 0)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

const PREVIEW_TOP = 3
const PREVIEW_AROUND = 2

type Row = QueryResult['rows'][number]

function hasPerson(dims: Dim[], row: Row, me: string | undefined): boolean {
  if (!me) return false
  return dims.some((d, j) => (isPerson(d) && String(row[j]) === me) || (d === 'pair' && String(row[j]).split('|').includes(me)))
}

function RowsTable({ result, threads, rows, ranked, me }: {
  result: QueryResult
  threads: Map<string, QueryThread>
  rows: { index: number; row: Row }[]
  ranked: boolean
  me?: string
}) {
  const counters = counterMap(result)
  const dims = result.groupBy
  const cell: React.CSSProperties = { padding: '6px 8px', maxWidth: 260, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }
  const width = dims.length + (ranked ? 2 : 1)
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: 'left', color: 'var(--muted-foreground)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {ranked && <th style={{ padding: '6px 8px', fontWeight: 700, width: 1, textAlign: 'right' }}>#</th>}
            {dims.map(d => <th key={d} style={{ padding: '6px 8px', fontWeight: 700 }}>{dimLabel(d)}</th>)}
            <th style={{ padding: '6px 8px', fontWeight: 700, textAlign: 'right' }}>{nounFor(result.measure, 2)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ index, row }, i) => (
            <Fragment key={index}>
              {i > 0 && rows[i - 1].index !== index - 1 && (
                <tr aria-hidden>
                  <td colSpan={width} style={{ padding: '0 8px', lineHeight: '16px', color: 'var(--muted-foreground)', borderTop: '1px solid rgb(var(--ink-rgb) / 0.06)' }}>⋯</td>
                </tr>
              )}
              <tr style={{ borderTop: '1px solid rgb(var(--ink-rgb) / 0.06)', background: hasPerson(dims, row, me) ? MINE_BG : undefined }}>
                {ranked && <td style={{ ...cell, textAlign: 'right', color: 'var(--muted-foreground)', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{index + 1}</td>}
                {dims.map((d, j) => (
                  <td key={d} style={cell}>
                    <EntityName dim={d} id={String(row[j])} counters={counters} threads={threads} endings={result.placeEndings} />
                  </td>
                ))}
                <td style={{ ...cell, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{formatValue(result.measure, Number(row[dims.length]))}</td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TablePreview({ result, threads, ranked, me }: {
  result: QueryResult
  threads: Map<string, QueryThread>
  ranked: boolean
  me?: string
}) {
  const dims = result.groupBy
  const ordered = useMemo(() => {
    const all = result.rows.map((row, index) => ({ index, row }))
    if (ranked) return all
    const direction = result.measure === 'rollTime' ? -1 : 1
    return all
      .sort((a, b) => (Number(b.row[dims.length]) - Number(a.row[dims.length])) * direction)
      .map(({ row }, index) => ({ index, row }))
  }, [result, ranked, dims.length])
  const mine = ordered.filter(r => hasPerson(dims, r.row, me))
  const picked = new Set(ordered.slice(0, PREVIEW_TOP).map(r => r.index))
  if (mine.length === 1) {
    const at = mine[0].index
    for (let i = Math.max(0, at - PREVIEW_AROUND); i <= Math.min(ordered.length - 1, at + PREVIEW_AROUND); i++) picked.add(i)
  }
  return <RowsTable result={result} threads={threads} rows={ordered.filter(r => picked.has(r.index))} ranked me={me} />
}

export function ResultTable({ result, threads, ranked, me }: {
  result: QueryResult
  threads: Map<string, QueryThread>
  ranked: boolean
  me?: string
}) {
  const [all, setAll] = useState(false)
  const shown = all ? result.rows : result.rows.slice(0, TABLE_PREVIEW_ROWS)
  return (
    <div>
      <RowsTable result={result} threads={threads} rows={shown.map((row, index) => ({ index, row }))} ranked={ranked} me={me} />
      {!all && result.rows.length > TABLE_PREVIEW_ROWS && (
        <button
          onClick={() => setAll(true)}
          style={{
            marginTop: 8, padding: '6px 12px', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600,
            border: '1px solid rgb(var(--ink-rgb) / 0.12)', background: 'transparent', color: 'var(--foreground)',
          }}
        >
          Show all {result.rows.length.toLocaleString()}
        </button>
      )}
    </div>
  )
}

export function listsItself(frame: Frame | null, kind: DrawnKind, view: View): boolean {
  if (!frame || kind === 'number' || kind === 'table' || kind === 'donut') return true
  return kind === 'bar' && !frame.sDim && isEntity(frame.xDim) && !view.log
}

function usableView(result: QueryResult, frame: Frame | null, kind: DrawnKind, view: View): View {
  const can = availableOptions(result, frame, kind)
  return {
    ...view,
    stack: view.stack && can.stack,
    pct: view.pct && can.pct,
    cum: view.cum && can.cum,
    log: view.log && can.log,
    swap: view.swap && can.swap,
  }
}

const sameOptions = (a: View, b: View) =>
  a.stack === b.stack && a.pct === b.pct && a.cum === b.cum && a.log === b.log && a.swap === b.swap

export function useChart(result: QueryResult, view: View): { frame: Frame | null; kind: DrawnKind; view: View } {
  return useMemo(() => {
    const first = buildFrame(result, view)
    const kind = drawnKind(result, first, view)
    const usable = usableView(result, first, kind, view)
    if (sameOptions(usable, view)) return { frame: first, kind, view }
    return { frame: buildFrame(result, usable), kind, view: usable }
  }, [result, view])
}

export function ResultChart({ result, threads, view, frame, kind, me }: {
  result: QueryResult
  threads: Map<string, QueryThread>
  view: View
  frame: Frame | null
  kind: DrawnKind
  me?: string
}) {
  const names = useMemo(() => ({ counters: counterMap(result), threads, endings: result.placeEndings, me }), [result, threads, me])
  if (!frame || kind === 'number') return <Hero result={result} />
  const duration = isDuration(result.measure)
  const rate = isRate(result.measure)
  const show = view.pct ? (v: number) => percent(v) : rate ? (v: number) => formatRate(v) : duration ? formatSpan : fmt
  const axis = view.pct ? (v: number) => percent(v, 0) : rate ? (v: number) => formatRate(v, 1) : duration ? formatSpanAxis : compact
  if (kind === 'table') return null
  if (kind === 'donut') return <Donut frame={frame} names={names} measure={result.measure} />
  if (kind === 'heatmap') return <Heatmap frame={frame} view={view} names={names} show={show} measure={result.measure} />
  if (kind === 'bar' && !frame.sDim && isEntity(frame.xDim) && !view.log) return <RankedBars frame={frame} names={names} show={show} />
  return <XYChart kind={kind} frame={frame} view={view} names={names} show={show} axis={axis} />
}
