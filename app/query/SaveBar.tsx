'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckToggle, Segmented, dropdown, fieldBox, useOutsideClose } from '@/components/filters/fields'
import { avatarUrl, displayName } from '@/lib/counterUtils'
import {
  BOT_ROWS, DEFAULT_BOT, botCommand, createPreset, deletePreset, hidePreset, listPresets, updatePreset,
  type BotRows, type BotSettings, type SavedPreset, type Viewer,
} from './presets'

const CONFIRM_MS = 3000
const COPIED_MS = 1200
const SAVED_ROW_LIMIT = 12

const buttonStyle = (primary = false): React.CSSProperties => ({
  ...fieldBox, height: 34, padding: '0 12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
  fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap',
  background: primary ? 'var(--primary)' : fieldBox.background,
  color: primary ? 'var(--primary-foreground)' : 'var(--foreground)',
  borderColor: primary ? 'var(--primary)' : fieldBox.borderColor,
})

function CommandChip({ preset }: { preset: SavedPreset }) {
  const [copied, setCopied] = useState(false)
  const command = botCommand(preset)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <button
      onClick={() => navigator.clipboard?.writeText(command).then(() => setCopied(true), () => {})}
      title="Copy"
      style={{
        ...fieldBox, height: 34, padding: '0 10px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8,
        fontFamily: 'var(--font-mono)', fontSize: 12.5, color: 'var(--foreground)', maxWidth: '100%', minWidth: 0,
      }}
    >
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{command}</span>
      <span style={{ fontFamily: 'inherit', fontSize: 12, fontWeight: 700, color: copied ? 'var(--primary)' : 'var(--muted-foreground)' }}>{copied ? 'Copied' : 'Copy'}</span>
    </button>
  )
}

