'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  DateRange, ThreadFilter, UserFilter, fieldBox, loadCounters, parseNumberRange, useDebounced,
} from '@/components/filters/fields'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import ExportMenu from './ExportMenu'
import SaveBar, { SavedList } from './SaveBar'
import type { SavedPreset, Viewer } from './presets'
import { RELATIVE, type Rel } from './relative'
import Display, { ChartTitle } from './Display'
import { ResultChart, ResultTable, useChart } from './QueryCharts'
import { DEFAULT_VIEW } from './view'
import {
  DIMS, MEASURES, PARTNER_DIMS, QUERY_MEASURES, RANGE_SIZES, ROLL_DIMS, ROLL_SIZES, isEntity, isNumeric, isTimeline,
  type Dim, type Measure, type QueryResult, type QueryThread, type RangeSize, type RollSize, type Sort,
} from './shape'
import {
  LIMITS, PATTERNS, describe, dims, errorFor, invalid, queryFromSearch, queryToSearch, requestBody,
  type Limit, type Q,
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
  { label: 'Gets', q: { measure: 'counts', by: 'counter', split: '', pattern: 'multipleOf', patternArg: '1000', view: DEFAULT_VIEW } },
  { label: 'Palindromes', q: { measure: 'counts', by: 'counter', split: '', pattern: 'palindrome', patternArg: '', view: DEFAULT_VIEW } },
  { label: 'Straights', q: { measure: 'counts', by: 'counter', split: '', pattern: 'straight', patternArg: '', view: DEFAULT_VIEW } },
  { label: 'Nice', q: { measure: 'counts', by: 'counter', split: '', pattern: 'endsWith', patternArg: '69', view: DEFAULT_VIEW } },
  { label: 'Top duos', q: { measure: 'together', by: 'pair', split: '', ...PLAIN } },
  { label: 'Duos over time', q: { measure: 'together', by: 'month', split: 'pair', ...PLAIN } },
  { label: '1M pace', q: { measure: 'rollTime', by: 'month', split: '', roll: 1_000_000, ...PLAIN } },
  { label: 'Mistakes', q: { measure: 'mistakes', by: 'counter', split: '', ...PLAIN } },
  { label: 'Millions', q: { measure: 'counts', by: 'range', split: '', range: 1_000_000, ...PLAIN } },
]

const selectStyle: React.CSSProperties = { ...fieldBox, height: 38, padding: '0 10px', cursor: 'pointer', width: '100%', boxSizing: 'border-box' }
const inputStyle: React.CSSProperties = { ...fieldBox, height: 38, padding: '0 10px', boxSizing: 'border-box', width: '100%', outline: 'none' }
const CARD: React.CSSProperties = {
  background: 'rgb(var(--ink-rgb) / 0.03)', border: '1px solid rgb(var(--ink-rgb) / 0.08)', borderRadius: 12,
}
const HEADING: React.CSSProperties = {
  margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--muted-foreground)',
}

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
  if (q.measure !== 'rollTime' || q.threads.length === 1) return q
  const pick = q.threads[0] ?? fallback
  return pick ? { ...q, threads: [pick] } : q
}

