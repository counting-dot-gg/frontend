'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { loadCounters, parseNumberRange, useDebounced } from '@/components/filters/fields'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import ExportMenu from './ExportMenu'
import SaveBar, { Owner } from './SaveBar'
import Library from './Library'
import type { SavedPreset, Viewer } from './presets'
import ChartTools, { ChartTitle } from './Display'
import FilterSection, { ONE_THREAD } from './Filters'
import { ArrowUpDown, TriangleAlert } from 'lucide-react'
import { Field, Prefixed, Section, bareSelect, iconButton, selectStyle } from './ui'
import { ResultChart, ResultTable, TablePreview, listsItself, useChart } from './QueryCharts'
import { DEFAULT_VIEW } from './view'
import Views, { dayRange, specialOf, viewTitle } from './Views'
import RobsPanel from '@/components/stats/RobsPanel'
import AccuracyBoard from '@/components/stats/AccuracyBoard'
import SpeedPanel from '@/components/stats/SpeedPanel'
import BestDaysBoard, { type BestGrain } from '@/components/stats/BestDaysBoard'
import RatioBoard from '@/components/stats/RatioBoard'
import Segmented from '@/components/stats/Segmented'
import {
  DIMS, MEASURES, PARTNER_DIMS, RANGE_SIZES, ROLL_DIMS, ROLL_SIZES, isEntity, isNumeric, isPlace, isTimeline,
  type Dim, type Measure, type QueryResult, type QueryThread, type RangeSize, type RollSize, type Sort,
} from './shape'
import {
  ALL_ROWS, EMPTY, LIMITS, sameSearch, SERIES_SIZES, threadTraits, describe, dims, errorFor, invalid, queryFromSearch, queryToSearch, requestBody, splitsSeries,
  type Limit, type Q, type SeriesSize,
} from './request'

const DEBOUNCE_MS = 300
const EMPTY_RESULT: QueryResult = { measure: 'counts', groupBy: [], rows: [], counters: [], truncated: false }

const PLAIN = { pattern: '', patternArg: '', view: DEFAULT_VIEW } as const
const RACE = { ...DEFAULT_VIEW, cum: true }

const PRESETS: { label: string; q: Partial<Q> }[] = [
  { label: 'Top counters', q: { measure: 'counts', by: 'counter', split: '', ...PLAIN } },
  { label: 'This week', q: { measure: 'counts', by: 'counter', split: '', rel: 'week', ...PLAIN } },
  { label: 'Today', q: { measure: 'counts', by: 'counter', split: '', rel: 'today', ...PLAIN } },
  { label: 'Counter race', q: { measure: 'counts', by: 'month', split: 'counter', pattern: '', patternArg: '', view: RACE } },
  { label: 'Counts per month', q: { measure: 'counts', by: 'month', split: '', ...PLAIN } },
  { label: 'Thread growth', q: { measure: 'counts', by: 'month', split: 'thread', pattern: '', patternArg: '', view: RACE } },
  { label: 'Daily counters', q: { measure: 'counters', by: 'day', split: '', ...PLAIN } },
  { label: 'Activity heatmap', q: { measure: 'posts', by: 'weekday', split: 'hourOfDay', ...PLAIN } },
  { label: 'Counter hours', q: { measure: 'counts', by: 'hourOfDay', split: 'counter', ...PLAIN } },
  { label: 'Thread share', q: { measure: 'counts', by: 'month', split: 'thread', pattern: '', patternArg: '', view: { ...DEFAULT_VIEW, kind: 'area', stack: true, pct: true } } },
  { label: 'Who counts', q: { measure: 'counts', by: 'counter', split: '', pattern: '', patternArg: '', view: { ...DEFAULT_VIEW, kind: 'donut' } } },
  { label: 'Threads', q: { measure: 'counts', by: 'thread', split: '', ...PLAIN } },
  { label: 'Gets', q: { measure: 'counts', by: 'counter', split: '', pattern: 'get', patternArg: '', view: DEFAULT_VIEW } },
  { label: 'Palindromes', q: { measure: 'counts', by: 'counter', split: '', pattern: 'palindrome', patternArg: '', view: DEFAULT_VIEW } },
  { label: 'Straights', q: { measure: 'counts', by: 'counter', split: '', pattern: 'straight', patternArg: '', view: DEFAULT_VIEW } },
  { label: '67', q: { measure: 'counts', by: 'counter', split: '', pattern: 'endsWith', patternArg: '67', view: DEFAULT_VIEW } },
  { label: 'Top duos', q: { measure: 'together', by: 'pair', split: '', ...PLAIN } },
  { label: 'Duos over time', q: { measure: 'together', by: 'month', split: 'pair', ...PLAIN } },
  { label: '1M pace', q: { measure: 'rollTime', by: 'month', split: '', roll: 1_000_000, ...PLAIN } },
  { label: 'Mistakes', q: { measure: 'mistakes', by: 'counter', split: '', ...PLAIN } },
  { label: 'Millions', q: { measure: 'counts', by: 'range', split: '', range: 1_000_000, ...PLAIN } },
]

