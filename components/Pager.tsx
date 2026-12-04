'use client'

import { useState } from 'react'

function pageWindow(page: number, pages: number, radius: number): number[] {
  const set = new Set([1, pages])
  for (let p = page - radius; p <= page + radius; p++) {
    if (p >= 1 && p <= pages) set.add(p)
  }
  return [...set].sort((a, b) => a - b)
}

function buttonStyle(active: boolean, disabled = false): React.CSSProperties {
  return {
    minWidth: 34, height: 34, padding: '0 8px', borderRadius: 8, fontSize: 13, fontWeight: 700,
    border: '1px solid ' + (active ? 'var(--primary)' : 'rgb(var(--ink-rgb) / 0.15)'),
    background: active ? 'var(--primary)' : 'transparent',
    color: active ? 'var(--primary-foreground)' : 'var(--foreground)',
    cursor: active || disabled ? 'default' : 'pointer',
    opacity: disabled ? 0.35 : 1,
    fontVariantNumeric: 'tabular-nums',
  }
}

function GapJump({ min, max, onGo }: { min: number; max: number; onGo: (p: number) => void }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')

  if (!editing) {
    return (
      <button
        style={{ ...buttonStyle(false), border: '1px dashed rgb(var(--ink-rgb) / 0.2)', color: 'var(--muted-foreground)' }}
        onClick={() => setEditing(true)}
        aria-label={`Pages ${min} to ${max}`}
        title={`${min.toLocaleString()}–${max.toLocaleString()}`}
      >
        …
      </button>
    )
  }

  const submit = () => {
    const n = parseInt(value.replace(/\D/g, ''), 10)
    setEditing(false)
    setValue('')
    if (Number.isFinite(n)) onGo(Math.min(Math.max(n, 1), Number.MAX_SAFE_INTEGER))
  }

  return (
    <input
      autoFocus
      value={value}
      inputMode="numeric"
      placeholder={`${min}–${max}`}
      aria-label="Page number"
      onChange={e => setValue(e.target.value)}
      onBlur={submit}
      onKeyDown={e => {
        if (e.key === 'Enter') submit()
        if (e.key === 'Escape') { setValue(''); setEditing(false) }
      }}
      style={{
        ...buttonStyle(false), width: 92, textAlign: 'center', outline: 'none',
        border: '1px solid var(--primary)', fontWeight: 600,
      }}
    />
  )
}

export default function Pager({
  page,
  pages,
  onGo,
  radius = 2,
}: {
  page: number
  pages: number
  onGo: (p: number) => void
  radius?: number
}) {
  if (pages <= 1) return null
  const go = (p: number) => onGo(Math.min(Math.max(p, 1), pages))
  const list = pageWindow(page, pages, radius)
  return (
    <nav aria-label="Pages" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <button style={buttonStyle(false, page === 1)} disabled={page === 1} onClick={() => go(page - 1)} aria-label="Previous page">‹</button>
      {list.map((p, i) => (
        <span key={p} style={{ display: 'contents' }}>
          {i > 0 && p - list[i - 1] > 1 && <GapJump min={list[i - 1] + 1} max={p - 1} onGo={go} />}
          <button style={buttonStyle(p === page)} aria-current={p === page ? 'page' : undefined} onClick={() => p !== page && go(p)}>
            {p.toLocaleString()}
          </button>
        </span>
      ))}
      <button style={buttonStyle(false, page === pages)} disabled={page === pages} onClick={() => go(page + 1)} aria-label="Next page">›</button>
    </nav>
  )
}
