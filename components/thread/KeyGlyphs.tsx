'use client'

import {
  ArrowDown, ArrowLeft, ArrowLeftToLine, ArrowRight, ArrowRightToLine, ArrowUp,
  ChevronUp, ClipboardPaste, Copy, CornerDownLeft, Delete, TextSelect,
  type LucideIcon,
} from 'lucide-react'
import type { Glyph, KeyEffect } from '@/lib/keyboardMap'

const ICON: Record<Glyph, LucideIcon> = {
  enter: CornerDownLeft,
  backspace: Delete,
  delete: Delete,
  ctrl: ChevronUp,
  left: ArrowLeft,
  right: ArrowRight,
  up: ArrowUp,
  down: ArrowDown,
  home: ArrowLeftToLine,
  end: ArrowRightToLine,
  select: TextSelect,
  copy: Copy,
  paste: ClipboardPaste,
}

export default function KeyGlyphs({ effect, size }: { effect: KeyEffect; size: number }) {
  const many = effect.glyphs.length > 1 || effect.times > 1
  const px = many ? Math.round(size * 0.75) : size
  return (
    <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', gap: 0 }}>
      {effect.glyphs.map((g, i) => {
        const Icon = ICON[g]
        const small = g === 'ctrl' ? Math.round(px * 0.7) : px
        return (
          <Icon
            key={i}
            size={small}
            strokeWidth={2.5}
            style={{ flex: 'none', transform: g === 'delete' ? 'scaleX(-1)' : undefined }}
          />
        )
      })}
      {effect.times > 1 && <span style={{ fontSize: Math.max(7, Math.round(size * 0.7)), fontWeight: 700, lineHeight: 1 }}>{effect.times}</span>}
    </span>
  )
}
