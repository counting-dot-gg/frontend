'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckToggle, Segmented, dropdown, fieldBox, useOutsideClose } from '@/components/filters/fields'
import { avatarUrl, displayName } from '@/lib/counterUtils'
import { sameSearch } from './request'
import {
  BOT_ROWS, BOT_SHOWS, DEFAULT_BOT, botCommand, createPreset, deletePreset, hidePreset, starPreset, updatePreset,
  type BotRows, type BotSettings, type BotShows, type SavedPreset, type Viewer,
} from './presets'
import { copyText } from '@/lib/copyText'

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

const SHOWS_LABEL: Record<BotShows, string> = { bars: 'Bars', table: 'Table', lines: 'Lines', area: 'Area', donut: 'Donut' }

function BotMenu({ bot, onChange }: { bot: BotSettings; onChange: (b: BotSettings) => void }) {
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 12, fontWeight: 600, color: 'var(--muted-foreground)' }
  return (
    <div style={{ ...dropdown, left: 'auto', right: 0, width: 'max-content', maxWidth: 'calc(100vw - 32px)', maxHeight: 'none', padding: 12, display: 'flex', flexDirection: 'column', gap: 10, fontFamily: 'var(--font-sans, inherit)' }}>
      <div style={row}>
        Shows
        <Segmented<BotShows>
          value={bot.shows}
          options={BOT_SHOWS.map(v => ({ value: v, label: SHOWS_LABEL[v] }))}
          onChange={shows => onChange({ ...bot, shows })}
        />
      </div>
      <div style={row}>
        Rows
        <Segmented<string>
          value={String(bot.rows)}
          options={BOT_ROWS.map(r => ({ value: String(r), label: String(r) }))}
          onChange={v => onChange({ ...bot, rows: Number(v) as BotRows })}
        />
      </div>
      <CheckToggle on={bot.here} onChange={here => onChange({ ...bot, here })} label="Called thread only" />
    </div>
  )
}

function CommandChip({ preset, editable, onBot }: { preset: SavedPreset; editable: boolean; onBot: (b: BotSettings) => void }) {
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useOutsideClose(ref, open, close)
  const command = botCommand(preset)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(t)
  }, [copied])
  const small = (on: boolean): React.CSSProperties => ({
    flex: 'none', height: 26, padding: '0 6px', border: 'none', borderRadius: 6, background: 'transparent', cursor: 'pointer',
    fontFamily: 'inherit', fontSize: 12, fontWeight: 700, color: on ? 'var(--primary)' : 'var(--muted-foreground)',
  })
  return (
    <span
      ref={ref}
      style={{
        ...fieldBox, position: 'relative', height: 34, padding: '0 4px 0 10px', display: 'inline-flex', alignItems: 'center', gap: 2,
        fontFamily: 'var(--font-mono)', fontSize: 12.5, color: 'var(--foreground)', maxWidth: '100%', minWidth: 0,
      }}
    >
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', userSelect: 'all', cursor: 'text', marginRight: 2 }}>{command}</span>
      <button onClick={() => copyText(command).then(ok => setCopied(ok))} style={small(copied)}>
        {copied ? 'Copied' : 'Copy'}
      </button>
      {editable && (
        <button aria-label="ggbot settings" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} style={{ ...small(open), fontSize: 15, letterSpacing: 1 }}>
          ⋯
        </button>
      )}
      {open && <BotMenu bot={preset.bot} onChange={onBot} />}
    </span>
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

export default function SaveBar({ search, preset, viewer, title, hasThreads, onSaved }: {
  search: string
  preset: SavedPreset | null
  viewer: Viewer | null
  title: string
  hasThreads: boolean
  onSaved: (p: SavedPreset) => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!confirming) return
    const t = setTimeout(() => setConfirming(false), CONFIRM_MS)
    return () => clearTimeout(t)
  }, [confirming])

  const freshBot: BotSettings = { ...DEFAULT_BOT, here: !hasThreads }
  const canSave = !!viewer && !viewer.restricted
  const canEdit = canSave && !!preset && viewer?.uuid === preset.ownerUuid
  const canDelete = canEdit || (!!viewer?.staff && !!preset)
  const changed = !!preset && !sameSearch(search, preset.search)

  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await job()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  const name = title.trim() || 'Untitled'
  const saveChanges = () => run(async () => {
    if (preset) onSaved(await updatePreset(preset.id, { title: name, search, bot: preset.bot }))
  })
  const saveNew = () => run(async () => {
    const created = await createPreset({ title: name, search, bot: preset?.bot ?? freshBot })
    router.push(created.path)
  })
  const saveBot = (bot: BotSettings) => run(async () => {
    if (preset) onSaved(await updatePreset(preset.id, { title: preset.title, search: preset.search, bot }))
  })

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

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, minWidth: 0 }}>
      {preset && <CommandChip preset={preset} editable={canEdit} onBot={saveBot} />}
      {preset?.hidden && (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, color: 'var(--danger)' }}>
          Hidden
        </span>
      )}
      {viewer && (canSave || viewer.staff) && (
        <div style={{ display: 'flex', gap: 6 }}>
          {canSave && preset && (
            <button onClick={toggleStar} aria-pressed={preset.starred} aria-label={preset.starred ? 'Unstar' : 'Star'} style={{ ...buttonStyle(), gap: 5 }}>
              <StarIcon on={preset.starred} />
              {preset.stars.toLocaleString()}
            </button>
          )}
          {canEdit && changed && (
            <button onClick={saveChanges} disabled={busy} style={{ ...buttonStyle(true), opacity: busy ? 0.6 : 1 }}>
              Save changes
            </button>
          )}
          {canSave && (!preset || changed || !canEdit) && (
            <button onClick={saveNew} disabled={busy} style={{ ...buttonStyle(!preset), opacity: busy ? 0.6 : 1 }}>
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
          {error && <span style={{ alignSelf: 'center', fontSize: 12, color: 'var(--danger)' }}>{error}</span>}
        </div>
      )}
    </div>
  )
}

