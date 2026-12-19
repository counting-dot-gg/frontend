'use client'

import type { CSSProperties } from 'react'
import { ArrowBigUp, CornerDownLeft, type LucideIcon } from 'lucide-react'
import type { DrawnKey, KeyboardPlan, KeyEffect } from '@/lib/keyboardMap'
import KeyGlyphs from './KeyGlyphs'

const UNIT = 15
const GAP = 2
const MAIN_WIDTH = 13 * UNIT + 12 * GAP

const SHORT: Record<string, LucideIcon> = { Shift: ArrowBigUp, Enter: CornerDownLeft, '↵': CornerDownLeft }

function lookOf(effect: KeyEffect | null): CSSProperties {
  if (!effect) return { background: 'var(--muted)', color: 'var(--muted-foreground)', fontWeight: 400 }
  if (effect.kind === 'char') return { background: 'var(--primary)', color: 'var(--primary-foreground)' }
  if (effect.kind === 'toggle') return { boxShadow: 'inset 0 0 0 1px var(--primary)', color: 'var(--primary)' }
  if (effect.kind === 'submit') return { background: 'var(--success)', color: 'var(--background)' }
  if (effect.kind === 'submit_action') return { background: 'linear-gradient(135deg, var(--success) 50%, var(--foreground) 50%)', color: 'var(--background)' }
  return { background: 'var(--foreground)', color: 'var(--background)' }
}

function Cap({ k, style }: { k: DrawnKey; style?: CSSProperties }) {
  const effect = k.effect ?? k.shifted
  const text = effect && effect.kind !== 'toggle' ? effect.text : k.shown
  const Short = !effect || effect.kind === 'toggle' ? SHORT[k.shown] : undefined
  return (
    <span
      title={effect ? `${k.code === 'Space' ? 'Space' : k.shown}: ${effect.title}` : undefined}
      style={{
        borderRadius: 3, minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: 'var(--font-geist-mono), monospace', fontWeight: 700, lineHeight: 1,
        fontSize: Array.from(text).length > 1 ? 7 : 10,
        ...lookOf(effect), ...style,
      }}
    >{Short ? <Short size={8} strokeWidth={2.5} aria-hidden="true" /> : effect?.glyphs.length ? <KeyGlyphs effect={effect} size={10} /> : text}</span>
  )
}

function Block({ keys, columns, rows }: { keys: DrawnKey[]; columns: number; rows: number }) {
  return (
    <span style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, ${UNIT}px)`, gridTemplateRows: `repeat(${rows}, ${UNIT}px)`, gap: GAP }}>
      {keys.map(k => <Cap key={k.code} k={k} style={{ gridArea: k.area }} />)}
    </span>
  )
}

function bound(k: DrawnKey) {
  return !!(k.effect || k.shifted)
}

export default function MiniKeyboard({ plan, label }: { plan: KeyboardPlan; label: string }) {
  const rows = plan.rows.filter((row, i) => i < plan.rows.length - 1 || row.some(bound))
  return (
    <span role="img" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8 }}>
      <span style={{ width: MAIN_WIDTH, display: 'flex', flexDirection: 'column', gap: GAP }}>
        {rows.map((row, i) => (
          <span key={i} style={{ display: 'flex', gap: GAP, height: UNIT }}>
            {row.map(k => <Cap key={k.code} k={k} style={{ flex: `${k.width} 1 0` }} />)}
            {i === plan.rows.length - 1 && <span style={{ flex: '4.5 1 0' }} />}
          </span>
        ))}
      </span>
      {plan.arrows && <Block keys={plan.arrows} columns={3} rows={2} />}
      {plan.numpad && <Block keys={plan.numpad} columns={4} rows={5} />}
    </span>
  )
}
