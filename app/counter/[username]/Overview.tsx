'use client'

import MetaRow from '@/components/MetaRow'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import ProfileTimeline, { type ProfileMetric } from './ProfileTimeline'
import { Who } from './Who'
import { BestPanel, type BestSpan, CountTrend, PartnerPanel, RankTrend, RatioTrend, type RatioKind, ROLLING_SPANS, rollingParts, useRolling, type RollingSpan, PeriodPanel, useDoubleTiers, useEdges, useEndingsZoom, useMoments, type Edge, type Grain, type Moments } from './Details'
import Segmented from '@/components/stats/Segmented'
import { contrast, fillOutline, lineCasing, parseColor, useThemeBackground } from '@/lib/readableColor'

interface Neighbour {
  uuid: string
  count: number
}

interface Standing {
  rank: number
  count: number
  total: number
  above: Neighbour | null
  below: Neighbour | null
}

interface Best {
  key: string
  value: number
}

interface Personal {
  standing: { all: Standing | null; week: Standing | null; month: Standing | null }
  bests: Record<BestId, Best | null>
  collections: {
    threads: number
    threadsTotal: number
    missing: { uuid: string; name: string; title: string }[]
    endings: { digits: number; have: number; total: number; cells: number[] }[]
  }
  partners: Neighbour[]
  counters: CounterInfo[]
  doubleCounts: number
}

const fmt = (n: number) => n.toLocaleString()

function day(key: string, opts: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts)
}

function clickable(on: boolean, onClick: () => void): React.HTMLAttributes<HTMLDivElement> {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-expanded': on,
    className: on ? 'cgg-click cgg-click-on' : 'cgg-click',
    onClick: e => { if (!(e.target as HTMLElement).closest('a')) onClick() },
    onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } },
  }
}

const LABEL: React.CSSProperties = {
  fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'rgb(var(--ink-rgb) / 0.55)',
}

function Hero({ total, color, picked, onPick, standing, standingOn, onStanding }: {
  total: number
  color: string
  picked: boolean
  onPick: () => void
  standing: Standing | null
  standingOn: boolean
  onStanding: () => void
}) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 'clamp(14px, 3vw, 26px)' }}>
        {standing ? (
          <div className="cgg-fade" style={{ display: 'flex', flexDirection: 'column' }}>
            <button
              onClick={onStanding}
              aria-expanded={standingOn}
              style={{
                all: 'unset', cursor: 'pointer', fontSize: 'clamp(2.4rem, 8vw, 3.4rem)', fontWeight: 900, letterSpacing: '-0.03em',
                lineHeight: 1, fontVariantNumeric: 'tabular-nums', paddingBottom: 4,
                borderBottom: `3px solid ${standingOn ? color : 'transparent'}`,
              }}
            >
              #{fmt(standing.rank)}
            </button>
            <span style={{ ...LABEL, marginTop: 8 }}>All time</span>
          </div>
        ) : (
          <span aria-hidden style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 7 }}>
            <span className="cgg-skeleton-cell" style={{ width: '2.2em', height: 'clamp(2.4rem, 8vw, 3.4rem)', borderRadius: 8, background: 'rgb(var(--ink-rgb) / 0.06)' }} />
            <span style={{ width: '4.5em', height: 11, borderRadius: 4, background: 'rgb(var(--ink-rgb) / 0.06)' }} />
          </span>
        )}
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <button
            className="cgg-metric-counts"
            onClick={onPick}
            aria-expanded={picked}
            style={{
              all: 'unset', cursor: 'pointer', fontSize: 'clamp(2.4rem, 8vw, 3.4rem)', fontWeight: 900, letterSpacing: '-0.03em',
              lineHeight: 1, fontVariantNumeric: 'tabular-nums', paddingBottom: 4,
              borderBottom: `3px solid ${picked ? color : 'transparent'}`,
            }}
          >
            {fmt(total)}
          </button>
          <span style={{ ...LABEL, marginTop: 8 }}>Counts</span>
        </div>
        </div>
      </div>
    </section>
  )
}

type RatioSide = { label: string; n: number; color: string }

