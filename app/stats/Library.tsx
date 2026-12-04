'use client'

import { useEffect, useState } from 'react'
import { CounterLabel, fieldBox, useDebounced } from '@/components/filters/fields'
import Segmented from '@/components/stats/Segmented'
import { listPresets, type SavedPreset, type Viewer } from './presets'
import type { Q } from './request'

export interface Example {
  label: string
  q: Partial<Q>
}

type Shelf = 'best' | 'yours' | 'examples'

const LIST_LIMIT = 30
const SEARCH_DEBOUNCE_MS = 200

function Row({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', padding: '5px 8px',
        borderRadius: 6, border: 'none', cursor: 'pointer', fontSize: 13, minWidth: 0, lineHeight: 1.3,
        fontWeight: active ? 800 : 600,
        background: active ? 'color-mix(in oklch, var(--primary) 14%, transparent)' : 'transparent',
        color: active ? 'var(--primary)' : 'var(--foreground)',
      }}
    >
      {children}
    </button>
  )
}

function SavedRow({ preset, active, showOwner, onOpen }: { preset: SavedPreset; active: boolean; showOwner: boolean; onOpen: () => void }) {
  return (
    <Row active={active} onClick={onOpen}>
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{preset.title}</span>
      {showOwner && preset.owner && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: 90, overflow: 'hidden', whiteSpace: 'nowrap', fontSize: 11, fontWeight: 600, flex: 'none' }}>
          <CounterLabel c={preset.owner} />
        </span>
      )}
      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted-foreground)', fontVariantNumeric: 'tabular-nums', flex: 'none' }}>
        ★ {preset.stars.toLocaleString()}
      </span>
    </Row>
  )
}

function useSaved(shelf: Shelf, term: string, viewer: Viewer | null) {
  const key = `${shelf}|${term}|${viewer?.uuid ?? ''}`
  const [state, setState] = useState<{ key: string; presets: SavedPreset[] } | null>(null)
  useEffect(() => {
    if (shelf === 'examples' || (shelf === 'yours' && !viewer)) return
    const ctrl = new AbortController()
    listPresets({
      mine: shelf === 'yours',
      sort: shelf === 'yours' && !term ? 'new' : 'popular',
      q: term || undefined,
      limit: LIST_LIMIT,
    }, ctrl.signal)
      .then(presets => setState({ key, presets }))
      .catch(() => {})
    return () => ctrl.abort()
  }, [key, shelf, term, viewer])
  return state?.key === key ? state.presets : null
}

export default function Library({ examples, isActive, presetId, viewer, onExample, onSaved }: {
  examples: Example[]
  isActive: (patch: Partial<Q>) => boolean
  presetId: number | null
  viewer: Viewer | null
  onExample: (patch: Partial<Q>) => void
  onSaved: (preset: SavedPreset) => void
}) {
  const [shelf, setShelf] = useState<Shelf>('best')
  const [query, setQuery] = useState('')
  const term = useDebounced(query.trim(), SEARCH_DEBOUNCE_MS)
  const saved = useSaved(shelf, term, viewer)
  const needle = query.trim().toLowerCase()
  const shelves: { value: Shelf; label: string }[] = [
    { value: 'best', label: 'Best' },
    ...(viewer ? [{ value: 'yours' as Shelf, label: 'Yours' }] : []),
    { value: 'examples', label: 'Examples' },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <Segmented value={shelf} options={shelves} onChange={setShelf} stretch />
      <input
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Search"
        aria-label="Search the library"
        style={{ ...fieldBox, height: 34, padding: '0 10px', boxSizing: 'border-box', width: '100%', outline: 'none' }}
      />
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {shelf === 'examples'
          ? examples
            .filter(e => !needle || e.label.toLowerCase().includes(needle))
            .map(e => (
              <Row key={e.label} active={presetId === null && isActive(e.q)} onClick={() => onExample(e.q)}>{e.label}</Row>
            ))
          : saved === null
            ? null
            : saved.length === 0
              ? <span style={{ padding: '6px 8px', fontSize: 13, color: 'var(--muted-foreground)' }}>Nothing found</span>
              : saved.map(p => (
                <SavedRow key={p.id} preset={p} active={p.id === presetId} showOwner={shelf === 'best'} onOpen={() => onSaved(p)} />
              ))}
      </div>
    </div>
  )
}
