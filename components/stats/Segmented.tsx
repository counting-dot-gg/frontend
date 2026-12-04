'use client'

export default function Segmented<T extends string | boolean>({ value, options, onChange, stretch = false, compact = false }: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  stretch?: boolean
  compact?: boolean
}) {
  return (
    <div
      role="radiogroup"
      style={{ display: stretch ? 'flex' : 'inline-flex', padding: compact ? 2 : 3, borderRadius: compact ? 8 : 9, background: 'rgb(var(--ink-rgb) / 0.07)' }}
    >
      {options.map(o => {
        const on = o.value === value
        return (
          <button
            key={o.label}
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            style={{
              flex: stretch ? 1 : undefined, height: compact ? 22 : 28, padding: compact || stretch ? '0 8px' : '0 14px', border: 'none', borderRadius: compact ? 6 : 7, cursor: 'pointer',
              fontSize: compact ? 12 : 13, fontWeight: on ? 800 : 600, whiteSpace: 'nowrap',
              background: on ? 'var(--background)' : 'transparent',
              color: on ? 'var(--foreground)' : 'var(--muted-foreground)',
              boxShadow: on ? '0 1px 3px rgb(var(--shadow-rgb) / 0.25)' : 'none',
            }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