function Ratio({ title, left, right, on, onClick }: { title: string; left: RatioSide; right: RatioSide; on: boolean; onClick: () => void }) {
  const bg = useThemeBackground()
  const total = left.n + right.n
  if (total <= 0) return null
  const pct = (n: number) => `${((n / total) * 100).toFixed(1)}%`
  const side = (x: RatioSide, align: 'left' | 'right') => (
    <span style={{ textAlign: align, fontSize: 13, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.6)', fontVariantNumeric: 'tabular-nums' }}>
      <strong style={{ fontSize: 17, fontWeight: 900, color: 'var(--ink-1)' }}>{pct(x.n)}</strong> {x.label}
    </span>
  )
  return (
    <div {...clickable(on, onClick)} title={`${fmt(left.n)} ${left.label}\n${fmt(right.n)} ${right.label}`} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, borderRadius: 6, padding: 6, margin: -6 }}>
      <span style={LABEL}>{title}</span>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
        {side(left, 'left')}
        {side(right, 'right')}
      </div>
      <div aria-hidden style={{ display: 'flex', gap: 2, height: 10 }}>
        <div style={{ flex: left.n, background: left.color, borderRadius: '3px 0 0 3px', boxShadow: fillOutline(left.color, bg) }} />
        <div style={{ flex: right.n, background: right.color, borderRadius: '0 3px 3px 0' }} />
      </div>
    </div>
  )
}

const OTHER_SIDE = (color: string) => `color-mix(in srgb, ${color} 28%, rgb(var(--ink-rgb) / 0.30))`

function Ratios({ totals, doubleCounts, color, open, onOpen }: {
  totals: Totals
  doubleCounts: number | null
  color: string
  open: string | null
  onOpen: (id: string) => void
}) {
  const other = OTHER_SIDE(color)
  const pick = (id: RatioKind) => ({ on: open === `ratio:${id}`, onClick: () => onOpen(`ratio:${id}`) })
  return (
    <section className="cgg-fade" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <h3 style={{ ...LABEL, margin: 0 }}>Ratios</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '18px 36px' }}>
        <Ratio {...pick('accuracy')} title="Counts / mistakes" left={{ label: 'counts', n: totals.counts, color }} right={{ label: 'mistakes', n: totals.mistakes, color: 'var(--danger)' }} />
        {doubleCounts !== null && (
          <Ratio {...pick('double')} title="Non-double / double" left={{ label: 'non-double', n: Math.max(0, totals.counts - doubleCounts), color }} right={{ label: 'double', n: doubleCounts, color: other }} />
        )}
        <Ratio {...pick('odd')} title="Odd / even" left={{ label: 'odd', n: totals.odds, color }} right={{ label: 'even', n: totals.evens, color: other }} />
      </div>
    </section>
  )
}

function StandingLine({ when, s, counters, on, onClick }: {
  when: string
  s: Standing
  counters: Map<string, CounterInfo>
  on: boolean
  onClick: () => void
}) {
  const lead = s.below ? s.count - s.below.count : null
  const behind = s.above ? s.above.count - s.count + 1 : null
  return (
    <div {...clickable(on, onClick)} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 14px', borderRadius: 12, background: 'var(--surface-raised, rgb(var(--ink-rgb) / 0.03))', border: '1px solid rgb(var(--ink-rgb) / 0.08)', minWidth: 0 }}>
      <span style={{ fontSize: 28, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>#{fmt(s.rank)}</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
        <span style={LABEL}>{when}</span>
        {s.above && behind !== null ? (
          <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 6px', fontSize: 14, fontWeight: 700, color: 'rgb(var(--ink-rgb) / 0.75)', minWidth: 0 }}>
            <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--ink-1)', fontWeight: 900 }}>{fmt(behind)}</span> to pass
            <Who c={counters.get(s.above.uuid)} uuid={s.above.uuid} />
          </span>
        ) : s.below && lead !== null ? (
          <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 6px', fontSize: 14, fontWeight: 700, color: 'rgb(var(--ink-rgb) / 0.75)', minWidth: 0 }}>
            <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--ink-1)', fontWeight: 900 }}>{fmt(lead)}</span> ahead of
            <Who c={counters.get(s.below.uuid)} uuid={s.below.uuid} />
          </span>
        ) : null}
      </div>
    </div>
  )
}

const BEST_GRAINS = ['day', 'week', 'month', 'year'] as const
type BestGrain = (typeof BEST_GRAINS)[number]
type BestId = BestGrain | `${BestGrain}Rank`

const BEST_LABEL: Record<BestGrain, string> = { day: 'Best day', week: 'Best week', month: 'Best month', year: 'Best year' }

function bestWhen(grain: BestGrain, key: string): string {
  if (grain === 'year') return key
  if (grain === 'month') return day(key, { month: 'long', year: 'numeric' })
  return day(key, { month: 'short', day: 'numeric', year: 'numeric' })
}

const MOMENTS = ['hour', 'minute', 'second']

function bestRow(id: string): 'grains' | 'rolling' | 'moments' {
  if (MOMENTS.includes(id)) return 'moments'
  return id.startsWith('r') ? 'rolling' : 'grains'
}

