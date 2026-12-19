'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { startPractice, stopPractice, usePractice } from '@/lib/ghosts'
import {
  defaultConfig, JITTER_PRESETS, MISTAKE_PRESETS, GHOST_MODES, exportConfig, forgetGhostConfig, importConfig, saveGhostConfig,
  loadGhostConfig, loadRunner, markBase, updateRunner, useGhostBase, useGhostStore, type GhostRunner, type GhostSize, type GhostTiming,
} from '@/lib/ghostConfig'
import { copyText } from '@/lib/copyText'
import { announceGhostsChanged, applyClone, deleteGhost, fetchGhostProfile, saveGhost } from '@/lib/ghostPresets'
import GhostPresetPicker from './GhostPresetPicker'
import { NO_COUNTING_THREAD, setNoCountingGhosts, type GhostCount } from '@/lib/syncThreads'

type Setting = [label: string, unit: string, help: string]

const SETTING: Record<keyof GhostTiming, Setting> = {
  selfReplyMs: ['Self reply', 'ms', "Time between this ghost's own counts when it is in rhythm."],
  fastestSelfMs: ['Fastest self reply', 'ms', 'It never posts sooner than this after its own last count, whatever the rest of its timing says.'],
  jitterFasterPercent: ['Variation, faster', '%', 'Typical spread of its counts quicker than its self reply, as a share of its self reply.'],
  jitterSlowerPercent: ['Variation, slower', '%', 'Typical spread of its counts slower than its self reply, as a share of its self reply.'],
  followPercent: ['Match your pace', '%', 'How far it moves its self reply toward yours. 0% keeps its own pace, 100% copies your recent self reply.'],
  phasePercent: ['Re-sync to you', '%', 'When the count before its turn lands, it moves its next post this far toward the ideal moment after that count. 0% ignores you, 100% snaps to it.'],
  transitionBumpPercent: ['Transition delay', '%', 'Extra wait on its first count of each new split, as a share of its self reply.'],
  maxStrikes: ['Wrong counts in a row', '', 'After this many struck counts in a row it stops and waits for your next count.'],
  keepGoingPercent: ['Keep going after a wrong count', '%', 'Chance it carries on with its own sequence after posting a count too early, before it notices the strike. 0% turns it off.'],
  noticeStrikeMs: ['Notices a struck count after', 'ms', 'How long after its first struck count it notices. Until then it keeps going; after that it retries the right number.'],
  anticipateWindowMs: ['Close call window', 'ms', 'If your count lands this close to the moment it planned to post, before or after, it treats you as on time instead of reacting to you.'],
  anticipateMs: ['Close call delay', 'ms', 'How soon it posts after a close call.'],
  reactMs: ['Reaction time', 'ms', 'The fastest it can respond to a count it was waiting for. Reactions only ever vary slower than this.'],
  reactPerLatePercent: ['Slower when you are late', '%', 'Adds this share of how late you were to its reaction time.'],
  reactCapMs: ['Slowest reaction', 'ms', 'Its reaction time never goes above this, however late you were.'],
  slipPercent: ['Post when late', '%', "Chance it posts at its planned moment even though the count before it hasn't landed, and gets struck. At 0% it always waits."],
  carryPercent: ['Carry your lateness', '%', 'Share of your lateness it adds to its next self reply.'],
  carryAfterMs: ['Carry when late by', 'ms', 'Only carries lateness when you were at least this late.'],
  recoverSlowMs: ['Pause after a mistake', 'ms', 'Extra wait on its next count after a struck or skipped count.'],
  recoverFastMs: ['Catch up after a mistake', 'ms', 'How much quicker its following counts are, to win that time back.'],
  recoverFastCycles: ['Catch-up counts', '', 'How many counts the catch-up lasts.'],
  mistakeFirstPercent: ['First count after', '%', 'How much slower its first self reply after a struck or skipped count is, as a share of its self reply.'],
  mistakeNextPercent: ['Next count after', '%', 'How much slower the self reply after that is.'],
  mistakeFadePercent: ['Slowdown kept', '%', 'How much of its slowdown carries over to each count after the next one.'],
}

