'use client'

import type { CSSProperties } from 'react'
import { ArrowBigUp, ArrowRight } from 'lucide-react'
import type { DrawnKey, KeyboardPlan, KeyEffect } from '@/lib/keyboardMap'
import KeyGlyphs from './KeyGlyphs'

const KEY_HEIGHT = 36
const GAP = 3
const PAD_COLUMN = 32

const tint = 'color-mix(in oklch, var(--primary) 18%, transparent)'

function PowerIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
      <path d="M12 3v9M6.3 7a8 8 0 1 0 11.4 0" />
    </svg>
  )
}

function lookOf(effect: KeyEffect | null): CSSProperties {
  if (!effect) return { background: 'transparent', border: '1px solid var(--border)', color: 'var(--muted-foreground)', fontWeight: 400 }
  if (effect.kind === 'char') return { background: tint, border: '1px solid var(--primary)', color: 'var(--foreground)', fontWeight: 700 }
  if (effect.kind === 'toggle') return { background: 'transparent', border: '1px dashed var(--primary)', color: 'var(--primary)', fontWeight: 700 }
  if (effect.kind === 'submit') return { background: 'var(--success)', border: '1px solid var(--success)', color: 'var(--background)', fontWeight: 700 }
  if (effect.kind === 'submit_action') return { background: 'linear-gradient(135deg, var(--success) 50%, var(--foreground) 50%)', border: '1px solid var(--foreground)', color: 'var(--background)', fontWeight: 700 }
  return { background: 'var(--foreground)', border: '1px solid var(--foreground)', color: 'var(--background)', fontWeight: 700 }
}

function fontSizeFor(text: string, mapped: boolean): number {
  const n = Array.from(text).length
  if (!mapped) return n > 2 ? 10 : 13
  if (n <= 1) return 17
  if (n <= 3) return 13
  return 10
}

const corner: CSSProperties = { position: 'absolute', fontSize: 10, lineHeight: 1, color: 'var(--muted-foreground)', fontWeight: 400 }

type Interaction = { onKeyClick?: (k: DrawnKey) => void; listening?: string | null }

function Key({ k, style, onKeyClick, listening }: { k: DrawnKey; style?: CSSProperties } & Interaction) {
  const effect = k.effect
  const main = effect ? (effect.kind === 'toggle' ? '' : effect.text) : k.shown
  const name = k.code === 'Space' ? 'Space' : k.shown
  const title = [effect && (name ? `${name}: ${effect.title}` : effect.title), k.shifted && `Shift+${name}: ${k.shifted.title}`]
    .filter(Boolean)
    .join('\n')
  const look = lookOf(effect ?? (k.shifted?.kind === 'toggle' ? k.shifted : null))
  const Tag = onKeyClick ? 'button' : 'span'
  return (
    <Tag
      {...(onKeyClick ? { type: 'button' as const, onClick: () => onKeyClick(k), 'aria-pressed': listening === k.code } : {})}
      className={listening === k.code ? 'cgg-listen' : undefined}
      title={title || undefined}
      style={{
        padding: 0, cursor: onKeyClick ? 'pointer' : undefined,
        position: 'relative', height: KEY_HEIGHT, boxSizing: 'border-box', borderRadius: 6, minWidth: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', whiteSpace: 'nowrap',
        fontFamily: 'var(--font-geist-mono), monospace', fontSize: fontSizeFor(main, !!effect), ...look, ...style,
      }}
    >
      {effect && k.shown.trim() && <span style={{ ...corner, top: 2, left: 3 }}>{k.shown}</span>}
      {effect?.kind === 'toggle' || (!effect && k.shifted?.kind === 'toggle') ? <PowerIcon /> : effect?.glyphs.length ? <KeyGlyphs effect={effect} size={17} /> : main}
      {k.shifted && k.shifted.kind !== 'toggle' && <span style={{ ...corner, top: 2, right: 3, color: 'var(--primary)', fontWeight: 700 }}>{k.shifted.glyphs.length ? <KeyGlyphs effect={k.shifted} size={10} /> : k.shifted.text}</span>}
      {k.shifted && <ArrowBigUp size={10} strokeWidth={2.5} aria-hidden="true" style={{ ...corner, bottom: 2, right: 3 }} />}
    </Tag>
  )
}

function Block({ keys, columns, rows, ...interaction }: { keys: DrawnKey[]; columns: number; rows: number } & Interaction) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, ${PAD_COLUMN}px)`, gridTemplateRows: `repeat(${rows}, ${KEY_HEIGHT}px)`, gap: GAP }}>
      {keys.map(k => <Key key={k.code} k={k} style={{ gridArea: k.area, height: 'auto' }} {...interaction} />)}
    </div>
  )
}

function looseKey(shown: string, effect: KeyEffect | null): DrawnKey {
  return { code: shown, key: shown, label: shown, width: 1, shown, effect, shifted: null, trigger: null }
}

export default function MacroKeyboard({ plan, label, ...interaction }: { plan: KeyboardPlan; label: string } & Interaction) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '12px 18px' }}>
        <div role={interaction.onKeyClick ? 'group' : 'img'} aria-label={label} style={{ flex: '1 1 340px', maxWidth: 580, display: 'flex', flexDirection: 'column', gap: GAP }}>
          {plan.rows.map((row, i) => (
            <div key={i} style={{ display: 'flex', gap: GAP }}>
              {row.map(k => <Key key={k.code} k={k} style={{ flex: `${k.width} 1 0` }} {...interaction} />)}
              {i === plan.rows.length - 1 && <span style={{ flex: '4.5 1 0' }} />}
            </div>
          ))}
        </div>
        {(plan.numpad || plan.arrows) && (
          <div style={{ display: 'flex', gap: 18, alignItems: 'flex-end' }}>
            {plan.arrows && <Block keys={plan.arrows} columns={3} rows={2} {...interaction} />}
            {plan.numpad && <Block keys={plan.numpad} columns={4} rows={5} {...interaction} />}
          </div>
        )}
      </div>
      {plan.others.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 20px' }}>
          {plan.others.map((o, i) => (
            <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Key k={looseKey(o.trigger, null)} style={{ padding: '0 9px', minWidth: 36 }} />
              <ArrowRight size={14} strokeWidth={2.25} aria-label="types" style={{ flex: 'none', color: 'var(--muted-foreground)' }} />
              <Key k={looseKey('', o.effect)} style={{ padding: '0 9px', minWidth: 36 }} />
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