function bestPanel(id: string): { grain: Grain; ranks: boolean } {
  const ranks = id.endsWith('Rank')
  return { grain: (ranks ? id.slice(0, -4) : id) as Grain, ranks }
}

const MOMENT_FORMAT: Record<keyof Moments, Intl.DateTimeFormatOptions> = {
  hour: { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric' },
  minute: { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' },
  second: { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' },
}

const MOMENT_LABEL: Record<keyof Moments, string> = { hour: 'Best hour', minute: 'Best minute', second: 'Best second' }

const ROLLING_LABEL: Record<RollingSpan, string> = { r24h: 'Best 24 hours', r7d: 'Best 7 days', r30d: 'Best 30 days', r365d: 'Best 365 days' }

function RollingRow({ rolling, open, onOpen }: { rolling: Partial<Record<RollingSpan, Moments['hour']>>; open: string | null; onOpen: (id: string) => void }) {
  const shown = ROLLING_SPANS.filter(r => rolling[r])
  if (shown.length === 0) return null
  return (
    <section className="cgg-rolling cgg-fade" style={{ display: 'grid', gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))`, borderBottom: '1px solid rgb(var(--ink-rgb) / 0.09)', marginTop: -22 }}>
      {shown.map((r, i) => {
        const b = rolling[r]!
        return (
          <div key={r} {...clickable(open === `best:${r}`, () => onOpen(`best:${r}`))} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '14px 16px', borderLeft: i ? '1px solid rgb(var(--ink-rgb) / 0.09)' : 'none', minWidth: 0 }}>
            <span style={LABEL}>{ROLLING_LABEL[r]}</span>
            <span style={{ fontSize: 20, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>{fmt(b.value)}</span>
            <span style={{ display: 'flex', flexWrap: 'wrap', columnGap: '0.3em', fontSize: 13, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.55)' }}>
              {rollingParts(r, b.key).map((part, j) => <span key={j} style={{ whiteSpace: 'nowrap' }}>{part}</span>)}
            </span>
          </div>
        )
      })}
    </section>
  )
}

function MomentRow({ moments, open, onOpen }: { moments: Moments; open: string | null; onOpen: (id: string) => void }) {
  const shown = (['hour', 'minute', 'second'] as const).filter(m => moments[m])
  if (shown.length === 0) return null
  return (
    <section className="cgg-moments cgg-fade" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', borderBottom: '1px solid rgb(var(--ink-rgb) / 0.09)', marginTop: -22 }}>
      {shown.map((m, i) => {
        const b = moments[m]!
        const style: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, padding: '14px 16px', borderLeft: i ? '1px solid rgb(var(--ink-rgb) / 0.09)' : 'none', minWidth: 0 }
        const body = (
          <>
            <span style={LABEL}>{MOMENT_LABEL[m]}</span>
            <span style={{ fontSize: 20, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>{fmt(b.value)}</span>
            <span style={{ fontSize: 13, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.55)' }}>{new Date(b.key).toLocaleString(undefined, MOMENT_FORMAT[m])}</span>
          </>
        )
        return <div key={m} {...clickable(open === `best:${m}`, () => onOpen(`best:${m}`))} style={style}>{body}</div>
      })}
    </section>
  )
}

const AGO = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const AGO_STEPS: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3_600], ['minute', 60]]

function ago(ms: number) {
  const secs = (ms - Date.now()) / 1000
  const step = AGO_STEPS.find(([, size]) => Math.abs(secs) >= size)
  return step ? AGO.format(Math.round(secs / step[1]), step[0]) : AGO.format(0, 'minute')
}

const EDGE_DATE: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }

function EdgeCell({ label, edge, recent }: { label: string; edge: Edge; recent: boolean }) {
  return (
    <Link href={`/thread/${edge.thread}/${edge.uuid}`} className="cgg-click" style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '12px 16px', minWidth: 0, color: 'inherit', textDecoration: 'none' }}>
      <span style={LABEL}>{label}</span>
      <span style={{ fontSize: 17, fontWeight: 900 }}>{recent ? ago(edge.at) : new Date(edge.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
      <span style={{ fontSize: 13, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.55)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        <MetaRow items={[recent && new Date(edge.at).toLocaleString(undefined, EDGE_DATE), edge.thread]} />
      </span>
    </Link>
  )
}

function EdgeRow({ first, last }: { first: Edge | null; last: Edge | null }) {
  return (
    <section className="cgg-fade" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', borderTop: '1px solid rgb(var(--ink-rgb) / 0.09)', borderBottom: '1px solid rgb(var(--ink-rgb) / 0.09)' }}>
      {first && <EdgeCell label="First count" edge={first} recent={false} />}
      {last && <EdgeCell label="Last count" edge={last} recent />}
    </section>
  )
}

function Bests({ bests, open, onOpen }: { bests: Personal['bests']; open: string | null; onOpen: (id: string) => void }) {
  const shown = BEST_GRAINS.filter(g => bests[g] || bests[`${g}Rank`])
  if (shown.length === 0) return null
  const cell = (id: BestId, b: Best | null, value: (b: Best) => string, grain: BestGrain, size: number) =>
    b && (
      <div {...clickable(open === `best:${id}`, () => onOpen(`best:${id}`))} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '6px 16px 8px', minWidth: 0 }}>
        <span style={{ fontSize: size, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>{value(b)}</span>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.55)' }}>{bestWhen(grain, b.key)}</span>
      </div>
    )
  return (
    <section className="cgg-bests cgg-fade" style={{ display: 'grid', gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))`, borderTop: '1px solid rgb(var(--ink-rgb) / 0.09)', borderBottom: '1px solid rgb(var(--ink-rgb) / 0.09)' }}>
      {shown.map((g, i) => (
        <div key={g} className="cgg-best" style={{ display: 'flex', flexDirection: 'column', padding: '8px 0', borderLeft: i ? '1px solid rgb(var(--ink-rgb) / 0.09)' : 'none', minWidth: 0 }}>
          <span style={{ ...LABEL, padding: '6px 16px 0' }}>{BEST_LABEL[g]}</span>
          {cell(g, bests[g], b => fmt(b.value), g, 24)}
          {cell(`${g}Rank`, bests[`${g}Rank`], b => `#${b.value}`, g, 20)}
        </div>
      ))}
    </section>
  )
}

const RING_R = 26
const RING_BOX = 64

function Ring({ value, total, color, size = RING_BOX }: { value: number; total: number; color: string; size?: number }) {
  const casing = lineCasing(color, useThemeBackground())
  const c = 2 * Math.PI * RING_R
  const filled = total > 0 ? Math.min(1, value / total) * c : 0
  const mid = RING_BOX / 2
  return (
    <svg width={size} height={size} viewBox={`0 0 ${RING_BOX} ${RING_BOX}`} aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx={mid} cy={mid} r={RING_R} fill="none" stroke="rgb(var(--ink-rgb) / 0.09)" strokeWidth="7" />
      {casing && filled > 0 && (
        <circle cx={mid} cy={mid} r={RING_R} fill="none" stroke={casing} strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${filled} ${c}`} transform={`rotate(-90 ${mid} ${mid})`} />
      )}
      {filled > 0 && (
        <circle cx={mid} cy={mid} r={RING_R} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={`${filled} ${c}`} transform={`rotate(-90 ${mid} ${mid})`} />
      )}
    </svg>
  )
}


function RingStat({ value, total, color, label }: { value: number; total: number; color: string; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
      <Ring value={value} total={total} color={color} />
      <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <span style={{ fontSize: 19, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>
          {fmt(value)}<span style={{ fontSize: 13, fontWeight: 700, color: 'rgb(var(--ink-rgb) / 0.5)' }}> / {fmt(total)}</span>
        </span>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'rgb(var(--ink-rgb) / 0.6)' }}>{label}</span>
      </div>
    </div>
  )
}


const GRID_SIDE = 10

const DARK_MARK = 'rgb(0 0 0 / 0.75)'
const LIGHT_MARK = 'rgb(255 255 255 / 0.95)'

function checkOn(color: string): string {
  const fill = parseColor(color)
  if (!fill) return 'var(--ink-1)'
  return contrast(fill, [0, 0, 0]) >= contrast(fill, [255, 255, 255]) ? DARK_MARK : LIGHT_MARK
}

function EndingCells({ cells, size, digits, known, prefix, stepDigits, color, onZoom }: {
  cells: number[]
  size: number
  digits: number
  known: number
  prefix: string
  stepDigits: number
  color: string
  onZoom: (cell: number) => void
}) {
  const pad = (n: number, w: number) => String(n).padStart(w, '0')
  const check = checkOn(color)
  const base = prefix ? Number(prefix) * 10 ** (digits - known) : 0
  const label = (cell: number) => {
    const start = base + cell * size
    return size === 1 ? pad(start, digits) : `${fmt(start)}–${fmt(start + size - 1)}`
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${GRID_SIDE}, minmax(0, 1fr))`, gap: 3, maxWidth: 320 }}>
      {cells.map((n, cell) => {
        const pct = Math.round((n / size) * 100)
        const zoomable = size > 1 && stepDigits === 2
        const fill = pct === 0 ? 'rgb(var(--ink-rgb) / 0.07)' : `color-mix(in srgb, ${color} ${Math.max(18, pct)}%, rgb(var(--ink-rgb) / 0.07))`
        const style: React.CSSProperties = {
          aspectRatio: '1', borderRadius: 3, background: fill, border: 'none', padding: 0, minWidth: 0,
          display: 'grid', placeItems: 'center', fontSize: size > 1 ? 12 : 9, fontWeight: 800, fontFamily: 'var(--font-mono)',
          color: size > 1 && n >= size ? check : n > 0 ? 'var(--ink-1)' : 'rgb(var(--ink-rgb) / 0.35)',
        }
        const text = size === 1 ? pad(cell, stepDigits) : n >= size ? '✓' : null
        const title = `${label(cell)}\n${fmt(n)} / ${fmt(size)}`
        return zoomable
          ? <button key={cell} title={title} className="cgg-cell" onClick={() => onZoom(cell)} style={{ ...style, cursor: 'pointer' }}>{text}</button>
          : <span key={cell} title={title} style={style}>{text}</span>
      })}
    </div>
  )
}

type Tiers = Personal['collections']['endings']

function Endings({ tiers, color, uuid }: { tiers: Tiers; color: string; uuid: string }) {
  const [double, setDouble] = useState(false)
  const doubles = useDoubleTiers<Tiers>(uuid)
  const hasDoubles = !!doubles?.some(t => t.have > 0)
  const shown = double && doubles ? doubles : tiers
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
      <h4 style={{ ...LABEL, margin: 0 }}>Modulo spread</h4>
      {hasDoubles && (
        <div><Segmented value={double} options={[{ value: false, label: 'Non-double' }, { value: true, label: 'Double' }]} onChange={setDouble} /></div>
      )}
      <EndingsGrid key={String(double && hasDoubles)} tiers={shown} color={color} uuid={uuid} double={double && hasDoubles} />
    </div>
  )
}