const MISTAKE_HELP = 'How it slows down after a struck or skipped count. Pause, then catch up waits once, then posts a few counts faster.'
const CATCH_UP = 'catchup'
const FADE_KEYS: (keyof GhostTiming)[] = ['mistakeFirstPercent', 'mistakeNextPercent', 'mistakeFadePercent']
const CATCH_UP_KEYS: (keyof GhostTiming)[] = ['recoverSlowMs', 'recoverFastMs', 'recoverFastCycles']

const MISTAKE_FIELDS = ['recovery', 'mistakeFirstPercent', 'mistakeNextPercent', 'mistakeFadePercent'] as const

function mistakeLabel(r: GhostRunner): string {
  if (r.recovery === 'catchup') return 'Pause, then catch up'
  return MISTAKE_PRESETS.find(([, first, next, fade]) =>
    r.mistakeFirstPercent === first && r.mistakeNextPercent === next && r.mistakeFadePercent === fade)?.[0] ?? 'Custom'
}

function MistakeStyle({ runner, base, set }: { runner: GhostRunner; base: GhostRunner; set: (change: Partial<GhostRunner>) => void }) {
  const id = useId()
  const preset = MISTAKE_PRESETS.find(([, first, next, fade]) =>
    runner.mistakeFirstPercent === first && runner.mistakeNextPercent === next && runner.mistakeFadePercent === fade)
  const value = runner.recovery === 'catchup' ? CATCH_UP : preset?.[0] ?? ''
  return (
    <div style={rowStyle}>
      <FieldLabel htmlFor={id} label="After a mistake" help={MISTAKE_HELP} />
      <select
        id={id}
        value={value}
        onChange={e => {
          const picked = e.target.value
          if (picked === CATCH_UP) return set({ recovery: 'catchup' })
          const found = MISTAKE_PRESETS.find(([name]) => name === picked)
          set(found
            ? { recovery: 'fade', mistakeFirstPercent: found[1], mistakeNextPercent: found[2], mistakeFadePercent: found[3] }
            : { recovery: 'fade' })
        }}
        style={fieldStyle}
      >
        {MISTAKE_PRESETS.map(([name]) => <option key={name} value={name}>{name}</option>)}
        <option value="">Custom</option>
        <option value={CATCH_UP}>Pause, then catch up</option>
      </select>
      <ResetTo
        shown={MISTAKE_FIELDS.some(k => runner[k] !== base[k])}
        label={mistakeLabel(base)}
        onReset={() => set(Object.fromEntries(MISTAKE_FIELDS.map(k => [k, base[k]])))}
      />
    </div>
  )
}

const MODE: Record<GhostRunner['mode'], [string, string]> = {
  natural: ['Own rhythm', 'Keeps its own beat, re-syncs to you, and reacts when you are off.'],
  patient: ['Waits for you', 'Ignores its own beat and answers each of your counts at reaction time.'],
  strict: ['Metronome', 'Posts exactly on its beat whatever happens, and never adapts to you.'],
}

const VARIATION_HELP = 'How much its self reply varies from count to count, faster and slower.'

