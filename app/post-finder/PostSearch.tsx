'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Pager from '@/components/Pager'
import { API } from '@/lib/apiBase'
import { avatarUrl, displayName } from '@/lib/counterUtils'
import { FoundList, parseFound, type FoundPost, type Highlight, type MatchMode, type SearchPayload } from './results'
import { PANEL, type FinderCounter, type FinderThread } from './types'

const ACCENT = 'var(--primary)'
const PER_PAGE_OPTIONS = [25, 50, 100] as const
type PerPage = (typeof PER_PAGE_OPTIONS)[number]
type Sort = 'newest' | 'oldest'
const TEXT_DEBOUNCE_MS = 350
const LOOKUP_DEBOUNCE_MS = 200

type RawMatch = 'exact' | 'contains'

const RAW_MATCHES: { value: RawMatch; label: string }[] = [
  { value: 'exact', label: 'Exact' },
  { value: 'contains', label: 'Contains' },
]

const MATCHES: { value: MatchMode; label: string }[] = [
  { value: 'contains', label: 'Contains' },
  { value: 'word', label: 'Word' },
  { value: 'exact', label: 'Exact' },
]

export type Kind = 'comment' | 'number' | 'rawCount'

const KINDS: { value: Kind; label: string; noun: [string, string] }[] = [
  { value: 'number', label: 'Count number', noun: ['count', 'counts'] },
  { value: 'rawCount', label: 'Raw count', noun: ['count', 'counts'] },
  { value: 'comment', label: 'Comment', noun: ['comment', 'comments'] },
]

interface Filters {
  kind: Kind
  num: string
  raw: string
  rawMatch: RawMatch
  rawCase: boolean
  q: string
  match: MatchMode
  caseSensitive: boolean
  threads: string[]
  authors: string[]
  from: string
  to: string
  sort: Sort
  perPage: PerPage
}

const EMPTY: Filters = {
  kind: 'number', num: '', raw: '', rawMatch: 'exact', rawCase: false,
  q: '', match: 'contains', caseSensitive: false, threads: [], authors: [],
  from: '', to: '', sort: 'newest', perPage: 25,
}

function kindParam(v: string | null): Kind {
  return v === 'comment' || v === 'rawCount' ? v : 'number'
}

export function parseNumberRange(input: string): { min?: number; max?: number } | null {
  const s = input.replace(/[,\s_]/g, '')
  if (!s) return {}
  const exact = /^\d+$/.exec(s)
  if (exact) return { min: Number(s), max: Number(s) }
  const range = /^(\d*)[-–—](\d*)$/.exec(s)
  if (!range || (!range[1] && !range[2])) return null
  const min = range[1] ? Number(range[1]) : undefined
  const max = range[2] ? Number(range[2]) : undefined
  return min !== undefined && max !== undefined && min > max ? { min: max, max: min } : { min, max }
}

function searchable(f: Filters): boolean {
  if (f.kind === 'rawCount') return f.raw.trim() !== ''
  if (f.kind === 'number') return parseNumberRange(f.num) !== null
  return true
}

function listParam(v: string | null): string[] {
  return v ? v.split(',').filter(Boolean) : []
}

function isDate(v: string | null): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v)
}

export function filtersFromQuery(search: string): { filters: Filters; page: number } {
  const p = new URLSearchParams(search)
  const match = p.get('match')
  const per = Number(p.get('per'))
  const page = parseInt(p.get('p') ?? '1', 10)
  return {
    filters: {
      kind: kindParam(p.get('mode')),
      num: p.get('n') ?? '',
      raw: p.get('raw') ?? '',
      rawMatch: p.get('rm') === 'contains' ? 'contains' : 'exact',
      rawCase: p.get('rcs') === '1',
      q: p.get('q') ?? '',
      match: match === 'word' || match === 'exact' ? match : 'contains',
      caseSensitive: p.get('cs') === '1',
      threads: listParam(p.get('t')),
      authors: listParam(p.get('u')),
      from: isDate(p.get('from')) ? p.get('from')! : '',
      to: isDate(p.get('to')) ? p.get('to')! : '',
      sort: p.get('sort') === 'oldest' ? 'oldest' : 'newest',
      perPage: (PER_PAGE_OPTIONS as readonly number[]).includes(per) ? (per as PerPage) : 25,
    },
    page: Number.isFinite(page) && page > 0 ? page : 1,
  }
}