function Owner({ preset }: { preset: SavedPreset }) {
  const o = preset.owner
  if (!o) return null
  const avatar = avatarUrl(o, 32)
  return (
    <a href={`/counter/${encodeURIComponent(o.username)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', fontSize: 13, fontWeight: 600, color: o.color || 'var(--foreground)' }}>
      {avatar
        ? <img src={avatar} alt="" width={20} height={20} style={{ borderRadius: '50%' }} />
        : <span style={{ width: 20, height: 20, borderRadius: '50%', background: o.color }} />}
      {displayName(o)}
    </a>
  )
}

function SaveForm({ initialTitle, initialBot, onSave, busy, error }: {
  initialTitle: string
  initialBot: BotSettings
  onSave: (title: string, bot: BotSettings) => void
  busy: boolean
  error: string | null
}) {
  const [title, setTitle] = useState(initialTitle)
  const [bot, setBot] = useState<BotSettings>(initialBot)
  return (
    <form
      onSubmit={e => { e.preventDefault(); if (title.trim()) onSave(title.trim(), bot) }}
      style={{ ...dropdown, left: 'auto', right: 0, width: 300, maxWidth: 'calc(100vw - 32px)', maxHeight: 'none', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <input
        autoFocus
        value={title}
        maxLength={120}
        onChange={e => setTitle(e.target.value)}
        aria-label="Name"
        placeholder="Name"
        style={{ ...fieldBox, height: 36, padding: '0 10px', boxSizing: 'border-box', width: '100%', outline: 'none', fontWeight: 700 }}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--muted-foreground)', fontWeight: 600 }}>
        ggbot rows
        <Segmented<string>
          value={String(bot.rows)}
          options={BOT_ROWS.map(r => ({ value: String(r), label: String(r) }))}
          onChange={v => setBot({ ...bot, rows: Number(v) as BotRows })}
        />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <CheckToggle on={bot.here} onChange={here => setBot({ ...bot, here })} label="Called thread only" />
      </div>
      {error && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</div>}
      <button type="submit" disabled={busy || !title.trim()} style={{ ...buttonStyle(true), justifyContent: 'center', opacity: busy ? 0.6 : 1 }}>
        Save
      </button>
    </form>
  )
}

export default function SaveBar({ search, preset, viewer, suggestedTitle, hasThreads, onSaved }: {
  search: string
  preset: SavedPreset | null
  viewer: Viewer | null
  suggestedTitle: string
  hasThreads: boolean
  onSaved: (p: SavedPreset) => void
}) {
  const router = useRouter()
  const [mode, setMode] = useState<'closed' | 'update' | 'new'>('closed')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setMode('closed'), [])
  useOutsideClose(ref, mode !== 'closed', close)

  useEffect(() => {
    if (!confirming) return
    const t = setTimeout(() => setConfirming(false), CONFIRM_MS)
    return () => clearTimeout(t)
  }, [confirming])

  const canSave = !!viewer && !viewer.restricted
  const canEdit = !!viewer && !!preset && (viewer.staff || (canSave && viewer.uuid === preset.ownerUuid))
  const changed = !!preset && search !== preset.search

  const save = async (title: string, bot: BotSettings) => {
    setBusy(true)
    setError(null)
    try {
      if (mode === 'update' && preset) {
        onSaved(await updatePreset(preset.id, { title, search, bot }))
      } else {
        const created = await createPreset({ title, search, bot })
        router.push(created.path)
      }
      setMode('closed')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!preset) return
    if (!confirming) { setConfirming(true); return }
    try {
      await deletePreset(preset.id)
      router.push('/query')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed')
    }
  }

  const toggleHidden = async () => {
    if (!preset) return
    try {
      onSaved(await hidePreset(preset.id, !preset.hidden))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Hide failed')
    }
  }

  const freshBot: BotSettings = { ...DEFAULT_BOT, here: !hasThreads }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, minWidth: 0 }}>
      {preset && <Owner preset={preset} />}
      {preset && <CommandChip preset={preset} />}
      {preset?.hidden && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, color: 'var(--danger)' }}>
          Hidden
        </span>
      )}
      {viewer && (canSave || viewer.staff) && (
        <div ref={ref} style={{ position: 'relative', display: 'flex', gap: 6 }}>
          {canEdit && (
            <button onClick={() => setMode(mode === 'update' ? 'closed' : 'update')} style={buttonStyle(changed)}>
              Save
            </button>
          )}
          {canSave && (!preset || changed || !canEdit) && (
            <button onClick={() => setMode(mode === 'new' ? 'closed' : 'new')} style={buttonStyle(!preset)}>
              {preset ? 'Save copy' : 'Save'}
            </button>
          )}
          {viewer.staff && preset && (
            <button
              onClick={toggleHidden}
              style={{ ...buttonStyle(), color: 'var(--muted-foreground)' }}
            >
              {preset.hidden ? 'Unhide' : 'Hide'}
            </button>
          )}
          {canEdit && (
            <button onClick={remove} style={{ ...buttonStyle(), color: confirming ? 'var(--danger)' : 'var(--muted-foreground)', borderColor: confirming ? 'var(--danger)' : fieldBox.borderColor }}>
              {confirming ? 'Really delete' : 'Delete'}
            </button>
          )}
          {error && mode === 'closed' && <span style={{ alignSelf: 'center', fontSize: 12, color: 'var(--danger)' }}>{error}</span>}
          {mode !== 'closed' && (
            <SaveForm
              key={mode}
              initialTitle={mode === 'update' && preset ? preset.title : suggestedTitle}
              initialBot={mode === 'update' && preset ? preset.bot : preset?.bot ?? freshBot}
              onSave={save}
              busy={busy}
              error={error}
            />
          )}
        </div>
      )}
    </div>
  )
}

function SavedLink({ p, active }: { p: SavedPreset; active: boolean }) {
  return (
    <a
      href={p.path}
      style={{
        display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, padding: '8px 10px', borderRadius: 8,
        textDecoration: 'none', fontSize: 14, fontWeight: active ? 800 : 600,
        background: active ? 'color-mix(in oklch, var(--primary) 14%, transparent)' : 'transparent',
        color: active ? 'var(--primary)' : 'var(--foreground)',
      }}
    >
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.title}</span>
      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted-foreground)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{p.uses.toLocaleString()}</span>
    </a>
  )
}

export function SavedList({ viewer, current }: { viewer: Viewer | null; current: number | null }) {
  const [lists, setLists] = useState<{ mine: SavedPreset[]; popular: SavedPreset[] } | null>(null)
  useEffect(() => {
    let live = true
    Promise.all([
      viewer ? listPresets({ owner: viewer.uuid, sort: 'new', limit: SAVED_ROW_LIMIT }) : Promise.resolve([]),
      listPresets({ sort: 'popular', limit: SAVED_ROW_LIMIT }),
    ]).then(([mine, popular]) => {
      if (live) setLists({ mine, popular: popular.filter(p => !mine.some(m => m.id === p.id)) })
    })
    return () => { live = false }
  }, [viewer])
  if (!lists) return null
  const group = (title: string, items: SavedPreset[]) => items.length > 0 && (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <h3 style={{ margin: '0 0 4px', fontSize: 11, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--muted-foreground)' }}>{title}</h3>
      {items.map(p => <SavedLink key={p.id} p={p} active={p.id === current} />)}
    </section>
  )
  if (lists.mine.length === 0 && lists.popular.length === 0) {
    return <p style={{ margin: 0, fontSize: 14, color: 'var(--muted-foreground)' }}>Nothing saved yet</p>
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {group('Yours', lists.mine)}
      {group('Popular', lists.popular)}
    </div>
  )
}
