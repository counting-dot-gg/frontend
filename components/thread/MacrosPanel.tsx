'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { MacroEntry } from '@/lib/macroUtils'
import type { ActiveMacroRuntime } from '@/lib/macroRuntime'
import { planKeyboard, type LayoutMap } from '@/lib/keyboardMap'
import { useLayoutMap } from '@/lib/useLayoutMap'
import MacroKeyboard from './MacroKeyboard'
import MiniKeyboard from './MiniKeyboard'
import MacroEntryTable from '@/components/MacroEntryTable'
import { ExternalLink, X } from 'lucide-react'
import { API } from '@/lib/apiBase'

interface PresetRow {
  id: number
  name: string
  ownerCounter?: { name?: string; username?: string } | null
}

interface Summary {
  macroPresetId: number
  entries: MacroEntry[]
  threadUsage: { threadId: string; appliesCount: number }[]
}

interface MacrosPanelProps {
  threadUUID: string
  isLoggedIn: boolean
  macrosEnabled?: boolean
  onMacrosEnabledChange?: (enabled: boolean) => void
  onRuntimeChange?: (runtime: ActiveMacroRuntime | null) => void
}

type Tab = 'all' | 'mine'

const ghostButton: CSSProperties = {
  border: 0, background: 'transparent', color: 'var(--foreground)', font: 'inherit', cursor: 'pointer',
}