function EndingsGrid({ tiers, color, uuid, double }: { tiers: Tiers; color: string; uuid: string; double: boolean }) {
  const firstOpen = Math.max(0, tiers.findIndex(t => t.have < t.total))
  const [picked, setPicked] = useState<number | null>(null)
  const [path, setPath] = useState<number[]>([])
  const at = picked ?? (tiers.every(t => t.have >= t.total) ? tiers.length - 1 : firstOpen)
  const tier = tiers[at]
  const zoom = useEndingsZoom(uuid, tier?.digits ?? 2, path, double)
  if (!tier) return null
  const known = path.length * 2
  const prefix = path.map(p => String(p).padStart(2, '0')).join('')
  const view = path.length === 0
    ? { cells: tier.cells, size: tier.total / (GRID_SIDE * GRID_SIDE), step: 2 }
    : zoom.data ? { cells: zoom.data.cells, size: zoom.data.cellSize, step: zoom.data.step } : null
  const have = view ? view.cells.reduce((a, b) => a + b, 0) : null
  const total = view ? view.cells.length * view.size : null
  const crumbs = path.map((_, i) => path.slice(0, i))
  const range = (depth: number) => {
    const size = 10 ** (tier.digits - depth * 2)
    const start = path.slice(0, depth).reduce((acc, p) => acc * 100 + p, 0) * size
    return `${fmt(start)}–${fmt(start + size - 1)}`
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div role="tablist" style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {tiers.map((t, i) => {
          const on = i === at
          const done = t.have >= t.total
          return (
            <button
              key={t.digits}
              role="tab"
              aria-selected={on}
              onClick={() => { setPicked(i); setPath([]) }}
              style={{
                height: 28, padding: '0 9px', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: on ? 800 : 600,
                  border: `1px solid ${on ? 'var(--primary)' : 'rgb(var(--ink-rgb) / 0.12)'}`,
                background: on ? 'color-mix(in oklch, var(--primary) 16%, transparent)' : done ? 'rgb(var(--ink-rgb) / 0.1)' : 'transparent',
                color: on ? 'var(--primary)' : done ? 'var(--ink-1)' : 'rgb(var(--ink-rgb) / 0.55)',
              }}
            >
              {fmt(10 ** t.digits)}
            </button>
          )
        })}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'rgb(var(--ink-rgb) / 0.6)' }}>
          {crumbs.map((c, i) => (
            <span key={i} style={{ display: 'inline-flex', gap: 6 }}>
              <button className="cgg-crumb" onClick={() => setPath(c)} style={{ all: 'unset', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                {range(i)}
              </button>
              <span aria-hidden>›</span>
            </span>
          ))}
          <span style={{ color: 'var(--ink-1)', fontWeight: 900 }}>{range(path.length)}</span>
        </span>
        {have !== null && total !== null && (
          <span style={{ fontSize: 17, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>
            {fmt(have)}<span style={{ fontSize: 13, fontWeight: 700, color: 'rgb(var(--ink-rgb) / 0.5)' }}> / {fmt(total)}</span>
          </span>
        )}
      </div>
      {zoom.failed && <span style={{ fontSize: 13, color: 'var(--danger)', fontWeight: 700 }}>Couldn’t load</span>}
      {!view && !zoom.failed && <div style={{ maxWidth: 320, aspectRatio: '1', borderRadius: 8, background: 'rgb(var(--ink-rgb) / 0.04)' }} />}
      {view && (
        <EndingCells
          cells={view.cells}
          size={view.size}
          digits={tier.digits}
          known={known}
          prefix={prefix}
          stepDigits={view.step}
          color={color}
          onZoom={cell => setPath([...path, cell])}
        />
      )}
    </div>
  )
}

type Totals = { counts: number; mistakes: number; odds: number; evens: number }

function Collections({ c, color, uuid, onThreads }: {
  c: Personal['collections']
  color: string
  uuid: string
  onThreads?: () => void
}) {
  const [showMissing, setShowMissing] = useState(false)
  const missing = c.missing ?? []
  const onRing = missing.length > 0 ? () => setShowMissing(v => !v) : onThreads
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h3 style={{ ...LABEL, margin: 0 }}>Collections</h3>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 20px' }}>
        {onRing
          ? <div {...clickable(showMissing, onRing)} style={{ padding: '4px 8px 4px 4px', borderRadius: 10 }}><RingStat value={c.threads} total={c.threadsTotal} color={color} label="Threads" /></div>
          : <RingStat value={c.threads} total={c.threadsTotal} color={color} label="Threads" />}
      </div>
      {showMissing && missing.length > 0 && (
        <div className="cgg-fade" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={LABEL}>No counts yet</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
            {missing.map(t => (
              <Link key={t.uuid} href={`/thread/${encodeURIComponent(t.name)}`} style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink-1)', textDecoration: 'underline', textDecorationColor: 'rgb(var(--ink-rgb) / 0.3)', textUnderlineOffset: 3 }}>
                {t.title || t.name}
              </Link>
            ))}
          </div>
        </div>
      )}
      <Endings tiers={c.endings} color={color} uuid={uuid} />
    </section>
  )
}

