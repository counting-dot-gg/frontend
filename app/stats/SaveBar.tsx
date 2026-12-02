'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckToggle, Segmented, dropdown, fieldBox, useOutsideClose } from '@/components/filters/fields'
import { avatarUrl, displayName } from '@/lib/counterUtils'
import { sameSearch } from './request'
import {
  BOT_ROWS, DEFAULT_BOT, botCommand, createPreset, deletePreset, hidePreset, starPreset, updatePreset,
  type BotRows, type BotSettings, type SavedPreset, type Viewer,
} from './presets'

const CONFIRM_MS = 3000
const COPIED_MS = 1200

function StarIcon({ on }: { on: boolean }) {
  return (
    <svg aria-hidden width={16} height={16} viewBox="0 0 24 24" style={{ flex: 'none' }}>
      <path
        d="M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z"
        fill={on ? 'var(--star)' : 'none'}
        stroke={on ? 'var(--gold)' : 'var(--muted-foreground)'}
        strokeOpacity={on ? 1 : 0.6}
        strokeWidth={on ? 1.5 : 1.25}
        strokeLinejoin="round"
      />
    </svg>
  )
}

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

export function Owner({ preset }: { preset: SavedPreset }) {
  const o = preset.owner
  if (!o) return null
  const avatar = avatarUrl(o, 32)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: 'var(--muted-foreground)' }}>
      by
    <a href={`/counter/${encodeURIComponent(o.username)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', color: o.color || 'var(--foreground)' }}>
      {avatar
        ? <img src={avatar} alt="" width={20} height={20} style={{ borderRadius: '50%' }} />
        : <span style={{ width: 20, height: 20, borderRadius: '50%', background: o.color }} />}
      {displayName(o)}
    </a>
    </span>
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
  const canEdit = canSave && !!preset && viewer?.uuid === preset.ownerUuid
  const canDelete = canEdit || (!!viewer?.staff && !!preset)
  const changed = !!preset && !sameSearch(search, preset.search)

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
      router.push('/stats')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed')
    }
  }

  const toggleStar = async () => {
    if (!preset) return
    try {
      onSaved(await starPreset(preset.id, !preset.starred))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Star failed')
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
      {preset && <CommandChip preset={preset} />}
      {preset?.hidden && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, color: 'var(--danger)' }}>
          Hidden
        </span>
      )}
      {viewer && (canSave || viewer.staff) && (
        <div ref={ref} style={{ position: 'relative', display: 'flex', gap: 6 }}>
          {canSave && preset && (
            <button onClick={toggleStar} aria-pressed={preset.starred} aria-label={preset.starred ? 'Unstar' : 'Star'} style={{ ...buttonStyle(), gap: 5 }}>
              <StarIcon on={preset.starred} />
              {preset.stars.toLocaleString()}
            </button>
          )}
          {canEdit && (
            <button onClick={() => setMode(mode === 'update' ? 'closed' : 'update')} style={buttonStyle(changed)}>
              {changed ? 'Save changes' : 'Edit'}
            </button>
          )}
          {canSave && (!preset || changed || !canEdit) && (
            <button onClick={() => setMode(mode === 'new' ? 'closed' : 'new')} style={buttonStyle(!preset)}>
              {preset ? 'Save as new' : 'Save'}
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
          {canDelete && (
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