function sortOptions(first: Dim | ''): { value: Sort; label: string }[] {
  const timeFirst = first !== '' && !isEntity(first)
  const dated = first !== '' && isTimeline(first)
  const options: { value: Sort; label: string }[] = [
    { value: '', label: timeFirst ? 'In order' : 'Most first' },
    { value: 'valueDesc', label: 'Most first' },
    { value: 'valueAsc', label: 'Least first' },
    { value: 'keyAsc', label: dated ? 'Oldest first' : 'In order' },
    { value: 'keyDesc', label: dated ? 'Newest first' : 'Reversed' },
  ]
  return options
    .filter(o => timeFirst || (o.value !== 'keyAsc' && o.value !== 'keyDesc'))
    .filter((o, i, all) => all.findIndex(x => x.label === o.label) === i)
}

function withRollThread(q: Q, fallback: string | undefined): Q {
  if (!ONE_THREAD.includes(q.measure) || q.threads.length === 1) return q
  const pick = q.threads[0] ?? fallback
  return pick ? { ...q, threads: [pick] } : q
}

function allowedDim(measure: Measure, d: Dim): boolean {
  if (measure === 'counters' && d === 'counter') return false
  if ((measure === 'mistakes' || measure === 'seconds') && isNumeric(d)) return false
  if (measure === 'seconds' && isPlace(d)) return false
  if (measure === 'together') return PARTNER_DIMS.includes(d)
  if (measure === 'rollTime') return ROLL_DIMS.includes(d)
  return d !== 'partner' && d !== 'pair'
}