function PartnerBar({ share, color }: { share: number; color: string }) {
  const bg = useThemeBackground()
  return (
    <div style={{ height: 12, display: 'flex', alignItems: 'center' }}>
      <div style={{ width: `${Math.max(2, share * 100)}%`, height: '100%', borderRadius: '0 3px 3px 0', background: color, boxShadow: fillOutline(color, bg) }} />
    </div>
  )
}

function Partners({ partners, counters, uuid, open, onOpen }: {
  partners: Neighbour[]
  counters: Map<string, CounterInfo>
  uuid: string
  open: string | null
  onOpen: (id: string) => void
}) {
  if (partners.length === 0) return null
  const top = Math.max(...partners.map(p => p.count))
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, maxWidth: 560 }}>
      <h3 style={{ ...LABEL, margin: '0 0 6px' }}>Partners</h3>
      {partners.map(p => {
        const id = `partner:${p.uuid}`
        const c = counters.get(p.uuid)?.color || 'var(--ink-1)'
        return (
          <div key={p.uuid} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div {...clickable(open === id, () => onOpen(id))} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 13rem) minmax(40px, 1fr) 5rem', alignItems: 'center', gap: 12, fontSize: 15, padding: '5px 8px', borderRadius: 8 }}>
              <Who c={counters.get(p.uuid)} uuid={p.uuid} />
              <PartnerBar share={p.count / top} color={c} />
              <span style={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{fmt(p.count)}</span>
            </div>
            {open === id && <PartnerPanel uuid={uuid} partner={p.uuid} color={counters.get(p.uuid)?.color || 'var(--primary)'} />}
          </div>
        )
      })}
    </section>
  )
}