function filtersToQuery(f: Filters, page: number): string {
  const p = new URLSearchParams()
  if (f.kind !== 'number') p.set('mode', f.kind)
  if (f.num) p.set('n', f.num)
  if (f.raw) p.set('raw', f.raw)
  if (f.rawMatch !== 'exact') p.set('rm', f.rawMatch)
  if (f.rawCase) p.set('rcs', '1')
  if (f.q) p.set('q', f.q)
  if (f.match !== 'contains') p.set('match', f.match)
  if (f.caseSensitive) p.set('cs', '1')
  if (f.threads.length) p.set('t', f.threads.join(','))
  if (f.authors.length) p.set('u', f.authors.join(','))
  if (f.from) p.set('from', f.from)
  if (f.to) p.set('to', f.to)
  if (f.sort !== 'newest') p.set('sort', f.sort)
  if (f.perPage !== 25) p.set('per', String(f.perPage))
  if (page > 1) p.set('p', String(page))
  return p.toString()
}

function localDayStart(date: string, addDays = 0): number | undefined {
  if (!date) return undefined
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d + addDays).getTime()
}

function requestBody(f: Filters, page: number, withTotal: boolean) {
  const range = parseNumberRange(f.num) ?? {}
  return {
    kind: f.kind,
    min: range.min,
    max: range.max,
    raw: f.raw.trim(),
    rawMatch: f.rawMatch,
    rawCaseSensitive: f.rawCase,
    q: f.q.trim(),
    match: f.match,
    caseSensitive: f.caseSensitive,
    threads: f.threads,
    authors: f.authors,
    from: localDayStart(f.from),
    to: localDayStart(f.to, 1),
    sort: f.sort,
    perPage: f.perPage,
    page,
    withTotal,
  }
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

const fieldBox: React.CSSProperties = {
  background: 'rgb(var(--ink-rgb) / 0.05)', border: '1px solid rgb(var(--ink-rgb) / 0.12)',
  borderRadius: 7, color: 'var(--foreground)', fontSize: '0.82rem',
}

const dropdown: React.CSSProperties = {
  position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 50,
  background: 'var(--surface-raised)', border: '1px solid rgb(var(--ink-rgb) / 0.12)',
  borderRadius: 8, maxHeight: 260, overflowY: 'auto',
  boxShadow: '0 8px 24px rgb(var(--shadow-rgb) / 0.5)',
}

function Chip({ children, color, onRemove }: { children: React.ReactNode; color?: string; onRemove: () => void }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 4px 2px 8px', borderRadius: 999,
      background: 'rgb(var(--ink-rgb) / 0.08)', fontSize: '0.76rem', fontWeight: 600,
      color: color ?? 'var(--foreground)', maxWidth: '100%',
    }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {children}
      </span>
      <button
        onClick={onRemove}
        aria-label="Remove"
        style={{
          border: 'none', background: 'none', color: 'var(--muted-foreground)', cursor: 'pointer',
          fontSize: 11, lineHeight: 1, padding: '2px 4px',
        }}
      >
        ✕
      </button>
    </span>
  )
}

function useOutsideClose(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [ref, open, close])
}