const RESET_WIDTH = 16
const rowStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 32 } as const
const fieldStyle = {
  background: 'var(--background)', color: 'var(--foreground)', border: '1px solid var(--thread-line)',
  borderRadius: 8, padding: '4px 8px', fontSize: 12,
} as const
const buttonStyle = {
  ...fieldStyle, background: 'none', cursor: 'pointer', fontWeight: 600, height: 32, padding: '0 12px', boxSizing: 'border-box',
} as const
const quietButton = { ...buttonStyle, border: 'none', color: 'var(--muted-foreground)', fontWeight: 500, padding: '0 6px' } as const
const mono = { fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' } as const
const muted = { fontSize: 11, color: 'var(--muted-foreground)' } as const

const EDGE = 8

function placeTip(anchor: DOMRect, tip: DOMRect): CSSProperties {
  const left = Math.min(Math.max(anchor.left - 4, EDGE), window.innerWidth - tip.width - EDGE)
  const below = anchor.bottom + 6
  const top = below + tip.height > window.innerHeight - EDGE ? anchor.top - 6 - tip.height : below
  return { left, top, visibility: 'visible' }
}

function Help({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<CSSProperties>({ left: 0, top: 0, visibility: 'hidden' })
  const id = useId()
  const anchorRef = useRef<HTMLButtonElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (!open || !anchorRef.current || !tipRef.current) return
    setPlace(placeTip(anchorRef.current.getBoundingClientRect(), tipRef.current.getBoundingClientRect()))
    const close = () => setOpen(false)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) }
  }, [open])

  const show = (next: boolean) => {
    if (next) setPlace(p => ({ ...p, visibility: 'hidden' }))
    setOpen(next)
  }

  return (
    <span style={{ display: 'inline-flex' }} onMouseEnter={() => show(true)} onMouseLeave={() => show(false)}>
      <button
        ref={anchorRef}
        type="button"
        aria-label={`About ${label}`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onClick={() => show(!open)}
        onFocus={() => show(true)}
        onBlur={() => show(false)}
        onKeyDown={e => { if (e.key === 'Escape') show(false) }}
        style={{
          width: 15, height: 15, borderRadius: '50%', border: '1px solid var(--thread-line)', background: 'none', padding: 0,
          fontSize: 10, lineHeight: '13px', fontWeight: 700, color: 'var(--muted-foreground)', cursor: 'help', flexShrink: 0,
        }}
      >
        ?
      </button>
      {open && createPortal(
        <span
          ref={tipRef}
          role="tooltip"
          id={id}
          style={{
            position: 'fixed', ...place, zIndex: 1000, width: 'max-content', maxWidth: 240,
            padding: '6px 8px', borderRadius: 6, background: 'var(--popover, var(--card))', color: 'var(--foreground)',
            border: '1px solid var(--thread-line)', boxShadow: '0 4px 14px rgb(0 0 0 / 0.18)',
            fontSize: 12, fontWeight: 400, lineHeight: 1.4, whiteSpace: 'normal', textTransform: 'none', letterSpacing: 'normal',
          }}
        >
          {text}
        </span>,
        document.body,
      )}
    </span>
  )
}

function FieldLabel({ htmlFor, label, help }: { htmlFor?: string; label: string; help?: string }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      {help && <Help label={label} text={help} />}
    </span>
  )
}

function ResetTo({ shown, label, onReset }: { shown: boolean; label: string; onReset: () => void }) {
  if (!shown) return <span aria-hidden style={{ width: RESET_WIDTH, flexShrink: 0 }} />
  return (
    <button
      type="button"
      onClick={onReset}
      aria-label={`Back to ${label}`}
      title={`Back to ${label}`}
      style={{
        width: RESET_WIDTH, flexShrink: 0, padding: 0, border: 'none', background: 'none', cursor: 'pointer',
        color: 'var(--thread-accent)', fontSize: 13, lineHeight: 1,
      }}
    >
      ↺
    </button>
  )
}

function NumberBox({ id, label, value, unit, prefix, digits = 4, onChange }: {
  id?: string; label?: string; value: number | null; unit: string; prefix?: string; digits?: number; onChange: (v: number | null) => void
}) {
  const shown = Math.max(String(value ?? '').length, digits)
  return (
    <span style={{ ...fieldStyle, flex: 'none', display: 'inline-flex', alignItems: 'baseline', gap: 3, padding: '4px 8px' }}>
      {prefix && <span style={muted}>{prefix}</span>}
      <input
        id={id}
        aria-label={label}
        className="cgg-bare-number"
        type="number"
        min={0}
        step={1}
        value={value ?? ''}
        onChange={e => {
          const raw = e.target.value
          if (raw === '') return onChange(null)
          const v = Math.round(Number(raw))
          if (Number.isFinite(v) && v >= 0) onChange(v)
        }}
        style={{ ...mono, width: `calc(${shown}ch + 2px)`, border: 'none', background: 'none', padding: 0, color: 'var(--foreground)', fontSize: 13, textAlign: 'right' }}
      />
      {unit && <span style={muted}>{unit}</span>}
    </span>
  )
}

