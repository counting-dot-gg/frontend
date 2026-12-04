'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { API } from '@/lib/apiBase'
import { avatarUrl, displayName, type CounterInfo } from '@/lib/counterUtils'
import { textHalo, useThemeBackground } from '@/lib/readableColor'

export interface FilterThread {
  uuid: string
  name: string
  title: string
}

export const ACCENT = 'var(--primary)'
export const LOOKUP_DEBOUNCE_MS = 200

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

export function listParam(v: string | null): string[] {
  return v ? v.split(',').filter(Boolean) : []
}

export function isDate(v: string | null): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v)
}

export function localDayStart(date: string, addDays = 0): number | undefined {
  if (!date) return undefined
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d + addDays).getTime()
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}

export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

export const fieldBox: React.CSSProperties = {
  background: 'rgb(var(--ink-rgb) / 0.05)', border: '1px solid rgb(var(--ink-rgb) / 0.12)',
  borderRadius: 7, color: 'var(--foreground)', fontSize: '0.82rem',
}

export const dropdown: React.CSSProperties = {
  position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 50,
  background: 'var(--surface-raised)', border: '1px solid rgb(var(--ink-rgb) / 0.12)',
  borderRadius: 8, maxHeight: 260, overflowY: 'auto',
  boxShadow: '0 8px 24px rgb(var(--shadow-rgb) / 0.5)',
}

export function Chip({ children, color, onRemove, excluded = false }: { children: React.ReactNode; color?: string; onRemove?: () => void; excluded?: boolean }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 4px 2px 8px', borderRadius: 999,
      background: excluded ? 'color-mix(in oklch, var(--danger) 14%, transparent)' : 'rgb(var(--ink-rgb) / 0.08)',
      fontSize: '0.76rem', fontWeight: 600, color: color ?? 'var(--foreground)', maxWidth: '100%',
    }}>
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        textDecoration: excluded ? 'line-through' : undefined, textDecorationColor: excluded ? 'var(--danger)' : undefined,
      }}>
        {children}
      </span>
      {onRemove ? (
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
      ) : <span style={{ width: 4 }} />}
    </span>
  )
}

export function useOutsideClose(ref: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [ref, open, close])
}

export function TagPicker<T>({
  placeholder,
  chips,
  options,
  query,
  onQuery,
  onPick,
  renderOption,
  optionKey,
  closeOnPick = false,
  menuStyle,
}: {
  placeholder: string
  chips: React.ReactNode
  options: T[]
  query: string
  onQuery: (q: string) => void
  onPick: (o: T) => void
  renderOption: (o: T) => React.ReactNode
  optionKey: (o: T) => string
  closeOnPick?: boolean
  menuStyle?: React.CSSProperties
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
    if (closeOnPick) setOpen(false)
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
        <div style={{ ...dropdown, ...menuStyle }}>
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

export function ThreadFilter({ threads, selected, onChange, single = false, placeholder = 'All threads', omit = [], excluded = false }: {
  threads: FilterThread[]
  selected: string[]
  onChange: (uuids: string[]) => void
  single?: boolean
  placeholder?: string
  omit?: string[]
  excluded?: boolean
}) {
  const [query, setQuery] = useState('')
  const byUuid = useMemo(() => new Map(threads.map(t => [t.uuid, t])), [threads])
  const options = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...threads]
      .filter(t => !selected.includes(t.uuid) && !omit.includes(t.uuid))
      .filter(t => !q || t.title.toLowerCase().includes(q) || t.name.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [threads, selected, omit, query])

  return (
    <TagPicker
      placeholder={selected.length ? '' : placeholder}
      query={query}
      onQuery={setQuery}
      options={options}
      optionKey={t => t.uuid}
      closeOnPick={single}
      onPick={t => onChange(single ? [t.uuid] : [...selected, t.uuid])}
      renderOption={t => (
        <>
          <span style={{ color: 'var(--foreground)' }}>{t.title}</span>
          <span style={{ color: 'var(--muted-foreground)', fontSize: '0.7rem', fontFamily: 'var(--font-mono)' }}>{t.name}</span>
        </>
      )}
      chips={selected.map(uuid => (
        <Chip key={uuid} excluded={excluded} onRemove={single ? undefined : () => onChange(selected.filter(s => s !== uuid))}>
          {byUuid.get(uuid)?.title ?? uuid.slice(0, 8)}
        </Chip>
      ))}
    />
  )
}

export function CounterLabel({ c }: { c: CounterInfo }) {
  const avatar = avatarUrl(c, 32)
  const bg = useThemeBackground()
  return (
    <>
      {avatar
        ? <img src={avatar} alt="" width={16} height={16} style={{ borderRadius: '50%', flexShrink: 0 }} />
        : <span style={{ width: 16, height: 16, borderRadius: '50%', background: c.color, flexShrink: 0 }} />}
      <span style={{ color: c.color || 'var(--foreground)', overflow: 'hidden', textOverflow: 'ellipsis', textShadow: textHalo(c.color, bg) }}>{displayName(c)}</span>
    </>
  )
}

export function useCounterLookup(query: string): CounterInfo[] {
  const [options, setOptions] = useState<CounterInfo[]>([])
  const term = useDebounced(query.trim(), LOOKUP_DEBOUNCE_MS)

  useEffect(() => {
    if (!term) return
    const ctrl = new AbortController()
    fetch(`${API}/api/counter/lookup?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : []))
      .then((rows: CounterInfo[]) => setOptions(rows))
      .catch(() => {})
    return () => ctrl.abort()
  }, [term])

  return term ? options : []
}

export function UserFilter({ selected, onChange, placeholder = 'All counters', excluded = false }: {
  selected: CounterInfo[]
  onChange: (counters: CounterInfo[]) => void
  placeholder?: string
  excluded?: boolean
}) {
  const [query, setQuery] = useState('')
  const shown = useCounterLookup(query).filter(o => !selected.some(s => s.uuid === o.uuid))

  return (
    <TagPicker
      placeholder={selected.length ? '' : placeholder}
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
        <Chip key={c.uuid} color={c.color} excluded={excluded} onRemove={() => onChange(selected.filter(s => s.uuid !== c.uuid))}>
          <CounterLabel c={c} />
        </Chip>
      ))}
    />
  )
}

export function Segmented<T extends string>({ value, options, onChange }: {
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

export function CaseToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <CheckToggle on={on} onChange={onChange} label="Match case" />
}

export function CheckToggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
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
      {label}
    </button>
  )
}

export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const input = (value: string, label: string, set: (v: string) => void) => (
    <input
      type="date"
      aria-label={label}
      value={value}
      max={label === 'From' ? to || undefined : undefined}
      min={label === 'To' ? from || undefined : undefined}
      onChange={e => set(e.target.value)}
      style={{ ...fieldBox, flex: '1 1 0', minWidth: 0, height: 36, padding: '0 8px', boxSizing: 'border-box', color: value ? 'var(--foreground)' : 'var(--muted-foreground)' }}
    />
  )
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, maxWidth: 320 }}>
      {input(from, 'From', v => onChange(v, to))}
      <span style={{ color: 'var(--muted-foreground)' }}>–</span>
      {input(to, 'To', v => onChange(from, v))}
    </div>
  )
}

export async function loadCounters(uuids: string[]): Promise<CounterInfo[]> {
  if (!uuids.length) return []
  const res = await fetch(`${API}/api/counter/load_counters`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uuid: uuids }),
  })
  if (!res.ok) return []
  const rows: CounterInfo[] = await res.json()
  return uuids.map(u => rows.find(r => r.uuid === u)).filter((r): r is CounterInfo => !!r)
}