function TagPicker<T>({
  placeholder,
  chips,
  options,
  query,
  onQuery,
  onPick,
  renderOption,
  optionKey,
}: {
  placeholder: string
  chips: React.ReactNode
  options: T[]
  query: string
  onQuery: (q: string) => void
  onPick: (o: T) => void
  renderOption: (o: T) => React.ReactNode
  optionKey: (o: T) => string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const close = useCallback(() => setOpen(false), [])
  useOutsideClose(box, open, close)

  const pick = (o: T) => {
    onPick(o)
    onQuery('')
    setActive(0)
  }

  return (
    <div ref={box} style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
      <div style={{
        ...fieldBox, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center',
        padding: '4px 6px', minHeight: 36, boxSizing: 'border-box',
      }}>
        {chips}
        <input
          value={query}
          placeholder={placeholder}
          onChange={e => { onQuery(e.target.value); setOpen(true); setActive(0) }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(options.length - 1, i + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(0, i - 1)) }
            else if (e.key === 'Enter' && options[active]) { e.preventDefault(); pick(options[active]) }
            else if (e.key === 'Escape') setOpen(false)
          }}
          style={{
            flex: '1 1 80px', minWidth: 80, border: 'none', background: 'transparent', outline: 'none',
            color: 'var(--foreground)', fontSize: '0.82rem', padding: '3px 2px',
          }}
        />
      </div>
      {open && options.length > 0 && (
        <div style={dropdown}>
          {options.map((o, i) => (
            <div
              key={optionKey(o)}
              onMouseDown={e => { e.preventDefault(); pick(o) }}
              onMouseEnter={() => setActive(i)}
              style={{
                padding: '6px 10px', cursor: 'pointer', fontSize: '0.8rem',
                display: 'flex', alignItems: 'center', gap: 8,
                background: i === active ? 'rgb(var(--ink-rgb) / 0.08)' : 'transparent',
              }}
            >
              {renderOption(o)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ThreadFilter({ threads, selected, onChange }: {
  threads: FinderThread[]
  selected: string[]
  onChange: (uuids: string[]) => void
}) {
  const [query, setQuery] = useState('')
  const byUuid = useMemo(() => new Map(threads.map(t => [t.uuid, t])), [threads])
  const options = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...threads]
      .filter(t => !selected.includes(t.uuid))
      .filter(t => !q || t.title.toLowerCase().includes(q) || t.name.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [threads, selected, query])

  return (
    <TagPicker
      placeholder={selected.length ? '' : 'All threads'}
      query={query}
      onQuery={setQuery}
      options={options}
      optionKey={t => t.uuid}
      onPick={t => onChange([...selected, t.uuid])}
      renderOption={t => (
        <>
          <span style={{ color: 'var(--foreground)' }}>{t.title}</span>
          <span style={{ color: 'var(--muted-foreground)', fontSize: '0.7rem', fontFamily: 'var(--font-mono)' }}>{t.name}</span>
        </>
      )}
      chips={selected.map(uuid => (
        <Chip key={uuid} onRemove={() => onChange(selected.filter(s => s !== uuid))}>
          {byUuid.get(uuid)?.title ?? uuid.slice(0, 8)}
        </Chip>
      ))}
    />
  )
}

function CounterLabel({ c }: { c: FinderCounter }) {
  const avatar = avatarUrl(c, 32)
  return (
    <>
      {avatar
        ? <img src={avatar} alt="" width={16} height={16} style={{ borderRadius: '50%', flexShrink: 0 }} />
        : <span style={{ width: 16, height: 16, borderRadius: '50%', background: c.color, flexShrink: 0 }} />}
      <span style={{ color: c.color || 'var(--foreground)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayName(c)}</span>
    </>
  )
}

function UserFilter({ selected, onChange }: {
  selected: FinderCounter[]
  onChange: (counters: FinderCounter[]) => void
}) {
  const [query, setQuery] = useState('')
  const [options, setOptions] = useState<FinderCounter[]>([])
  const term = useDebounced(query.trim(), LOOKUP_DEBOUNCE_MS)

  useEffect(() => {
    if (!term) return
    const ctrl = new AbortController()
    fetch(`${API}/api/counter/lookup?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : []))
      .then((rows: FinderCounter[]) => setOptions(rows))
      .catch(() => {})
    return () => ctrl.abort()
  }, [term])

  const shown = term ? options.filter(o => !selected.some(s => s.uuid === o.uuid)) : []

  return (
    <TagPicker
      placeholder={selected.length ? '' : 'All counters'}
      query={query}
      onQuery={setQuery}
      options={shown}
      optionKey={c => c.uuid}
      onPick={c => onChange([...selected, c])}
      renderOption={c => (
        <>
          <CounterLabel c={c} />
          <span style={{ marginLeft: 'auto', color: 'var(--muted-foreground)', fontSize: '0.7rem', fontFamily: 'var(--font-mono)' }}>
            {c.username}
          </span>
        </>
      )}
      chips={selected.map(c => (
        <Chip key={c.uuid} color={c.color} onRemove={() => onChange(selected.filter(s => s.uuid !== c.uuid))}>
          <CounterLabel c={c} />
        </Chip>
      ))}
    />
  )
}

function Segmented<T extends string>({ value, options, onChange }: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" style={{ display: 'inline-flex', ...fieldBox, padding: 2, gap: 2 }}>
      {options.map(o => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            style={{
              padding: '5px 10px', borderRadius: 5, border: 'none', fontSize: '0.78rem',
              fontWeight: active ? 700 : 500, cursor: 'pointer',
              background: active ? ACCENT : 'transparent',
              color: active ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
            }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

function CaseToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      aria-pressed={on}
      onClick={() => onChange(!on)}
      style={{
        ...fieldBox, height: 36, padding: '0 10px', cursor: 'pointer', whiteSpace: 'nowrap',
        display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: on ? 700 : 500,
        borderColor: on ? ACCENT : 'rgb(var(--ink-rgb) / 0.12)',
        background: on ? 'color-mix(in oklch, var(--primary) 16%, transparent)' : fieldBox.background,
        color: on ? ACCENT : 'var(--muted-foreground)',
      }}
    >
      <span aria-hidden style={{
        width: 14, height: 14, borderRadius: 4, boxSizing: 'border-box', display: 'inline-grid', placeItems: 'center',
        border: `1.5px solid ${on ? ACCENT : 'rgb(var(--ink-rgb) / 0.3)'}`,
        background: on ? ACCENT : 'transparent', color: 'var(--primary-foreground)', fontSize: 10, lineHeight: 1,
      }}>
        {on ? '✓' : ''}
      </span>
      Match case
    </button>
  )
}

function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const input = (value: string, label: string, set: (v: string) => void) => (
    <input
      type="date"
      aria-label={label}
      value={value}
      max={label === 'From' ? to || undefined : undefined}
      min={label === 'To' ? from || undefined : undefined}
      onChange={e => set(e.target.value)}
      style={{ ...fieldBox, height: 36, padding: '0 8px', boxSizing: 'border-box', color: value ? 'var(--foreground)' : 'var(--muted-foreground)' }}
    />
  )
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      {input(from, 'From', v => onChange(v, to))}
      <span style={{ color: 'var(--muted-foreground)' }}>–</span>
      {input(to, 'To', v => onChange(from, v))}
    </div>
  )
}

function ResultsSkeleton() {
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      {Array.from({ length: 6 }).map((_, i) => (
        <li key={i} style={{
          height: 52, borderRadius: 8, background: 'rgb(var(--ink-rgb) / 0.04)',
          border: '1px solid rgb(var(--ink-rgb) / 0.05)', opacity: 1 - i * 0.14,
        }} />
      ))}
    </ul>
  )
}

async function loadCounters(uuids: string[]): Promise<FinderCounter[]> {
  if (!uuids.length) return []
  const res = await fetch(`${API}/api/counter/load_counters`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uuid: uuids }),
  })
  if (!res.ok) return []
  const rows: FinderCounter[] = await res.json()
  return uuids.map(u => rows.find(r => r.uuid === u)).filter((r): r is FinderCounter => !!r)
}

function errorFor(status: number): string {
  if (status === 503) return 'Search is unavailable right now.'
  if (status === 429) return 'Too many searches. Try again in a minute.'
  return `Search failed (${status})`
}

function KindTabs({ kind, onChange }: { kind: Kind; onChange: (k: Kind) => void }) {
  return (
    <div role="tablist" style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 14 }}>
      {KINDS.map(k => {
        const active = k.value === kind
        return (
          <button
            key={k.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(k.value)}
            style={{
              padding: '6px 12px', borderRadius: 7, fontSize: '0.8rem', fontWeight: active ? 700 : 500,
              border: `1px solid ${active ? ACCENT : 'rgb(var(--ink-rgb) / 0.12)'}`,
              background: active ? 'color-mix(in oklch, var(--primary) 14%, transparent)' : 'rgb(var(--ink-rgb) / 0.03)',
              color: active ? ACCENT : 'var(--muted-foreground)', cursor: 'pointer',
            }}
          >
            {k.label}
          </button>
        )
      })}
    </div>
  )
}

const textInput: React.CSSProperties = {
  ...fieldBox, flex: '1 1 240px', minWidth: 0, height: 36, boxSizing: 'border-box',
  padding: '0 10px', fontSize: '0.88rem', outline: 'none',
}

function TargetInput({ filters, update }: { filters: Filters; update: (patch: Partial<Filters>) => void }) {
  if (filters.kind === 'number') {
    const invalid = parseNumberRange(filters.num) === null
    return (
      <input
        value={filters.num}
        onChange={e => update({ num: e.target.value })}
        placeholder="All counts"
        aria-label="Count number"
        aria-invalid={invalid}
        inputMode="numeric"
        enterKeyHint="search"
        style={{ ...textInput, fontFamily: 'var(--font-mono)', borderColor: invalid ? 'var(--danger)' : fieldBox.borderColor }}
      />
    )
  }
  if (filters.kind === 'rawCount') {
    return (
      <>
        <input
          value={filters.raw}
          onChange={e => update({ raw: e.target.value })}
          placeholder="e.g. 3E8"
          aria-label="Raw count"
          enterKeyHint="search"
          style={{ ...textInput, fontFamily: 'var(--font-mono)' }}
        />
        <Segmented value={filters.rawMatch} options={RAW_MATCHES} onChange={rawMatch => update({ rawMatch })} />
        <CaseToggle on={filters.rawCase} onChange={rawCase => update({ rawCase })} />
      </>
    )
  }
  return (
    <>
      <input
        value={filters.q}
        onChange={e => update({ q: e.target.value })}
        placeholder="All comments"
        aria-label="Comment text"
        enterKeyHint="search"
        style={textInput}
      />
      <Segmented value={filters.match} options={MATCHES} onChange={match => update({ match })} />
      <CaseToggle on={filters.caseSensitive} onChange={caseSensitive => update({ caseSensitive })} />
    </>
  )
}

export default function PostSearch({ threads, initialQuery }: { threads: FinderThread[]; initialQuery: string }) {
  const initial = useMemo(() => filtersFromQuery(initialQuery), [initialQuery])
  const [filters, setFilters] = useState<Filters>(initial.filters)
  const [page, setPage] = useState(initial.page)
  const [authors, setAuthors] = useState<FinderCounter[]>([])
  const [found, setFound] = useState<FoundPost[] | null>(null)
  const [total, setTotal] = useState<number | null>(null)
  const [settledKey, setSettledKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [searchId, setSearchId] = useState(0)
  const [shownFor, setShownFor] = useState<Highlight | null>(null)
  const resultsTop = useRef<HTMLDivElement>(null)
  const lastFilterKey = useRef<string | null>(null)
  const totalRef = useRef<number | null>(null)
  const effectiveRef = useRef<Filters>(initial.filters)

  const typedKey = useDebounced(JSON.stringify([filters.q, filters.num, filters.raw]), TEXT_DEBOUNCE_MS)
  const effective = useMemo(() => {
    const [q, num, raw]: string[] = JSON.parse(typedKey)
    return { ...filters, q, num, raw }
  }, [filters, typedKey])
  const idle = !searchable(effective)
  const filterKey = JSON.stringify(effective)

  useLayoutEffect(() => {
    effectiveRef.current = effective
  }, [effective])

  useEffect(() => {
    let live = true
    loadCounters(initial.filters.authors).then(cs => { if (live) setAuthors(cs) })
    return () => { live = false }
  }, [initial])

  const update = useCallback((patch: Partial<Filters>) => {
    setFilters(f => ({ ...f, ...patch }))
    setPage(1)
  }, [])

  useEffect(() => {
    const qs = filtersToQuery(effective, page)
    window.history.replaceState(null, '', `${window.location.pathname}?${qs}`)
  }, [effective, page])

  useEffect(() => {
    if (!searchable(effectiveRef.current)) return
    const filtersChanged = lastFilterKey.current !== filterKey
    lastFilterKey.current = filterKey
    const current = effectiveRef.current
    const key = `${filterKey}|${page}`
    const ctrl = new AbortController()
    fetch(`${API}/api/thread/searchPosts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: JSON.stringify(requestBody(current, page, filtersChanged || totalRef.current === null)),
    })
      .then(async res => {
        if (!res.ok) throw new Error(errorFor(res.status))
        const data: SearchPayload = await res.json()
        setError(null)
        setFound(parseFound(data))
        if (typeof data.total === 'number') {
          totalRef.current = data.total
          setTotal(data.total)
        }
        setShownFor(current.kind === 'comment'
          ? { needle: current.q.trim(), match: current.match, caseSensitive: current.caseSensitive }
          : null)
        setSearchId(id => id + 1)
        setSettledKey(key)
      })
      .catch(e => {
        if (ctrl.signal.aborted) return
        setError(e.message ?? 'Search failed')
        setSettledKey(key)
      })
    return () => ctrl.abort()
  }, [filterKey, page])

  const busy = settledKey !== `${filterKey}|${page}`
  const pages = total === null ? 1 : Math.max(1, Math.ceil(total / filters.perPage))

  const goPage = useCallback((p: number) => {
    setPage(p)
    const top = resultsTop.current
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start' })
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft' && page > 1) goPage(page - 1)
      if (e.key === 'ArrowRight' && page < pages) goPage(page + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page, pages, goPage])

  const kept = { kind: filters.kind, sort: filters.sort, perPage: filters.perPage }
  const hasFilters = JSON.stringify({ ...filters, ...kept }) !== JSON.stringify({ ...EMPTY, ...kept })
  const [one, many] = KINDS.find(k => k.value === effective.kind)!.noun

  return (
    <>
      <section style={PANEL}>
      <KindTabs kind={filters.kind} onChange={kind => update({ kind })} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <TargetInput filters={filters} update={update} />
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <ThreadFilter threads={threads} selected={filters.threads} onChange={t => update({ threads: t })} />
        <UserFilter
          selected={authors}
          onChange={cs => { setAuthors(cs); update({ authors: cs.map(c => c.uuid) }) }}
        />
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
        <DateRange from={filters.from} to={filters.to} onChange={(from, to) => update({ from, to })} />
        <div style={{ flex: 1 }} />
        <Segmented<Sort>
          value={filters.sort}
          options={[{ value: 'newest', label: 'Newest' }, { value: 'oldest', label: 'Oldest' }]}
          onChange={sort => update({ sort })}
        />
        <select
          aria-label="Per page"
          value={filters.perPage}
          onChange={e => update({ perPage: Number(e.target.value) as PerPage })}
          style={{ ...fieldBox, height: 36, padding: '0 6px' }}
        >
          {PER_PAGE_OPTIONS.map(n => <option key={n} value={n}>{n} per page</option>)}
        </select>
        {hasFilters && (
          <button
            onClick={() => { setAuthors([]); update({ ...EMPTY, ...kept }) }}
            style={{ ...fieldBox, height: 36, padding: '0 12px', cursor: 'pointer', color: 'var(--muted-foreground)' }}
          >
            Reset
          </button>
        )}
      </div>

      {error && <div style={{ marginTop: 12, fontSize: '0.8rem', color: 'var(--danger)' }}>{error}</div>}
      </section>

      {!idle && <div ref={resultsTop} style={{ scrollMarginTop: 72, marginTop: 24 }}>
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 10, flexWrap: 'wrap', marginBottom: 12, minHeight: 34,
        }}>
          <h2 style={{ fontSize: '0.95rem', fontWeight: 800, margin: 0, fontVariantNumeric: 'tabular-nums' }}>
            {total === null ? '' : total === 0 ? 'No matches' : `${total.toLocaleString()} ${total === 1 ? one : many}`}
          </h2>
          <Pager page={page} pages={pages} onGo={goPage} radius={1} />
        </div>

        {found === null ? (
          !error && <ResultsSkeleton />
        ) : (
          <div style={{ opacity: busy ? 0.5 : 1, transition: 'opacity 120ms' }}>
            <FoundList
              key={searchId}
              found={found}
              threads={threads}
              showThread={filters.threads.length !== 1}
              highlight={shownFor}
            />
          </div>
        )}

        {found && found.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <Pager page={page} pages={pages} onGo={goPage} />
          </div>
        )}
      </div>}
    </>
  )
}