function standingPanel(id: string | null): Grain | null {
  return id === 'standing:week' ? 'week' : id === 'standing:month' ? 'month' : null
}

const personalCache = new Map<string, Personal>()

function usePersonal(uuid: string): { data: Personal | null; failed: boolean } {
  const [state, setState] = useState<{ uuid: string; data: Personal | null; failed: boolean }>(() => ({ uuid, data: personalCache.get(uuid) ?? null, failed: false }))
  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/personal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: JSON.stringify({ counter: uuid }),
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Personal) => { personalCache.set(uuid, d); setState({ uuid, data: d, failed: false }) })
      .catch(() => { if (!ctrl.signal.aborted) setState({ uuid, data: null, failed: true }) })
    return () => ctrl.abort()
  }, [uuid])
  return state.uuid === uuid ? state : { data: personalCache.get(uuid) ?? null, failed: false }
}

function Block({ h }: { h: number }) {
  return <div style={{ height: h, borderRadius: 10, background: 'rgb(var(--ink-rgb) / 0.05)' }} />
}

function CellRow({ className, cells, h, style }: { className: string; cells: number; h: number; style?: React.CSSProperties }) {
  return (
    <section className={`${className} cgg-skeleton`} style={{ display: 'grid', gridTemplateColumns: `repeat(${cells}, minmax(0, 1fr))`, gap: 6, padding: '3px 0', ...style }}>
      {Array.from({ length: cells }, (_, i) => <Block key={i} h={h} />)}
    </section>
  )
}