const NESTED_LABEL: Partial<Record<keyof GhostTiming, string>> = {
  jitterFasterPercent: 'Faster by',
  jitterSlowerPercent: 'Slower by',
  reactCapMs: 'Slowest',
  anticipateMs: 'Delay',
  carryAfterMs: 'Only when late by',
  noticeStrikeMs: 'Notices after',
  mistakeFirstPercent: 'First count',
  mistakeNextPercent: 'Next count',
  mistakeFadePercent: 'Kept each count after',
  recoverSlowMs: 'Pause',
  recoverFastMs: 'Catch up by',
  recoverFastCycles: 'For counts',
}

function TimingField({ setting, value, base, nested = false, onChange }: { setting: keyof GhostTiming; value: number; base?: number; nested?: boolean; onChange: (v: number | null) => void }) {
  const [label, unit, help] = SETTING[setting]
  const id = useId()
  return (
    <div style={{ ...rowStyle, ...(nested ? nestStyle : {}) }}>
      <span style={{ fontSize: 12, color: nested ? 'var(--muted-foreground)' : 'var(--foreground)', minWidth: 0 }}>
        <FieldLabel htmlFor={id} label={nested ? NESTED_LABEL[setting] ?? label : label} help={help} />
      </span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
        <NumberBox id={id} value={value} unit={unit} digits={3} onChange={onChange} />
        {base !== undefined && <ResetTo shown={value !== base} label={`${base}${unit ? ` ${unit}` : ''}`} onReset={() => onChange(base)} />}
      </span>
    </div>
  )
}

const nestStyle = { marginLeft: 4, paddingLeft: 10, borderLeft: '2px solid var(--thread-line)' } as const

type Item = { key: keyof GhostTiming; children?: (keyof GhostTiming)[]; on?: (r: GhostRunner) => boolean }

const GROUPS: { title: string; items: Item[] }[] = [
  { title: 'Rhythm', items: [{ key: 'followPercent' }, { key: 'phasePercent' }, { key: 'transitionBumpPercent' }] },
  {
    title: 'Reacting',
    items: [
      { key: 'reactMs' },
      { key: 'reactPerLatePercent', children: ['reactCapMs'], on: r => r.reactPerLatePercent > 0 },
      { key: 'anticipateWindowMs', children: ['anticipateMs'], on: r => r.anticipateWindowMs > 0 },
    ],
  },
  {
    title: "When you're late",
    items: [{ key: 'slipPercent' }, { key: 'carryPercent', children: ['carryAfterMs'], on: r => r.carryPercent > 0 }],
  },
  {
    title: 'Mistakes',
    items: [{ key: 'maxStrikes' }, { key: 'keepGoingPercent', children: ['noticeStrikeMs'], on: r => r.keepGoingPercent > 0 }],
  },
]

const groupTitle = { margin: '0 0 2px', fontSize: 11, fontWeight: 600, color: 'var(--muted-foreground)' } as const