function CountSection({ q, update }: { q: Q; update: (patch: Partial<Q>) => void }) {
  return (
    <Section title="Count">
      <select
        aria-label="Measure"
        value={q.measure}
        onChange={e => {
          const measure = e.target.value as Measure
          const by = q.by && !allowedDim(measure, q.by) ? 'month' : q.by
          const split = q.split && (!allowedDim(measure, q.split) || q.split === by) ? '' : q.split
          const clears = measure === 'mistakes' || measure === 'together' || measure === 'rollTime'
          const shape = { measure, by, split: measure === 'rollTime' ? '' as const : split }
          update(clears ? { ...shape, num: '', pattern: '', patternArg: '' } : shape)
        }}
        style={{ ...selectStyle, fontWeight: 800 }}
      >
        {MEASURES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
      </select>
      {q.measure === 'rollTime' && (
        <select aria-label="Counts" value={q.roll} onChange={e => update({ roll: Number(e.target.value) as RollSize })} style={{ ...selectStyle, fontWeight: 700 }}>
          {ROLL_SIZES.map(n => <option key={n} value={n}>{n.toLocaleString()} counts</option>)}
        </select>
      )}
    </Section>
  )
}

function GroupSection({ q, update }: { q: Q; update: (patch: Partial<Q>) => void }) {
  const allowed = DIMS.filter(d => allowedDim(q.measure, d.value))
  const entityFirst = q.by !== '' && isEntity(q.by) && (q.split === '' || isEntity(q.split))
  const thenBy = q.by !== '' && q.measure !== 'rollTime'
  return (
    <Section title="Group">
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <Prefixed label="By">
            <select value={q.by} onChange={e => update({ by: e.target.value as Dim | '', split: e.target.value ? q.split : '' })} style={bareSelect}>
              <option value="">Total</option>
              {allowed.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </Prefixed>
          {thenBy && (
            <Prefixed label="Then by">
              <select value={q.split} onChange={e => update({ split: e.target.value as Dim | '' })} style={bareSelect}>
                <option value="">Nothing</option>
                {allowed.filter(d => d.value !== q.by).map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </Prefixed>
          )}
        </div>
        {thenBy && (
          <button
            onClick={() => update({ by: q.split, split: q.by, sort: '' })}
            disabled={!q.split}
            aria-label="Swap By and Then by"
            title="Swap"
            style={{ ...iconButton(false), height: 38, cursor: q.split ? 'pointer' : 'default', opacity: q.split ? 1 : 0.3 }}
          >
            <ArrowUpDown size={16} />
          </button>
        )}
      </div>
      {q.by && (
        <div style={{ display: 'grid', gridTemplateColumns: entityFirst || splitsSeries(q) || dims(q).includes('range') ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: 8 }}>
          <Field label="Sort">
            <select value={q.sort} onChange={e => update({ sort: e.target.value as Sort })} style={selectStyle}>
              {sortOptions(q.by).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          {entityFirst && (
            <Field label="Show">
              <select value={q.limit} onChange={e => update({ limit: Number(e.target.value) as Limit })} style={selectStyle}>
                {LIMITS.map(n => <option key={n} value={n}>{n === ALL_ROWS ? 'All' : `Top ${n}`}</option>)}
              </select>
            </Field>
          )}
          {splitsSeries(q) && (
            <Field label="Show">
              <select value={q.series} onChange={e => update({ series: Number(e.target.value) as SeriesSize })} style={selectStyle}>
                {SERIES_SIZES.map(n => <option key={n} value={n}>Top {n}</option>)}
              </select>
            </Field>
          )}
          {dims(q).includes('range') && (
            <Field label="Range">
              <select value={q.range} onChange={e => update({ range: Number(e.target.value) as RangeSize })} style={selectStyle}>
                {RANGE_SIZES.map(n => <option key={n} value={n}>per {n.toLocaleString()}</option>)}
              </select>
            </Field>
          )}
        </div>
      )}
    </Section>
  )
}

const BEST_GRAINS: { value: Measure; label: string; grain: BestGrain }[] = [
  { value: 'bestDay', label: 'Day', grain: 'day' },
  { value: 'bestHour', label: 'Hour', grain: 'hour' },
  { value: 'bestMinute', label: 'Minute', grain: 'minute' },
  { value: 'bestSecond', label: 'Second', grain: 'second' },
]

const RATIO_KINDS: { value: Measure; label: string }[] = [
  { value: 'accuracy', label: 'Accuracy' },
  { value: 'doubleShare', label: 'Double' },
  { value: 'oddShare', label: 'Odd' },
]

type PanelTab = 'build' | 'library'
const PANEL_TABS: { value: PanelTab; label: string }[] = [
  { value: 'build', label: 'Build' },
  { value: 'library', label: 'Library' },
]

function PanelTabs({ tab, onTab }: { tab: PanelTab; onTab: (t: PanelTab) => void }) {
  return (
    <div role="tablist" style={{ display: 'flex', background: 'rgb(var(--ink-rgb) / 0.05)', borderRadius: 10, padding: 3 }}>
      {PANEL_TABS.map(t => (
        <button
          key={t.value}
          role="tab"
          aria-selected={tab === t.value}
          onClick={() => onTab(t.value)}
          style={{
            flex: 1, height: 32, border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 13,
            fontWeight: tab === t.value ? 800 : 600,
            background: tab === t.value ? 'var(--background)' : 'transparent',
            color: tab === t.value ? 'var(--foreground)' : 'var(--muted-foreground)',
            boxShadow: tab === t.value ? '0 1px 3px rgb(var(--shadow-rgb) / 0.25)' : 'none',
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

const LAYOUT_CSS = `
.qw { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 24px; align-items: start; }
.qw-panel { display: flex; flex-direction: column; gap: 12px; }
.qw-panel select option { background: var(--surface-raised); color: var(--foreground); }
.qw-summary, .qw-scrim, .qw-done { display: none; }
@media (max-width: 899px) {
  .qw { grid-template-columns: minmax(0, 1fr); }
  .qw-panel { display: none; }
  .qw-panel.open {
    display: flex; position: fixed; left: 0; right: 0; bottom: 0; max-height: 86vh; overflow-y: auto; z-index: 70;
    background: var(--background); border-radius: 18px 18px 0 0; padding: 14px 16px 24px;
    box-shadow: 0 -12px 32px rgb(var(--shadow-rgb) / 0.45);
  }
  .qw-scrim.open { display: block; position: fixed; inset: 0; z-index: 69; background: rgb(0 0 0 / 0.45); }
  .qw-summary { display: flex; }
  .qw-done { display: block; }
}
`

const shapeOf = (q: Pick<Q, 'measure' | 'by' | 'split' | 'pattern' | 'patternArg'>) =>
  [q.measure, q.by, q.split, q.pattern, q.patternArg].join('|')

function Skeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} style={{ height: 22, borderRadius: 6, background: 'rgb(var(--ink-rgb) / 0.05)', opacity: 1 - i * 0.13 }} />
      ))}
    </div>
  )
}

export default function QueryClient({ threads, initialSearch, viewer, preset: initialPreset }: {
  threads: QueryThread[]
  initialSearch: string
  viewer: Viewer | null
  preset: SavedPreset | null
}) {
  const [preset, setPreset] = useState<SavedPreset | null>(initialPreset)
  const initial = useMemo(() => queryFromSearch(initialSearch), [initialSearch])
  const defaultThread = useMemo(() => (threads.find(t => t.name === 'main') ?? threads[0])?.uuid, [threads])
  const [q, setQ] = useState<Q>(() => withRollThread(initial, defaultThread))
  const [authors, setAuthors] = useState<CounterInfo[]>([])
  const [excluded, setExcluded] = useState<CounterInfo[]>([])
  const [result, setResult] = useState<QueryResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [settled, setSettled] = useState<string | null>(null)
  const requestRef = useRef<Q>(initial)
  const chartRef = useRef<HTMLDivElement>(null)
  const threadById = useMemo(() => new Map(threads.map(t => [String(t.id), t])), [threads])
  const filterThreads = useMemo(() => threads.map(t => ({ uuid: t.uuid, name: t.name, title: t.title })), [threads])

  const key = useDebounced(JSON.stringify({ ...q, view: null }), DEBOUNCE_MS)
  const ready = !invalid(q)

  useLayoutEffect(() => {
    requestRef.current = JSON.parse(key)
  }, [key])

  useEffect(() => {
    let live = true
    loadCounters(initial.authors).then(cs => { if (live) setAuthors(cs) })
    loadCounters(initial.exclude).then(cs => { if (live) setExcluded(cs) })
    return () => { live = false }
  }, [initial])

  useEffect(() => {
    const search = queryToSearch(q)
    const path = preset?.path ?? '/stats'
    const keep = search && !(preset && sameSearch(search, preset.search))
    window.history.replaceState(null, '', `${path}${keep ? `?${search}` : ''}`)
  }, [q, preset])

  useEffect(() => {
    const current = requestRef.current
    if (invalid(current)) return
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: JSON.stringify(requestBody(current)),
    })
      .then(async res => {
        if (!res.ok) throw new Error(errorFor(res.status))
        const data: QueryResult = await res.json()
        setError(null)
        setResult(data)
        setSettled(key)
      })
      .catch(e => {
        if (ctrl.signal.aborted) return
        setError(e instanceof TypeError ? 'Can’t reach the stats server.' : e.message ?? 'Query failed')
        setResult(null)
        setSettled(key)
      })
    return () => ctrl.abort()
  }, [key])

  const update = useCallback(
    (patch: Partial<Q>) => setQ(prev => withRollThread({ ...prev, ...patch }, defaultThread)),
    [defaultThread],
  )
  const edit = update
  const openSaved = (p: SavedPreset) => {
    const next = queryFromSearch(p.search)
    setPreset(p)
    setAuthors([])
    setExcluded([])
    loadCounters(next.authors).then(setAuthors)
    loadCounters(next.exclude).then(setExcluded)
    setQ(withRollThread(next, defaultThread))
    setSheet(false)
  }
  const special = specialOf(q.measure)
  const speedThread = threads.find(t => t.uuid === q.threads[0]) ?? threads.find(t => t.name === 'main')
  const threadTitle = (uuid: string) => threads.find(t => t.uuid === uuid)?.title
  const autoTitle = viewTitle(q, threadTitle) ?? describe(q, threadTitle)
  const busy = ready && settled !== key
  const staleShape = settled !== null && shapeOf(JSON.parse(settled) as Q) !== shapeOf(q)
  const showLimitNote = result?.truncated && result.groupBy.length > 0 && isTimeline(result.groupBy[0])

  const [panelTab, setPanelTab] = useState<PanelTab>('build')
  const [sheet, setSheet] = useState(false)
  const [showTable, setShowTable] = useState(false)
  const chart = useChart(result ?? EMPTY_RESULT, q.view)
  const hasRows = !!result && !staleShape && result.rows.length > 0
  const ranked = !!result && result.groupBy.length > 0 && (isEntity(result.groupBy[0]) || q.sort === 'valueDesc' || q.sort === 'valueAsc')
  const editButton = (
    <button
      className="qw-summary"
      onClick={() => setSheet(true)}
      style={{ height: 32, padding: '0 12px', alignItems: 'center', borderRadius: 8, border: '1px solid rgb(var(--ink-rgb) / 0.14)', background: 'transparent', color: 'var(--primary)', fontSize: 13, fontWeight: 800, cursor: 'pointer' }}
    >
      Edit
    </button>
  )

  return (
    <div style={{ maxWidth: 1280, margin: '0 auto', padding: '24px 16px 80px', boxSizing: 'border-box' }}>
      <style>{LAYOUT_CSS}</style>
      <div className="qw">
        <div className={`qw-scrim${sheet ? ' open' : ''}`} onClick={() => setSheet(false)} />
        <aside aria-label="Query controls" className={`qw-panel${sheet ? ' open' : ''}`}>
          <PanelTabs tab={panelTab} onTab={setPanelTab} />
          {panelTab === 'build' && (
            <>
              <CountSection q={q} update={edit} />
              {!special && <GroupSection q={q} update={edit} />}
              <FilterSection
                q={q}
                update={edit}
                filterThreads={filterThreads}
                authors={authors}
                setAuthors={setAuthors}
                excluded={excluded}
                setExcluded={setExcluded}
              />
            </>
          )}
          {panelTab === 'library' && (
            <Library
              examples={PRESETS}
              isActive={patch => Object.entries(patch).every(([k, v]) => JSON.stringify(q[k as keyof Q]) === JSON.stringify(v))}
              presetId={preset?.id ?? null}
              viewer={viewer}
              onExample={patch => { setPreset(null); setAuthors([]); setExcluded([]); edit({ ...EMPTY, ...patch }); setSheet(false) }}
              onSaved={openSaved}
            />
          )}
          <button
            className="qw-done"
            onClick={() => setSheet(false)}
            style={{ height: 46, borderRadius: 10, border: 'none', background: 'var(--primary)', color: 'var(--primary-foreground)', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}
          >
            Done
          </button>
        </aside>

        <main style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <Views
            q={q}
            presetId={preset?.id ?? null}
            onView={patch => { setPreset(null); update(patch) }}
          />

          {special ? (
            <section aria-label={special} style={{ paddingTop: 4, minWidth: 0 }}>
              {special === 'robs' && (
                <>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>{editButton}</div>
                  <div role="note" style={{
                    display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, padding: '10px 14px', borderRadius: 10,
                    fontSize: 13, fontWeight: 600, color: 'var(--foreground)',
                    background: 'color-mix(in oklch, var(--warn) 12%, transparent)',
                    border: '1px solid color-mix(in oklch, var(--warn) 45%, transparent)',
                  }}>
                    <TriangleAlert size={16} style={{ flex: 'none', color: 'var(--warn)' }} />
                    Robs in the past 2 days are not displayed on this leaderboard.
                  </div>
                  <RobsPanel {...dayRange(q)} />
                </>
              )}
              {special === 'speed' && (
                <SpeedPanel
                  thread={speedThread?.name ?? 'main'}
                  kind={q.measure === 'splitSpeed' ? 'splitSpeed' : 'speed'}
                  onKind={k => update({ measure: k === 'speed' ? 'getSpeed' : 'splitSpeed' })}
                  from={requestBody(q).from}
                  to={requestBody(q).to}
                  viewer={viewer ? { uuid: viewer.uuid, moderator: viewer.staff, restricted: viewer.restricted } : null}
                  header={editButton}
                />
              )}
              {(special === 'best' || special === 'ratios') && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                  <Segmented
                    value={q.measure}
                    options={special === 'best' ? BEST_GRAINS : RATIO_KINDS}
                    onChange={measure => update({ measure })}
                  />
                  {editButton}
                </div>
              )}
              {special === 'best' && (
                <BestDaysBoard
                  grain={BEST_GRAINS.find(g => g.value === q.measure)?.grain ?? 'day'}
                  threads={q.threads}
                  skipThreads={q.skipThreads} traits={threadTraits(q)}
                  includeBanned={q.banned}
                  authors={q.authors}
                  exclude={q.exclude}
                  daysCounted={parseNumberRange(q.days) ?? {}}
                  from={requestBody(q).from}
                  to={requestBody(q).to}
                />
              )}
              {q.measure === 'accuracy' && <AccuracyBoard threads={q.threads} skipThreads={q.skipThreads} traits={threadTraits(q)} includeBanned={q.banned} authors={q.authors} exclude={q.exclude} from={requestBody(q).from} to={requestBody(q).to} />}
              {(q.measure === 'doubleShare' || q.measure === 'oddShare') && (
                <RatioBoard
                  kind={q.measure === 'oddShare' ? 'odd' : 'double'}
                  threads={q.threads}
                  skipThreads={q.skipThreads} traits={threadTraits(q)}
                  includeBanned={q.banned}
                  authors={q.authors}
                  exclude={q.exclude}
                  from={requestBody(q).from}
                  to={requestBody(q).to}
                />
              )}
            </section>
          ) : (
          <section aria-label="Result" style={{ paddingTop: 4, display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
            <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <ChartTitle big title={q.view.title || preset?.title || ''} auto={autoTitle} onChange={title => update({ view: { ...q.view, title } })} />
                {preset && <div style={{ marginTop: 4 }}><Owner preset={preset} /></div>}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                {editButton}
                {hasRows && result!.groupBy.length > 0 && <ExportMenu result={result!} threads={threadById} chart={chartRef} />}
                <SaveBar
                  search={queryToSearch(q)}
                  preset={preset}
                  viewer={viewer}
                  title={q.view.title || preset?.title || autoTitle}
                  hasThreads={q.threads.length > 0}
                  onSaved={setPreset}
                />
              </div>
            </header>
            {error && <div style={{ fontSize: 13, color: 'var(--danger)', fontWeight: 700 }}>{error}</div>}
            {result === null || staleShape ? (
              !error && <Skeleton />
            ) : !hasRows ? (
              <p style={{ margin: 0, color: 'var(--muted-foreground)', fontWeight: 700 }}>No matches</p>
            ) : (
              <div style={{ opacity: busy ? 0.5 : 1, transition: 'opacity 120ms', display: 'flex', flexDirection: 'column', gap: 16 }}>
                <ChartTools result={result} frame={chart.frame} kind={chart.kind} view={q.view} onChange={view => edit({ view })} />
                <div ref={chartRef}>
                  <ResultChart result={result} threads={threadById} view={chart.view} frame={chart.frame} kind={chart.kind} me={viewer?.uuid} />
                </div>
                {result.groupBy.length > 0 && !showTable && !listsItself(chart.frame, chart.kind, chart.view) && (
                  <TablePreview result={result} threads={threadById} ranked={ranked} me={viewer?.uuid} />
                )}
                {result.groupBy.length > 0 && chart.kind !== 'table' && (
                  <button
                    onClick={() => setShowTable(v => !v)}
                    aria-expanded={showTable}
                    style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'var(--primary)' }}
                  >
                    {showTable ? 'Hide table' : `Table (${result.rows.length.toLocaleString()} rows)`}
                  </button>
                )}
                {result.groupBy.length > 0 && (showTable || chart.kind === 'table') && <ResultTable result={result} threads={threadById} ranked={ranked} me={viewer?.uuid} />}
                {showLimitNote && (
                  <p style={{ color: 'var(--muted-foreground)', fontSize: 12, margin: 0 }}>
                    First {result.rows.length.toLocaleString()} rows
                  </p>
                )}
              </div>
            )}
          </section>
          )}
        </main>
      </div>
    </div>
  )
}
