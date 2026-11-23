'use client'

import { useState } from 'react'
import type { QueryResult } from './shape'
import { KINDS, allowedKinds, availableOptions, type DrawnKind, type Frame, type View } from './view'

const TOGGLES: { key: 'stack' | 'pct' | 'cum' | 'log' | 'swap'; label: string }[] = [
  { key: 'stack', label: 'Stacked' },
  { key: 'pct', label: 'Share %' },
  { key: 'cum', label: 'Running total' },
  { key: 'log', label: 'Log scale' },
  { key: 'swap', label: 'Swap axes' },
]

const TITLE_MAX = 120

const choice = (on: boolean, enabled = true): React.CSSProperties => ({
  height: 32, borderRadius: 8, cursor: enabled ? 'pointer' : 'default', fontSize: 13, fontWeight: on ? 800 : 600,
  border: `1px solid ${on ? 'var(--primary)' : 'rgb(var(--ink-rgb) / 0.12)'}`,
  background: on ? 'color-mix(in oklch, var(--primary) 16%, transparent)' : 'transparent',
  color: on ? 'var(--primary)' : 'var(--foreground)', opacity: enabled ? 1 : 0.35,
})

export default function Display({ result, frame, kind, view, onChange }: {
  result: QueryResult
  frame: Frame | null
  kind: DrawnKind
  view: View
  onChange: (v: View) => void
}) {
  const allowed = allowedKinds(result, frame)
  const options = availableOptions(result, frame, kind)
  const set = (patch: Partial<View>) => onChange({ ...view, ...patch })
  const toggles = TOGGLES.filter(t => options[t.key])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div role="radiogroup" aria-label="Chart" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
        {KINDS.map(k => {
          const enabled = allowed.has(k.value)
          const active = view.kind === k.value || (view.kind !== 'auto' && !allowed.has(view.kind) && k.value === 'auto')
          const label = k.value === 'auto' && view.kind === 'auto' ? `Auto · ${KINDS.find(x => x.value === kind)?.label ?? ''}` : k.label
          return (
            <button
              key={k.value}
              role="radio"
              aria-checked={active}
              disabled={!enabled}
              onClick={() => set({ kind: k.value })}
              style={{ ...choice(active, enabled), gridColumn: k.value === 'auto' ? '1 / -1' : undefined }}
            >
              {label}
            </button>
          )
        })}
      </div>
      {toggles.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {toggles.map(t => (
            <button
              key={t.key}
              aria-pressed={view[t.key]}
              onClick={() => set({ [t.key]: !view[t.key] })}
              style={{ ...choice(view[t.key]), height: 30, padding: '0 11px', borderRadius: 999 }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ChartTitle({ title, auto, onChange, big = false }: {
  title: string
  auto: string
  onChange: (t: string) => void
  big?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const style: React.CSSProperties = {
    fontSize: big ? '1.45rem' : '1.05rem', fontWeight: big ? 900 : 800, letterSpacing: '-0.01em', margin: 0, padding: '2px 0', lineHeight: 1.3,
    color: 'var(--foreground)', background: 'transparent', border: 'none', textAlign: 'left', width: '100%',
  }
  if (editing) {
    const commit = () => { onChange(draft.trim()); setEditing(false) }
    return (
      <input
        autoFocus
        value={draft}
        maxLength={TITLE_MAX}
        placeholder={auto}
        aria-label="Chart title"
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') setEditing(false)
        }}
        style={{ ...style, outline: 'none', borderBottom: '1px dashed rgb(var(--ink-rgb) / 0.3)' }}
      />
    )
  }
  return (
    <button onClick={() => { setDraft(title); setEditing(true) }} style={{ ...style, cursor: 'text' }}>
      {title || auto}
    </button>
  )
}