function allowedDim(measure: Measure, d: Dim): boolean {
  if (measure === 'counters' && d === 'counter') return false
  if (measure === 'mistakes' && isNumeric(d)) return false
  if (measure === 'together') return PARTNER_DIMS.includes(d)
  if (measure === 'rollTime') return ROLL_DIMS.includes(d)
  return d !== 'partner' && d !== 'pair'
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ ...CARD, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h3 style={HEADING}>{title}</h3>
      {children}
    </section>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted-foreground)' }}>{label}</span>
      {children}
    </label>
  )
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
        {QUERY_MEASURES(MEASURES).map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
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
  return (
    <Section title="Group">
      <Field label="By">
        <select value={q.by} onChange={e => update({ by: e.target.value as Dim | '', split: e.target.value ? q.split : '' })} style={selectStyle}>
          <option value="">Total</option>
          {allowed.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
        </select>
      </Field>
      {q.by && q.measure !== 'rollTime' && (
        <Field label="Then by">
          <select value={q.split} onChange={e => update({ split: e.target.value as Dim | '' })} style={selectStyle}>
            <option value="">Nothing</option>
            {allowed.filter(d => d.value !== q.by).map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
        </Field>
      )}
      {q.by && (
        <div style={{ display: 'grid', gridTemplateColumns: entityFirst || dims(q).includes('range') ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: 8 }}>
          <Field label="Sort">
            <select value={q.sort} onChange={e => update({ sort: e.target.value as Sort })} style={selectStyle}>
              {sortOptions(q.by).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          {entityFirst && (
            <Field label="Show">
              <select value={q.limit} onChange={e => update({ limit: Number(e.target.value) as Limit })} style={selectStyle}>
                {LIMITS.map(n => <option key={n} value={n}>Top {n}</option>)}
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

function FilterSection({ q, update, filterThreads, authors, setAuthors, excluded, setExcluded }: {
  q: Q
  update: (patch: Partial<Q>) => void
  filterThreads: { uuid: string; name: string; title: string }[]
  authors: CounterInfo[]
  setAuthors: (cs: CounterInfo[]) => void
  excluded: CounterInfo[]
  setExcluded: (cs: CounterInfo[]) => void
}) {
  const numbered = q.measure !== 'mistakes' && q.measure !== 'together' && q.measure !== 'rollTime'
  const pattern = PATTERNS.find(p => p.value === q.pattern)!
  const badRange = parseNumberRange(q.num) === null
  return (
    <Section title="Filter">
      <div><ThreadFilter threads={filterThreads} selected={q.threads} onChange={t => update({ threads: t })} /></div>
      <div><UserFilter selected={authors} onChange={cs => { setAuthors(cs); update({ authors: cs.map(c => c.uuid) }) }} /></div>
      <div>
        <UserFilter
          placeholder="Exclude counters"
          selected={excluded}
          onChange={cs => { setExcluded(cs); update({ exclude: cs.map(c => c.uuid) }) }}
        />
      </div>
      <Field label="When">
        <select value={q.rel} onChange={e => update({ rel: e.target.value as Rel })} style={{ ...selectStyle, fontWeight: q.rel ? 700 : 500 }}>
          {RELATIVE.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </Field>
      {q.rel === 'custom' && <DateRange from={q.from} to={q.to} onChange={(from, to) => update({ from, to })} />}
      {numbered && (
        <Field label="Numbers">
          <input
            value={q.num}
            onChange={e => update({ num: e.target.value })}
            placeholder="All, or 1000-1999"
            aria-invalid={badRange}
            inputMode="numeric"
            style={{ ...inputStyle, fontFamily: 'var(--font-mono)', borderColor: badRange ? 'var(--danger)' : fieldBox.borderColor }}
          />
        </Field>
      )}
      {numbered && (
        <div style={{ display: 'grid', gridTemplateColumns: pattern.arg !== undefined ? 'minmax(0, 1fr) 96px' : 'minmax(0, 1fr)', gap: 8 }}>
          <select
            aria-label="Number pattern"
            value={q.pattern}
            onChange={e => {
              const next = PATTERNS.find(p => p.value === e.target.value)!
              update({ pattern: next.value, patternArg: next.arg ?? '' })
            }}
            style={selectStyle}
          >
            {PATTERNS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          {pattern.arg !== undefined && (
            <input
              value={q.patternArg}
              onChange={e => update({ patternArg: e.target.value.replace(/\D/g, '') })}
              aria-label={pattern.label}
              inputMode="numeric"
              style={{ ...inputStyle, fontFamily: 'var(--font-mono)' }}
            />
          )}
        </div>
      )}
    </Section>
  )
}

function Examples({ q, apply }: { q: Q; apply: (patch: Partial<Q>) => void }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {PRESETS.map(p => {
        const active = Object.entries(p.q).every(([k, v]) => JSON.stringify(q[k as keyof Q]) === JSON.stringify(v))
        return (
          <button
            key={p.label}
            onClick={() => apply(p.q)}
            style={{
              textAlign: 'left', padding: '9px 10px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 14,
              fontWeight: active ? 800 : 600,
              background: active ? 'color-mix(in oklch, var(--primary) 14%, transparent)' : 'transparent',
              color: active ? 'var(--primary)' : 'var(--foreground)',
            }}
          >
            {p.label}
          </button>
        )
      })}
    </div>
  )
}

type PanelTab = 'build' | 'examples' | 'saved'
const PANEL_TABS: { value: PanelTab; label: string }[] = [
  { value: 'build', label: 'Build' },
  { value: 'examples', label: 'Examples' },
  { value: 'saved', label: 'Saved' },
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
    const path = preset?.path ?? window.location.pathname
    const keep = search && !(preset && search === preset.search)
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
        setError(e.message ?? 'Query failed')
        setSettled(key)
      })
    return () => ctrl.abort()
  }, [key])

  const update = useCallback(
    (patch: Partial<Q>) => setQ(prev => withRollThread({ ...prev, ...patch }, defaultThread)),
    [defaultThread],
  )
  const busy = ready && settled !== key
  const showLimitNote = result?.truncated && result.groupBy.length > 0 && isTimeline(result.groupBy[0])

  const [panelTab, setPanelTab] = useState<PanelTab>('build')
  const [sheet, setSheet] = useState(false)
  const [showTable, setShowTable] = useState(false)
  const chart = useChart(result ?? EMPTY_RESULT, q.view)
  const hasRows = !!result && result.rows.length > 0

  return (
    <div style={{ maxWidth: 1280, margin: '0 auto', padding: '24px 16px 80px', boxSizing: 'border-box' }}>
      <style>{LAYOUT_CSS}</style>
      <div className="qw">
        <div className={`qw-scrim${sheet ? ' open' : ''}`} onClick={() => setSheet(false)} />
        <aside aria-label="Query controls" className={`qw-panel${sheet ? ' open' : ''}`}>
          <PanelTabs tab={panelTab} onTab={setPanelTab} />
          {panelTab === 'build' && (
            <>
              <CountSection q={q} update={update} />
              <GroupSection q={q} update={update} />
              <FilterSection
                q={q}
                update={update}
                filterThreads={filterThreads}
                authors={authors}
                setAuthors={setAuthors}
                excluded={excluded}
                setExcluded={setExcluded}
              />
              {hasRows && (
                <Section title="Show as">
                  <Display result={result!} frame={chart.frame} kind={chart.kind} view={q.view} onChange={view => update({ view })} />
                </Section>
              )}
            </>
          )}
          {panelTab === 'examples' && <Examples q={q} apply={patch => { update(patch); setSheet(false) }} />}
          {panelTab === 'saved' && <SavedList viewer={viewer} current={preset?.id ?? null} />}
          <button
            className="qw-done"
            onClick={() => setSheet(false)}
            style={{ height: 46, borderRadius: 10, border: 'none', background: 'var(--primary)', color: 'var(--primary-foreground)', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}
          >
            Done
          </button>
        </aside>

        <main style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          <button
            className="qw-summary"
            onClick={() => setSheet(true)}
            style={{
              ...CARD, alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 14px', cursor: 'pointer',
              color: 'var(--foreground)', textAlign: 'left', minHeight: 52,
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 800, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{describe(q)}</span>
            <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--primary)', flexShrink: 0 }}>Edit</span>
          </button>

          <section aria-label="Result" style={{ ...CARD, padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
            <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                <ChartTitle big title={q.view.title || preset?.title || ''} auto={describe(q)} onChange={title => update({ view: { ...q.view, title } })} />
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                {hasRows && result!.groupBy.length > 0 && <ExportMenu result={result!} threads={threadById} chart={chartRef} />}
                <SaveBar
                  search={queryToSearch(q)}
                  preset={preset}
                  viewer={viewer}
                  suggestedTitle={q.view.title || describe(q)}
                  hasThreads={q.threads.length > 0}
                  onSaved={setPreset}
                />
              </div>
            </header>
            {error && <div style={{ fontSize: 13, color: 'var(--danger)', fontWeight: 700 }}>{error}</div>}
            {result === null ? (
              !error && <Skeleton />
            ) : !hasRows ? (
              <p style={{ margin: 0, color: 'var(--muted-foreground)', fontWeight: 700 }}>No matches</p>
            ) : (
              <div style={{ opacity: busy ? 0.5 : 1, transition: 'opacity 120ms', display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div ref={chartRef}>
                  <ResultChart result={result} threads={threadById} view={q.view} frame={chart.frame} kind={chart.kind} />
                </div>
                {result.groupBy.length > 0 && chart.kind !== 'table' && (
                  <button
                    onClick={() => setShowTable(v => !v)}
                    aria-expanded={showTable}
                    style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 14, fontWeight: 700, color: 'var(--primary)' }}
                  >
                    {showTable ? 'Hide table' : `Table · ${result.rows.length.toLocaleString()} rows`}
                  </button>
                )}
                {result.groupBy.length > 0 && (showTable || chart.kind === 'table') && <ResultTable result={result} threads={threadById} />}
                {showLimitNote && (
                  <p style={{ color: 'var(--muted-foreground)', fontSize: 12, margin: 0 }}>
                    First {result.rows.length.toLocaleString()} rows
                  </p>
                )}
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  )
}
