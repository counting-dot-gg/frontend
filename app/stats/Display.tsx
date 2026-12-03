'use client'

import { useState } from 'react'
import type { QueryResult } from './shape'
import { ChartArea, ChartColumn, ChartLine, ChartPie, Grid3x3, Table2, type LucideIcon } from 'lucide-react'
import { iconButton } from './ui'
import { KINDS, allowedKinds, availableOptions, type DrawnKind, type Frame, type View } from './view'

const TOGGLES: { key: 'stack' | 'pct' | 'cum' | 'log' | 'swap'; label: string }[] = [
  { key: 'stack', label: 'Stacked' },
  { key: 'pct', label: 'Share %' },
  { key: 'cum', label: 'Running total' },
  { key: 'log', label: 'Log' },
  { key: 'swap', label: 'Swap axes' },
]

type Charted = Exclude<DrawnKind, 'number'>

const ICONS: Record<Charted, LucideIcon> = {
  bar: ChartColumn, line: ChartLine, area: ChartArea, heatmap: Grid3x3, donut: ChartPie, table: Table2,
}

const TITLE_MAX = 120

const segment = (on: boolean): React.CSSProperties => ({
  ...iconButton(on), display: 'inline-flex', alignItems: 'center', gap: 5, width: 'auto', padding: '0 9px',
  fontSize: 12, fontWeight: on ? 800 : 600, whiteSpace: 'nowrap',
})

const pill = (on: boolean): React.CSSProperties => ({
  height: 28, padding: '0 10px', borderRadius: 999, cursor: 'pointer', fontSize: 12, fontWeight: on ? 800 : 600, whiteSpace: 'nowrap',
  border: `1px solid ${on ? 'var(--primary)' : 'rgb(var(--ink-rgb) / 0.12)'}`,
  background: on ? 'color-mix(in oklch, var(--primary) 16%, transparent)' : 'transparent',
  color: on ? 'var(--primary)' : 'var(--muted-foreground)',
})

export default function ChartTools({ result, frame, kind, view, onChange }: {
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
  const kinds = KINDS.filter((k): k is { value: Charted; label: string } => k.value !== 'auto' && allowed.has(k.value))
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      {kinds.length > 1 && (
        <div role="radiogroup" aria-label="Chart" style={{ display: 'flex', flexWrap: 'wrap', maxWidth: '100%', gap: 2, padding: 2, borderRadius: 9, background: 'rgb(var(--ink-rgb) / 0.05)' }}>
          {kinds.map(k => {
            const Icon = ICONS[k.value]
            return (
              <button key={k.value} role="radio" aria-checked={kind === k.value} onClick={() => set({ kind: k.value })} style={segment(kind === k.value)}>
                <Icon size={15} aria-hidden />
                {k.label}
              </button>
            )
          })}
        </div>
      )}
      {toggles.map(t => (
        <button key={t.key} aria-pressed={view[t.key]} onClick={() => set({ [t.key]: !view[t.key] })} style={pill(view[t.key])}>
          {t.label}
        </button>
      ))}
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