function StandingRowSkeleton() {
  return (
    <div className="cgg-standing-row cgg-skeleton" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 28 }}>
      <Block h={138} />
      <Block h={138} />
    </div>
  )
}

const RollingSkeleton = () => <CellRow className="cgg-rolling" cells={4} h={113} style={{ marginTop: -22 }} />
const MomentsSkeleton = () => <CellRow className="cgg-moments" cells={3} h={93} style={{ marginTop: -22 }} />
const EdgesSkeleton = () => <CellRow className="cgg-edges" cells={2} h={86} />

function Skeleton() {
  return (
    <>
      <CellRow className="cgg-bests" cells={4} h={172} />
      <RollingSkeleton />
      <MomentsSkeleton />
      <section className="cgg-skeleton" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '18px 36px', paddingTop: 26 }}>
        {[0, 1, 2].map(i => <Block key={i} h={67} />)}
      </section>
      <EdgesSkeleton />
      <div className="cgg-two cgg-skeleton" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 28, alignItems: 'start' }}>
        <Block h={470} />
        <Block h={589} />
      </div>
    </>
  )
}

export default function Overview({ uuid, color, total, band, activity, onThreads, totals = null, children }: {
  uuid: string
  color: string
  total: number
  band: (picked: ProfileMetric | null, onPick: (m: ProfileMetric) => void) => React.ReactNode
  onThreads?: () => void
  totals?: Totals | null
  activity?: React.ReactNode
  children: React.ReactNode
}) {
  const [open, setOpen] = useState<string | null>(null)
  const openOrClose = (id: string) => setOpen(o => (o === id ? null : id))
  const picked = open?.startsWith('metric:') ? (open.slice(7) as ProfileMetric) : null
  const toggle = (m: ProfileMetric) => openOrClose(`metric:${m}`)
  const tint = color
  const { data, failed } = usePersonal(uuid)
  const moments = useMoments(uuid)
  const edges = useEdges(uuid)
  const rolling = useRolling(uuid)
  const counters = useMemo(() => new Map((data?.counters ?? []).map(c => [c.uuid, c])), [data])
  const standings = data
    ? ([['This week', 'week', data.standing.week], ['This month', 'month', data.standing.month]] as const)
        .filter(([, , s]) => s)
    : []
  const standingGrain = standingPanel(open)
  const bestOpen = open?.startsWith('best:') ? open.slice(5) : null
  const ratioOpen = open?.startsWith('ratio:') ? (open.slice(6) as RatioKind) : null
  const bestKey = (id: string | null) => {
    if (!data || !id) return null
    return data.bests[id as BestId]?.key ?? null
  }
  const bestPanelEl = bestOpen && (bestPanel(bestOpen).ranks
    ? <PeriodPanel key={open} uuid={uuid} grain={bestPanel(bestOpen).grain} ranks rank={data?.bests[bestOpen as BestId]?.value} initialKey={bestKey(bestOpen)} color={tint} />
    : <BestPanel key={open} uuid={uuid} span={bestOpen as BestSpan} initialKey={MOMENTS.includes(bestOpen) ? null : bestKey(bestOpen)} color={tint} rank={data?.standing.all?.rank} />)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
      <style>{`
        .cgg-click { cursor: pointer; transition: background-color 120ms; outline-offset: 2px; }
        .cgg-click:hover { background-color: rgb(var(--ink-rgb) / 0.05) !important; }
        .cgg-cell:hover { outline: 2px solid var(--foreground); outline-offset: 0; }
        .cgg-click-on { background-color: rgb(var(--ink-rgb) / 0.07) !important; box-shadow: inset 0 -2px 0 ${tint}; }
        @media (max-width: 640px) {
          .cgg-bests { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
          .cgg-bests > div:nth-child(3) { border-left: none !important; }
          .cgg-rolling { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
          .cgg-rolling > div:nth-child(3) { border-left: none !important; }
          .cgg-rolling > div:nth-child(n+3) { border-top: 1px solid rgb(var(--ink-rgb) / 0.09); }
          .cgg-bests > div:nth-child(n+3) { border-top: 1px solid rgb(var(--ink-rgb) / 0.09); }
          .cgg-two { grid-template-columns: minmax(0, 1fr) !important; }
          .cgg-standing-row { grid-template-columns: minmax(0, 1fr) !important; }
          .cgg-moments.cgg-skeleton > div { height: 129px !important; }
          .cgg-edges.cgg-skeleton > div { height: 107px !important; }
        }
      `}</style>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22, background: 'var(--background)' }}>
        <Hero
          total={total}
          color={tint}
          picked={picked === 'counts'}
          onPick={() => toggle('counts')}
          standing={data?.standing.all ?? null}
          standingOn={open === 'standing:all'}
          onStanding={() => openOrClose('standing:all')}
        />
        {band(picked, toggle)}
        {picked && picked !== 'counts' && <ProfileTimeline uuid={uuid} metric={picked} color={tint} />}
        {!data && !failed && <StandingRowSkeleton />}
        {data?.standing.all && (
          <div className="cgg-standing-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 28, alignItems: 'center' }}>
            <div {...clickable(open === 'standing:all', () => openOrClose('standing:all'))} style={{ borderRadius: 10, padding: 4, minWidth: 0 }}>
              <RankTrend uuid={uuid} color={tint} />
            </div>
            <div {...clickable(picked === 'counts', () => toggle('counts'))} style={{ borderRadius: 10, padding: 4, minWidth: 0 }}>
              <CountTrend uuid={uuid} color={tint} />
            </div>
          </div>
        )}
        {open === 'standing:all' && <PeriodPanel key={open} uuid={uuid} grain="all" ranks boardOnly rank={data?.standing.all?.rank} initialKey={null} color={tint} />}
        {picked === 'counts' && <ProfileTimeline uuid={uuid} metric="counts" color={tint} />}
        {activity}
        {!data && !failed && <Skeleton />}
        {standings.length > 0 && (
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
            {standings.map(([when, id, s]) => (
              <StandingLine key={when} when={when} s={s!} counters={counters} on={open === `standing:${id}`} onClick={() => openOrClose(`standing:${id}`)} />
            ))}
          </section>
        )}
        {standingGrain && (
          <PeriodPanel key={open} uuid={uuid} grain={standingGrain} ranks rank={data?.standing[standingGrain as 'week' | 'month']?.rank} initialKey={null} color={tint} />
        )}
        {data && <Bests bests={data.bests} open={open} onOpen={openOrClose} />}
        {bestOpen && bestRow(bestOpen) === 'grains' && bestPanelEl}
        {data && rolling && <RollingRow rolling={rolling} open={open} onOpen={openOrClose} />}
        {data && !rolling && <RollingSkeleton />}
        {bestOpen && bestRow(bestOpen) === 'rolling' && bestPanelEl}
        {data && moments && <MomentRow moments={moments} open={open} onOpen={openOrClose} />}
        {data && !moments && <MomentsSkeleton />}
        {bestOpen && bestRow(bestOpen) === 'moments' && bestPanelEl}
        {data && totals && <Ratios totals={totals} doubleCounts={data.doubleCounts ?? null} color={tint} open={open} onOpen={openOrClose} />}
        {ratioOpen && <RatioTrend key={ratioOpen} uuid={uuid} ratio={ratioOpen} color={tint} />}
        {edges && (edges.first || edges.last) && <EdgeRow first={edges.first} last={edges.last} />}
        {data && !edges && <EdgesSkeleton />}
        {data && (
          <div className="cgg-two cgg-fade" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 28, alignItems: 'start' }}>
            <Partners partners={data.partners} counters={counters} uuid={uuid} open={open} onOpen={openOrClose} />
            <Collections c={data.collections} color={tint} uuid={uuid} onThreads={onThreads} />
          </div>
        )}
      </div>
      {children}
    </div>
  )
}
