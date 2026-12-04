'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { ColumnState } from '@/lib/useColumns'

export type SortDir = 'asc' | 'desc'

interface Item { label: string; onClick: () => void; active?: boolean; checked?: boolean }

function useMenu() {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!at) return
    const close = () => setAt(null)
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !trigger.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    const onScroll = (e: Event) => { if (!box.current?.contains(e.target as Node)) close() }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
    }
  }, [at])

  const openAt = (x?: number, y?: number) => {
    const r = trigger.current?.getBoundingClientRect()
    if (!r) return
    const left = Math.min(x ?? r.left, window.innerWidth - 188)
    setAt({ top: y ?? r.bottom + 4, left: Math.max(8, left) })
  }

  const close = () => setAt(null)
  return { at, box, trigger, openAt, close }
}

function Menu({ at, boxRef, close, items }: { at: { top: number; left: number } | null; boxRef: React.RefObject<HTMLDivElement | null>; close: () => void; items: Item[] }) {
  if (!at) return null
  return (
    <div
      ref={boxRef}
      role="menu"
      style={{
        position: 'fixed', top: at.top, left: at.left, zIndex: 50, minWidth: 170,
        background: 'var(--popover)', color: 'var(--popover-foreground, var(--foreground))',
        border: '1px solid var(--border)', borderRadius: 8, padding: 4,
        boxShadow: '0 8px 24px rgb(0 0 0 / 0.25)', fontSize: 13, textAlign: 'left',
        fontFamily: 'var(--font-sans, inherit)', fontWeight: 400,
      }}
    >
      {items.map(it => (
        <button
          key={it.label}
          type="button"
          role={it.checked == null ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={it.checked}
          onClick={() => { it.onClick(); if (it.checked == null) close() }}
          style={{
            display: 'flex', gap: 8, width: '100%', padding: '7px 10px', border: 'none', borderRadius: 6,
            background: it.active ? 'var(--thread-accent-soft)' : 'transparent',
            color: it.active ? 'var(--thread-accent)' : 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer',
          }}
        >
          {it.checked != null && <span style={{ width: 12, color: 'var(--thread-accent)' }}>{it.checked ? '✓' : ''}</span>}
          {it.label}
        </button>
      ))}
    </div>
  )
}

const BARE: CSSProperties = {
  padding: 0, background: 'none', border: 'none', font: 'inherit', color: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
}

export function ColumnHeader({ label, column, index, count, align = 'left', sort, onSort, onShift, onHide }: {
  label: ReactNode
  column: ColumnState
  index: number
  count: number
  align?: 'left' | 'right'
  sort?: SortDir | null
  onSort?: (dir: SortDir) => void
  onShift: (dir: -1 | 1) => void
  onHide: () => void
}) {
  const { at, box, trigger, openAt, close } = useMenu()
  const items: Item[] = [
    ...(onSort ? [
      { label: 'Sort ascending', onClick: () => onSort('asc'), active: sort === 'asc' },
      { label: 'Sort descending', onClick: () => onSort('desc'), active: sort === 'desc' },
    ] : []),
    ...(index > 0 ? [{ label: 'Move left', onClick: () => onShift(-1) }] : []),
    ...(index < count - 1 ? [{ label: 'Move right', onClick: () => onShift(1) }] : []),
    ...(column.locked ? [] : [{ label: 'Hide', onClick: onHide }]),
  ]
  return (
    <span style={{ textAlign: align }}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={() => (at ? close() : openAt())}
        onContextMenu={e => { e.preventDefault(); openAt(e.clientX, e.clientY) }}
        style={{ ...BARE, color: at || sort ? 'var(--thread-accent)' : 'inherit' }}
      >
        {label}{sort ? (sort === 'asc' ? ' ↑' : ' ↓') : ''}
      </button>
      <Menu at={at} boxRef={box} close={close} items={items} />
    </span>
  )
}

export function ColumnsMenu({ columns, onToggle }: { columns: ColumnState[]; onToggle: (key: string, on: boolean) => void }) {
  const { at, box, trigger, openAt, close } = useMenu()
  const optional = columns.filter(c => !c.locked)
  if (!optional.length) return <span />
  return (
    <span style={{ textAlign: 'right' }}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        aria-label="Columns"
        onClick={() => (at ? close() : openAt())}
        style={{ ...BARE, fontSize: 15, lineHeight: 1, padding: '0 2px', letterSpacing: 1, color: at ? 'var(--thread-accent)' : 'inherit' }}
      >
        ⋯
      </button>
      <Menu at={at} boxRef={box} close={close} items={optional.map(c => ({ label: c.label, checked: c.on, onClick: () => onToggle(c.key, !c.on) }))} />
    </span>
  )
}