function SettingGroups({ runner, base, fallback, set }: { runner: GhostRunner; base: GhostRunner; fallback: GhostRunner; set: (change: Partial<GhostRunner>) => void }) {
  const field = (key: keyof GhostTiming, nested = false) => (
    <TimingField key={key} setting={key} value={runner[key]} base={base[key]} nested={nested} onChange={v => set({ [key]: v ?? fallback[key] })} />
  )
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 250px), 1fr))', gap: '14px 20px', paddingTop: 12, borderTop: '1px solid var(--thread-line)' }}>
      <section>
        <h4 style={groupTitle}>Variation</h4>
        <VariationPreset runner={runner} base={base} set={set} />
      </section>
      {GROUPS.map(group => (
        <section key={group.title}>
          <h4 style={groupTitle}>{group.title}</h4>
          {group.items.map(item => (
            <div key={item.key}>
              {field(item.key)}
              {item.children && (item.on?.(runner) ?? true) && item.children.map(k => field(k, true))}
            </div>
          ))}
          {group.title === 'Mistakes' && (
            <>
              <MistakeStyle runner={runner} base={base} set={set} />
              {(runner.recovery === 'catchup' ? CATCH_UP_KEYS : FADE_KEYS).map(k => field(k, true))}
            </>
          )}
        </section>
      ))}
    </div>
  )
}

function VariationPreset({ runner, base, set }: { runner: GhostRunner; base: GhostRunner; set: (change: Partial<GhostRunner>) => void }) {
  const id = useId()
  const presetOf = (r: GhostRunner) => JITTER_PRESETS.find(([, f, sl]) => f === r.jitterFasterPercent && sl === r.jitterSlowerPercent)?.[0]
  return (
    <div style={rowStyle}>
      <span style={{ fontSize: 12 }}><FieldLabel htmlFor={id} label="Preset" help={VARIATION_HELP} /></span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <select
          id={id}
          value={presetOf(runner) ?? ''}
          onChange={e => {
            const preset = JITTER_PRESETS.find(([name]) => name === e.target.value)
            if (preset) set({ jitterFasterPercent: preset[1], jitterSlowerPercent: preset[2] })
          }}
          style={fieldStyle}
        >
          <option value="">Custom</option>
          {JITTER_PRESETS.map(([name]) => <option key={name} value={name}>{name}</option>)}
        </select>
        <ResetTo
          shown={runner.jitterFasterPercent !== base.jitterFasterPercent || runner.jitterSlowerPercent !== base.jitterSlowerPercent}
          label={presetOf(base) ?? `${base.jitterFasterPercent}% / ${base.jitterSlowerPercent}%`}
          onReset={() => set({ jitterFasterPercent: base.jitterFasterPercent, jitterSlowerPercent: base.jitterSlowerPercent })}
        />
      </span>
    </div>
  )
}

