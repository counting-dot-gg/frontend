'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { avatarUrl, type CounterInfo } from '@/lib/counterUtils'
import { textHalo, useThemeBackground } from '@/lib/readableColor'
import { dropdown, fieldBox, LOOKUP_DEBOUNCE_MS, useCounterLookup, useDebounced, useOutsideClose } from '@/components/filters/fields'
import { applyClone, fetchGhostProfile, useGhostSearch, type SharedGhost } from '@/lib/ghostPresets'
import { defaultConfig, useGhostStore, type GhostRunner, type GhostSize, type SavedGhostConfig } from '@/lib/ghostConfig'

type RunnerChange = Partial<GhostRunner>

type BuiltIn = { key: string; name: string; change: (size: GhostSize, index: 0 | 1) => RunnerChange }

type Option =
  | { kind: 'saved'; id: string; saved: SavedGhostConfig }
  | { kind: 'shared'; id: string; ghost: SharedGhost }
  | { kind: 'builtin'; id: string; preset: BuiltIn }
  | { kind: 'counter'; id: string; counter: CounterInfo }

const BUILT_INS: BuiltIn[] = [
  { key: 'default', name: 'Default', change: (size, index) => ({ ...defaultConfig(size).runners[index] }) },
  { key: 'zone', name: 'In the zone', change: () => ({ mode: 'natural', jitterFasterPercent: 5, jitterSlowerPercent: 5 }) },
  { key: 'metronome', name: 'Metronome', change: () => ({ mode: 'strict', jitterFasterPercent: 2, jitterSlowerPercent: 2 }) },
  { key: 'patient', name: 'Patient', change: () => ({ mode: 'patient' }) },
  { key: 'sloppy', name: 'Sloppy', change: () => ({ mode: 'natural', jitterFasterPercent: 22, jitterSlowerPercent: 30 }) },
]

function invert(color: string): string {
  const hex = color.replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(hex)) return 'var(--danger)'
  return `#${(0xffffff - parseInt(hex, 16)).toString(16).padStart(6, '0')}`
}

function summary(runner: GhostRunner): string {
  const jitter = runner.jitterFasterPercent === runner.jitterSlowerPercent
    ? `±${runner.jitterSlowerPercent}%`
    : `−${runner.jitterFasterPercent}/+${runner.jitterSlowerPercent}%`
  return `${runner.selfReplyMs}ms ${jitter}`
}

const groupLabel: React.CSSProperties = {
  padding: '6px 10px 2px', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.04em',
  textTransform: 'uppercase', color: 'var(--muted-foreground)',
}

const optionRow = (active: boolean): React.CSSProperties => ({
  padding: '6px 10px', cursor: 'pointer', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: 8,
  background: active ? 'rgb(var(--ink-rgb) / 0.08)' : 'transparent',
})

const aside: React.CSSProperties = {
  marginLeft: 'auto', color: 'var(--muted-foreground)', fontSize: '0.7rem', fontFamily: 'var(--font-mono)', whiteSpace: 'nowrap',
}

function EvilLabel({ counter }: { counter: CounterInfo }) {
  const bg = useThemeBackground()
  const color = invert(counter.color)
  const avatar = avatarUrl(counter, 32)
  return (
    <>
      {avatar
        /* eslint-disable-next-line @next/next/no-img-element */
        ? <img src={avatar} alt="" width={16} height={16} style={{ borderRadius: '50%', flexShrink: 0, filter: 'invert(1)' }} />
        : <span style={{ width: 16, height: 16, borderRadius: '50%', background: color, flexShrink: 0 }} />}
      <span style={{ color, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textShadow: textHalo(color, bg) }}>
        evil {counter.name || counter.username}
      </span>
    </>
  )
}