function post(url: string, method: 'PUT' | 'POST', body: unknown) {
  return fetch(url, {
    method, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}

function Switch({ on, disabled, onChange }: { on: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Macros"
      title="F8"
      disabled={disabled}
      onClick={() => onChange(!on)}
      style={{
        width: 38, height: 22, flex: 'none', border: 0, borderRadius: 11, padding: 3, display: 'flex',
        justifyContent: on ? 'flex-end' : 'flex-start', cursor: disabled ? 'default' : 'pointer',
        background: on && !disabled ? 'var(--primary)' : 'var(--muted)', opacity: disabled ? 0.5 : 1,
      }}
    >
      <span style={{ width: 16, height: 16, borderRadius: 8, background: on && !disabled ? 'var(--primary-foreground)' : 'var(--muted-foreground)' }} />
    </button>
  )
}

function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" style={{ flex: 'none', color: 'var(--muted-foreground)' }}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

function Picker({ threadUUID, layout, selectedId, onPick, onClose }: {
  threadUUID: string
  layout: LayoutMap | null
  selectedId: number | null
  onPick: (id: number) => void
  onClose?: () => void
}) {
  const [tab, setTab] = useState<Tab>('all')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<PresetRow[]>([])
  const [summaries, setSummaries] = useState<Map<number, Summary>>(new Map())

  useEffect(() => {
    let alive = true
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ limit: '30', threadId: threadUUID })
      if (search.trim()) params.set('search', search.trim())
      if (tab === 'mine') params.set('mine', '1')
      const r = await fetch(`${API}/api/macro-presets?${params}`, { credentials: 'include' }).catch(() => null)
      if (!r?.ok || !alive) return
      const items: PresetRow[] = (await r.json()).items ?? []
      setRows(items)
      if (!items.length) return
      const s = await fetch(`${API}/api/macro-presets/summaries?usageLimit=200&ids=${items.map(i => i.id).join(',')}`).catch(() => null)
      if (!s?.ok || !alive) return
      const found: Summary[] = (await s.json()).items ?? []
      setSummaries(prev => new Map([...prev, ...found.map(f => [f.macroPresetId, f] as const)]))
    }, 200)
    return () => { alive = false; clearTimeout(timer) }
  }, [search, tab, threadUUID])

  const tabButton = (value: Tab, label: string) => (
    <button
      type="button"
      aria-pressed={tab === value}
      onClick={() => setTab(value)}
      style={{
        ...ghostButton, flex: 1, height: 28, borderRadius: 6, fontSize: 12,
        background: tab === value ? 'var(--foreground)' : 'transparent',
        color: tab === value ? 'var(--background)' : 'var(--muted-foreground)',
        fontWeight: tab === value ? 600 : 400,
      }}
    >{label}</button>
  )

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ flex: 'none', display: 'flex', gap: 8 }}>
        <div style={{ flex: 1, display: 'flex', gap: 2, padding: 2, borderRadius: 8, background: 'var(--muted)' }}>
          {tabButton('all', 'All')}
          {tabButton('mine', 'Mine')}
        </div>
        {onClose && <button type="button" aria-label="Close" onClick={onClose} style={{ ...ghostButton, width: 32, height: 32, borderRadius: 8, color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>}
      </div>
      <input
        autoFocus
        aria-label="Search presets"
        placeholder="Search"
        value={search}
        onChange={e => setSearch(e.target.value)}
        style={{ flex: 'none', height: 36, padding: '0 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--background)', color: 'var(--foreground)', font: 'inherit', fontSize: 14, outline: 'none' }}
      />
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
        {rows.map(p => {
          const summary = summaries.get(p.id)
          const here = summary?.threadUsage.find(u => u.threadId === threadUUID)?.appliesCount ?? 0
          const owner = (p.ownerCounter?.name || p.ownerCounter?.username || '').trim()
          const byline = [owner, here > 0 && `${here} here`].filter(Boolean).join(', ')
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onPick(p.id)}
              style={{
                ...ghostButton, flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, minHeight: 46, padding: '8px', borderRadius: 8, textAlign: 'left',
                background: p.id === selectedId ? 'color-mix(in oklch, var(--primary) 14%, transparent)' : 'transparent',
              }}
            >
              <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 14, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{byline}</span>
              </span>
              {summary && summary.entries.length > 0 && <MiniKeyboard plan={planKeyboard(summary.entries, layout)} label={`${p.name} key map`} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

type Active = { runtime: ActiveMacroRuntime; name: string | null }

async function fetchActive(threadUUID: string): Promise<Active | null> {
  const r = await fetch(`${API}/api/threads/${threadUUID}/macro-presets/active`, { credentials: 'include' }).catch(() => null)
  if (!r?.ok) return null
  const runtime: ActiveMacroRuntime = await r.json()
  if (!runtime.macroPresetId) return { runtime, name: null }
  const p = await fetch(`${API}/api/macro-presets/${runtime.macroPresetId}`).catch(() => null)
  const preset = p?.ok ? (await p.json()).preset : null
  return { runtime, name: preset?.name ?? null }
}

export default function MacrosPanel({ threadUUID, isLoggedIn, macrosEnabled = true, onMacrosEnabledChange, onRuntimeChange }: MacrosPanelProps) {
  const [runtime, setRuntimeState] = useState<ActiveMacroRuntime | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const [showTable, setShowTable] = useState(false)
  const [saving, setSaving] = useState(false)
  const layout = useLayoutMap()
  const onRuntimeChangeRef = useRef(onRuntimeChange)
  useEffect(() => { onRuntimeChangeRef.current = onRuntimeChange }, [onRuntimeChange])

  const applyActive = useCallback((active: Active | null) => {
    if (!active) return
    setRuntimeState(active.runtime)
    setName(active.name)
    onRuntimeChangeRef.current?.(active.runtime)
  }, [])

  const loadActive = useCallback(async () => applyActive(await fetchActive(threadUUID)), [threadUUID, applyActive])

  useEffect(() => {
    if (!isLoggedIn) return
    let alive = true
    fetchActive(threadUUID).then(active => { if (alive) applyActive(active) })
    return () => { alive = false }
  }, [isLoggedIn, threadUUID, applyActive])

  const pick = useCallback(async (presetId: number | null) => {
    setSaving(true)
    try {
      await post(`${API}/api/threads/${threadUUID}/preferences/macro-preset`, 'PUT', { enabled: true, macroPresetId: presetId })
      if (presetId !== null) await post(`${API}/api/threads/${threadUUID}/macro-presets/${presetId}/apply`, 'POST', {})
      await loadActive()
      setPicking(false)
    } finally {
      setSaving(false)
    }
  }, [threadUUID, loadActive])

  const entries = runtime?.entries
  const plan = useMemo(() => (entries?.length ? planKeyboard(entries, layout) : null), [entries, layout])
  const unset = runtime !== null && runtime.macroPresetId == null

  if (!isLoggedIn) return null

  if (unset) {
    return (
      <section style={{ flex: 1, minHeight: 0, color: 'var(--foreground)', display: 'flex', flexDirection: 'column', opacity: saving ? 0.6 : 1 }}>
        <Picker threadUUID={threadUUID} layout={layout} selectedId={null} onPick={pick} />
      </section>
    )
  }

  return (
    <section style={{ flex: 1, minHeight: 0, color: 'var(--foreground)', display: 'flex', flexDirection: 'column', gap: 14, opacity: saving ? 0.6 : 1 }}>
      <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          aria-expanded={picking}
          onClick={() => setPicking(o => !o)}
          style={{ ...ghostButton, flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6, height: 32, padding: '0 8px 0 0', borderRadius: 8, fontSize: 15, fontWeight: 600 }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: name ? 'var(--foreground)' : 'var(--muted-foreground)' }}>{name ?? 'None'}</span>
          <Chevron />
        </button>
        {runtime?.macroPresetId != null && (
          <a href={`/macros/${runtime.macroPresetId}`} aria-label="Open preset" style={{ flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 8, color: 'var(--muted-foreground)' }}>
            <ExternalLink size={15} aria-hidden="true" />
          </a>
        )}
        {runtime?.macroPresetId != null && (
          <button type="button" aria-label="Remove preset" title="Remove preset" onClick={() => pick(null)} style={{ ...ghostButton, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 8, color: 'var(--muted-foreground)' }}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
        <Switch on={macrosEnabled} disabled={!entries?.length} onChange={v => onMacrosEnabledChange?.(v)} />
      </div>

      {picking ? (
        <Picker threadUUID={threadUUID} layout={layout} selectedId={runtime?.macroPresetId ?? null} onPick={pick} onClose={() => setPicking(false)} />
      ) : plan && entries && (
        <>
          <div style={{ opacity: macrosEnabled ? 1 : 0.45 }}>
            <MacroKeyboard plan={plan} label={`${name ?? 'Macro'} key map`} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              aria-expanded={showTable}
              onClick={() => setShowTable(o => !o)}
              style={{ ...ghostButton, alignSelf: 'flex-start', display: 'flex', alignItems: 'center', gap: 6, height: 28, padding: '0 8px 0 0', fontSize: 13, color: 'var(--muted-foreground)' }}
            >
              Mappings
              <span style={{ display: 'flex', transform: showTable ? 'rotate(180deg)' : undefined }}><Chevron /></span>
            </button>
            {showTable && <MacroEntryTable entries={entries} />}
          </div>
        </>
      )}
    </section>
  )
}