function KeyField({ label, help, changed, resetLabel, onReset, children }: {
  label: string; help: string; changed: boolean; resetLabel: string; onReset: () => void; children: React.ReactNode
}) {
  return (
    <div style={{ flex: '1 0 auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ ...muted, display: 'flex', alignItems: 'center', gap: 4, minHeight: 16 }}>
        <FieldLabel label={label} help={help} />
        <span style={{ marginLeft: 'auto' }}><ResetTo shown={changed} label={resetLabel} onReset={onReset} /></span>
      </span>
      {children}
    </div>
  )
}

export type GhostAccess = 'none' | 'muted' | 'full'

function ghostRef(name: string, id: number): string {
  const slug = name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'ghost'
  return `${slug}-${id}`
}

function useGhostSave(size: GhostSize, index: 0 | 1, runner: GhostRunner) {
  const [state, setState] = useState<{ action: 'update' | 'new'; phase: 'saving' | 'saved' | 'failed' } | null>(null)
  const save = async (action: 'update' | 'new') => {
    setState({ action, phase: 'saving' })
    const result = await saveGhost(action === 'new' ? { ...runner, ghostId: undefined } : runner)
    if (!result.ok) {
      setState({ action, phase: 'failed' })
      return
    }
    updateRunner(size, index, { ghostId: result.ghost.id, name: result.ghost.name })
    markBase(size, index)
    announceGhostsChanged()
    setState({ action, phase: 'saved' })
    setTimeout(() => setState(s => (s?.phase === 'saved' ? null : s)), 1500)
  }
  const remove = async () => {
    if (!runner.ghostId) return
    if (await deleteGhost(runner.ghostId)) {
      updateRunner(size, index, { ghostId: undefined })
      announceGhostsChanged()
    }
  }
  return { state, save, remove }
}

function useOwnCloneByDefault(size: GhostSize, runners: number, threadName: string, access: GhostAccess, username: string | undefined) {
  const config = useGhostStore().active[size]
  const fresh = config.runners.slice(0, runners).every((r, i) => !r.ghostId && r.name === defaultConfig(size).runners[i].name)
  useEffect(() => {
    if (access === 'none' || !username || !fresh) return
    let live = true
    void fetchGhostProfile(username, threadName, size).then(result => {
      if (!live || !('profile' in result)) return
      for (let i = 0; i < runners; i++) applyClone(size, i as 0 | 1, result.profile)
    })
    return () => { live = false }
  }, [access, username, fresh, size, threadName, runners])
}

function SaveButton({ action, label, ghost, primary = false }: { action: 'update' | 'new'; label: string; ghost: ReturnType<typeof useGhostSave>; primary?: boolean }) {
  const mine = ghost.state?.action === action ? ghost.state.phase : null
  return (
    <button
      type="button"
      onClick={() => { void ghost.save(action) }}
      disabled={ghost.state?.phase === 'saving'}
      style={{
        ...buttonStyle,
        ...(primary ? { background: 'var(--background)' } : {}),
        ...(mine === 'failed' ? { borderColor: 'var(--danger)', color: 'var(--danger)' } : {}),
      }}
    >
      {mine === 'saving' ? 'Saving…' : mine === 'saved' ? 'Saved' : label}
    </button>
  )
}

function RunnerEditor({ size, index, runner, threadName, access }: { size: GhostSize; index: 0 | 1; runner: GhostRunner; threadName: string; access: GhostAccess }) {
  const [open, setOpen] = useState(false)
  const set = (change: Partial<GhostRunner>) => updateRunner(size, index, change)
  const ghost = useGhostSave(size, index, runner)
  const fallback = defaultConfig(size).runners[index]
  const base = useGhostBase(size).runners[index]
  const variationChanged = runner.jitterFasterPercent !== base.jitterFasterPercent || runner.jitterSlowerPercent !== base.jitterSlowerPercent
  return (
    <section
      aria-label={runner.name}
      style={{
        display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 14px 12px 16px', borderRadius: 12,
        background: 'var(--card)', border: '1px solid var(--thread-line)', boxShadow: `inset 3px 0 0 ${runner.color}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <label style={{ position: 'relative', width: 18, height: 18, borderRadius: '50%', background: runner.color, flexShrink: 0, cursor: 'pointer' }}>
          <input
            type="color"
            value={runner.color}
            onChange={e => set({ color: e.target.value })}
            aria-label="Colour"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', border: 'none', padding: 0 }}
          />
        </label>
        <input
          value={runner.name}
          maxLength={32}
          readOnly={access === 'muted'}
          onChange={e => set({ name: e.target.value })}
          aria-label="Name"
          style={{ flex: 1, minWidth: 0, border: 'none', background: 'none', padding: '2px 0', fontWeight: 700, fontSize: 14, color: runner.color }}
        />
        <select
          value={runner.mode}
          onChange={e => set({ mode: e.target.value as GhostRunner['mode'] })}
          aria-label="Behaviour"
          style={{ ...fieldStyle, borderRadius: 999, padding: '4px 10px' }}
        >
          {GHOST_MODES.map(m => <option key={m} value={m}>{MODE[m][0]}</option>)}
        </select>
        <Help label={MODE[runner.mode][0]} text={MODE[runner.mode][1]} />
        <ResetTo shown={runner.mode !== base.mode} label={MODE[base.mode][0]} onReset={() => set({ mode: base.mode })} />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <KeyField
          label={SETTING.selfReplyMs[0]}
          help={SETTING.selfReplyMs[2]}
          changed={runner.selfReplyMs !== base.selfReplyMs}
          resetLabel={`${base.selfReplyMs} ms`}
          onReset={() => set({ selfReplyMs: base.selfReplyMs })}
        >
          <NumberBox label={SETTING.selfReplyMs[0]} value={runner.selfReplyMs} unit="ms" onChange={v => set({ selfReplyMs: v ?? fallback.selfReplyMs })} />
        </KeyField>
        <KeyField
          label="Fastest"
          help={SETTING.fastestSelfMs[2]}
          changed={runner.fastestSelfMs !== base.fastestSelfMs}
          resetLabel={`${base.fastestSelfMs} ms`}
          onReset={() => set({ fastestSelfMs: base.fastestSelfMs })}
        >
          <NumberBox label={SETTING.fastestSelfMs[0]} value={runner.fastestSelfMs} unit="ms" onChange={v => set({ fastestSelfMs: v ?? 0 })} />
        </KeyField>
        <KeyField
          label="Variation"
          help={VARIATION_HELP}
          changed={variationChanged}
          resetLabel={`−${base.jitterFasterPercent}% / +${base.jitterSlowerPercent}%`}
          onReset={() => set({ jitterFasterPercent: base.jitterFasterPercent, jitterSlowerPercent: base.jitterSlowerPercent })}
        >
          <span style={{ display: 'flex', gap: 4 }}>
            <NumberBox label="Faster by, %" prefix="−" value={runner.jitterFasterPercent} unit="" digits={2} onChange={v => set({ jitterFasterPercent: v ?? 0 })} />
            <NumberBox label="Slower by, %" prefix="+" value={runner.jitterSlowerPercent} unit="%" digits={2} onChange={v => set({ jitterSlowerPercent: v ?? 0 })} />
          </span>
        </KeyField>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <GhostPresetPicker size={size} index={index} runner={runner} threadName={threadName} onApply={change => loadRunner(size, index, change)} />
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} style={buttonStyle}>
          {open ? 'Less' : 'More'}
        </button>
        {runner.ghostId && (
          <button
            type="button"
            onClick={() => { void copyText(ghostRef(runner.name, runner.ghostId!)) }}
            aria-label={`Copy reference to ${runner.name}`}
            style={{ ...quietButton, ...mono, fontSize: 11 }}
          >
            #{runner.ghostId}
          </button>
        )}
        {runner.ghostId ? (
          <>
            <SaveButton action="new" label="Save new" ghost={ghost} />
            <SaveButton action="update" label="Update" ghost={ghost} primary />
          </>
        ) : (
          <SaveButton action="new" label="Save" ghost={ghost} primary />
        )}
      </div>

      {open && <SettingGroups runner={runner} base={base} fallback={fallback} set={set} />}
      {open && runner.ghostId && (
        <button type="button" onClick={() => { void ghost.remove() }} style={{ ...quietButton, alignSelf: 'flex-start', color: 'var(--danger)' }}>
          Delete #{runner.ghostId}
        </button>
      )}
    </section>
  )
}

function Setups({ size }: { size: GhostSize }) {
  const { active: bySize, saved } = useGhostStore()
  const active = bySize[size]
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [bad, setBad] = useState(false)
  const nameId = useId()
  const importId = useId()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 12, borderTop: '1px solid var(--thread-line)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} style={buttonStyle}>
          Setups{saved.length > 0 ? ` (${saved.length})` : ''} {open ? '▴' : '▾'}
        </button>
        <button type="button" onClick={() => { void copyText(exportConfig(active)) }} style={buttonStyle}>Copy</button>
        <button type="button" onClick={() => loadGhostConfig(size, defaultConfig(size))} style={{ ...quietButton, marginLeft: 'auto' }}>Reset</button>
      </div>
      {open && (
        <>
          {saved.map(s => (
            <div key={s.name} style={rowStyle}>
              <button type="button" onClick={() => loadGhostConfig(size, s.config)} style={{ ...quietButton, color: 'var(--foreground)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                {s.config.runners.slice(0, size - 1).map((r, i) => <span key={i} aria-hidden style={{ width: 10, height: 10, borderRadius: '50%', background: r.color }} />)}
                {s.name}
              </button>
              <button type="button" onClick={() => forgetGhostConfig(s.name)} aria-label={`Forget ${s.name}`} style={quietButton}>✕</button>
            </div>
          ))}
          <form onSubmit={e => { e.preventDefault(); saveGhostConfig(size, name); setName('') }} style={{ display: 'flex', gap: 8 }}>
            <input id={nameId} value={name} onChange={e => setName(e.target.value)} maxLength={32} placeholder="Name" aria-label="Setup name" style={{ ...fieldStyle, flex: 1, minWidth: 0, height: 32, boxSizing: 'border-box' }} />
            <button type="submit" style={buttonStyle}>Save setup</button>
          </form>
          <form
            onSubmit={e => {
              e.preventDefault()
              const config = importConfig(text)
              if (!config) return setBad(true)
              loadGhostConfig(size, config)
              setText('')
            }}
            style={{ display: 'flex', gap: 8 }}
          >
            <input
              id={importId}
              value={text}
              onChange={e => { setText(e.target.value); setBad(false) }}
              placeholder="ghosts:…"
              aria-label="Paste a setup"
              aria-invalid={bad}
              style={{ ...fieldStyle, ...mono, flex: 1, minWidth: 0, height: 32, boxSizing: 'border-box', borderColor: bad ? 'var(--danger)' : 'var(--thread-line)' }}
            />
            <button type="submit" style={buttonStyle}>Load</button>
          </form>
        </>
      )}
    </div>
  )
}

function GhostCountSwitch({ value }: { value: GhostCount }) {
  return (
    <span role="group" aria-label="Ghosts" style={{ display: 'inline-flex', padding: 2, gap: 2, borderRadius: 8, background: 'var(--card)', border: '1px solid var(--thread-line)' }}>
      {([1, 2] as const).map(count => (
        <button
          key={count}
          type="button"
          aria-pressed={value === count}
          onClick={() => setNoCountingGhosts(count)}
          style={{
            border: 'none', borderRadius: 6, padding: '2px 11px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
            background: value === count ? 'var(--foreground)' : 'none',
            color: value === count ? 'var(--background)' : 'var(--muted-foreground)',
          }}
        >
          {count}
        </button>
      ))}
    </span>
  )
}

export default function GhostsPanel({ runners, threadName, access, username }: { runners: number; threadName: string; access: GhostAccess; username?: string }) {
  const practice = usePractice()
  const size: GhostSize = runners === 2 ? 3 : 2
  const active = useGhostStore().active[size]
  useOwnCloneByDefault(size, runners, threadName, access, username)
  const running = practice === 'running'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {threadName === NO_COUNTING_THREAD && <GhostCountSwitch value={runners as GhostCount} />}
        <button
          type="button"
          disabled={practice === 'unavailable'}
          onClick={running ? stopPractice : startPractice}
          style={{
            marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, height: 36, padding: '0 16px',
            border: running ? '1px solid var(--thread-line)' : 'none', borderRadius: 9, fontWeight: 700, fontSize: 13,
            cursor: practice === 'unavailable' ? 'default' : 'pointer', opacity: practice === 'unavailable' ? 0.5 : 1,
            background: running ? 'var(--card)' : 'var(--thread-accent)',
            color: running ? 'var(--foreground)' : 'var(--background)',
          }}
        >
          <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12"><path d={running ? 'M2 2h8v8H2z' : 'M2.5 1.5v9l8-4.5z'} fill="currentColor" /></svg>
          {running ? 'Stop' : 'Start'}
        </button>
      </div>
      {active.runners.slice(0, runners).map((runner, i) => (
        <RunnerEditor key={i} size={size} index={i as 0 | 1} runner={runner} threadName={threadName} access={access} />
      ))}
      <Setups size={size} />
    </div>
  )
}