export default function GhostPresetPicker({ size, index, runner, threadName, onApply }: {
  size: GhostSize
  index: 0 | 1
  runner: GhostRunner
  threadName: string
  onApply: (change: RunnerChange) => void
}) {
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const close = useCallback(() => setOpen(false), [])
  useOutsideClose(box, open, close)

  const counters = useCounterLookup(query)
  const { saved } = useGhostStore()
  const term = query.trim().toLowerCase()
  const shared = useGhostSearch(useDebounced(query.trim(), LOOKUP_DEBOUNCE_MS), open)
  const options = useMemo<Option[]>(() => [
    ...saved.filter(c => !term || c.name.toLowerCase().includes(term)).map(c => ({ kind: 'saved' as const, id: `s-${c.name}`, saved: c })),
    ...shared.mine.map(g => ({ kind: 'shared' as const, id: `g-${g.id}`, ghost: g })),
    ...BUILT_INS.filter(p => !term || p.name.toLowerCase().includes(term)).map(p => ({ kind: 'builtin' as const, id: `b-${p.key}`, preset: p })),
    ...shared.others.map(g => ({ kind: 'shared' as const, id: `g-${g.id}`, ghost: g })),
    ...counters.slice(0, 8).map(c => ({ kind: 'counter' as const, id: `c-${c.uuid}`, counter: c })),
  ], [term, counters, saved, shared])
  const mine = options.filter(o => o.kind === 'saved')
  const yours = options.filter(o => o.kind === 'shared' && o.ghost.mine)
  const builtIns = options.filter(o => o.kind === 'builtin')
  const theirs = options.filter(o => o.kind === 'shared' && !o.ghost.mine)
  const people = options.filter(o => o.kind === 'counter')
  const current = Math.min(active, options.length - 1)

  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLElement>(`[data-index="${current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current, open])

  const pick = async (option: Option) => {
    setOpen(false)
    setQuery('')
    setActive(-1)
    setFailed(null)
    if (option.kind === 'saved') {
      onApply({ ghostId: undefined, ...option.saved.config.runners[index] })
      return
    }
    if (option.kind === 'shared') {
      const { ghost } = option
      onApply({ ...ghost.runner, name: ghost.name, ghostId: ghost.mine ? ghost.id : undefined })
      return
    }
    if (option.kind === 'builtin') {
      onApply(option.preset.change(size, index))
      return
    }
    setBusy(true)
    const result = await fetchGhostProfile(option.counter.username, threadName, size)
    setBusy(false)
    if ('error' in result) {
      setFailed(result.error)
      return
    }
    applyClone(size, index, result.profile)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const last = options.length - 1
    const chosen = options[current] ?? (query.trim() ? options[0] : undefined)
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(open ? Math.min(last, current + 1) : 0) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(0, current - 1)) }
    else if (e.key === 'Home' && open) { e.preventDefault(); setActive(0) }
    else if (e.key === 'End' && open) { e.preventDefault(); setActive(last) }
    else if (e.key === 'Enter' && open && chosen) { e.preventDefault(); void pick(chosen) }
    else if (e.key === 'Escape') { if (open) { e.preventDefault(); setOpen(false) } else setQuery('') }
  }

  const row = (option: Option) => {
    const i = options.indexOf(option)
    return (
      <div
        key={option.id}
        id={`${listId}-${option.id}`}
        role="option"
        aria-selected={i === current}
        data-index={i}
        onMouseDown={e => { e.preventDefault(); void pick(option) }}
        onMouseEnter={() => setActive(i)}
        style={optionRow(i === current)}
      >
        {option.kind === 'saved' ? (
          <>
            <span style={{ width: 10, height: 10, borderRadius: 3, flexShrink: 0, background: option.saved.config.runners[index].color }} />
            <span style={{ color: 'var(--foreground)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{option.saved.name}</span>
            <span style={aside}>{summary(option.saved.config.runners[index])}</span>
          </>
        ) : option.kind === 'shared' ? (
          <>
            <span style={{ width: 10, height: 10, borderRadius: '50%', flexShrink: 0, background: option.ghost.runner.color ?? runner.color }} />
            <span style={{ color: 'var(--foreground)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{option.ghost.name}</span>
            <span style={aside}>{option.ghost.mine ? summary({ ...runner, ...option.ghost.runner }) : option.ghost.ownerName}</span>
          </>
        ) : option.kind === 'builtin' ? (
          <>
            <span style={{ width: 10, height: 10, borderRadius: 3, flexShrink: 0, background: runner.color }} />
            <span style={{ color: 'var(--foreground)', fontWeight: 600 }}>{option.preset.name}</span>
            <span style={aside}>{summary({ ...runner, ...option.preset.change(size, index) })}</span>
          </>
        ) : (
          <>
            <EvilLabel counter={option.counter} />
            <span style={aside}>{option.counter.username}</span>
          </>
        )}
      </div>
    )
  }

  return (
    <div ref={box} style={{ position: 'relative', flex: '1 1 180px', minWidth: 0 }}>
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[current] ? `${listId}-${options[current].id}` : undefined}
        aria-busy={busy}
        aria-invalid={failed !== null}
        aria-errormessage={failed ? `${listId}-error` : undefined}
        aria-label={`Preset for ${runner.name}`}
        value={query}
        placeholder={busy ? 'Loading…' : 'Load a preset or counter'}
        disabled={busy}
        onChange={e => { setQuery(e.target.value); setOpen(true); setActive(-1); setFailed(null) }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        style={{
          ...fieldBox, width: '100%', height: 32, boxSizing: 'border-box', padding: '0 10px', borderStyle: 'dashed', borderRadius: 8,
          ...(failed ? { borderColor: 'var(--danger)' } : {}),
          opacity: busy ? 0.6 : 1,
        }}
      />
      {open && (
        <div ref={list} id={listId} role="listbox" aria-label="Presets" style={dropdown}>
          {mine.length > 0 && (
            <div role="group" aria-labelledby={`${listId}-saved`}>
              <div id={`${listId}-saved`} role="presentation" style={groupLabel}>Saved</div>
              {mine.map(row)}
            </div>
          )}
          {yours.length > 0 && (
            <div role="group" aria-labelledby={`${listId}-yours`}>
              <div id={`${listId}-yours`} role="presentation" style={groupLabel}>Your ghosts</div>
              {yours.map(row)}
            </div>
          )}
          {builtIns.length > 0 && (
            <div role="group" aria-labelledby={`${listId}-presets`}>
              <div id={`${listId}-presets`} role="presentation" style={groupLabel}>Presets</div>
              {builtIns.map(row)}
            </div>
          )}
          {theirs.length > 0 && (
            <div role="group" aria-labelledby={`${listId}-shared`}>
              <div id={`${listId}-shared`} role="presentation" style={groupLabel}>Ghosts</div>
              {theirs.map(row)}
            </div>
          )}
          {people.length > 0 && (
            <div role="group" aria-labelledby={`${listId}-counters`}>
              <div id={`${listId}-counters`} role="presentation" style={groupLabel}>Counters</div>
              {people.map(row)}
            </div>
          )}
          {options.length === 0 && <div style={{ ...optionRow(false), cursor: 'default', color: 'var(--muted-foreground)' }}>No matches</div>}
        </div>
      )}
      {failed && <div id={`${listId}-error`} role="alert" style={{ marginTop: 4, fontSize: 12, color: 'var(--danger)' }}>{failed}</div>}
    </div>
  )
}
