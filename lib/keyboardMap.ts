import { findActiveMacroEntry, type ActiveMacroRuntime } from './macroRuntime'
import {
  ACTION_LABEL,
  COMBO_LABEL,
  normalizeMacroTriggerKey,
  triggerLabel,
  type MacroActionType,
  type MacroComboId,
  type MacroEntry,
} from './macroUtils'

export type LayoutMap = ReadonlyMap<string, string>

export type PhysicalKey = {
  code: string
  key: string
  label: string
  width: number
  area?: string
}

export type Glyph = 'enter' | 'backspace' | 'delete' | 'ctrl' | 'left' | 'right' | 'up' | 'down' | 'home' | 'end' | 'select' | 'copy' | 'paste'

export type KeyEffect = {
  kind: 'char' | 'submit' | 'submit_action' | 'action' | 'toggle' | 'combo'
  text: string
  title: string
  glyphs: Glyph[]
  times: number
}

export type DrawnKey = PhysicalKey & {
  shown: string
  effect: KeyEffect | null
  shifted: KeyEffect | null
  trigger: string | null
}

export type KeyboardPlan = {
  rows: DrawnKey[][]
  numpad: DrawnKey[] | null
  arrows: DrawnKey[] | null
  others: { trigger: string; effect: KeyEffect }[]
}

const char = (code: string, key: string): PhysicalKey => ({ code, key, label: key, width: 1 })
const named = (code: string, key: string, label: string, width: number): PhysicalKey => ({ code, key, label, width })
const placed = (code: string, key: string, label: string, area: string): PhysicalKey => ({ code, key, label, width: 1, area })

const letters = (codes: string) => codes.split('').map(c => char(`Key${c.toUpperCase()}`, c))

export const MAIN_ROWS: PhysicalKey[][] = [
  [
    char('Backquote', '`'),
    ...'1234567890'.split('').map(d => char(`Digit${d}`, d)),
    char('Minus', '-'),
    char('Equal', '='),
  ],
  [...letters('qwertyuiop'), char('BracketLeft', '['), char('BracketRight', ']'), char('Backslash', '\\')],
  [...letters('asdfghjkl'), char('Semicolon', ';'), char('Quote', "'"), named('Enter', 'Enter', 'Enter', 2.1)],
  [
    named('ShiftLeft', 'Shift', 'Shift', 1.5),
    ...letters('zxcvbnm'),
    char('Comma', ','),
    char('Period', '.'),
    char('Slash', '/'),
    named('ShiftRight', 'Shift', 'Shift', 1.6),
  ],
  [named('AltLeft', 'Alt', 'Alt', 1.5), named('Space', ' ', '', 7)],
]

export const NUMPAD: PhysicalKey[] = [
  placed('NumLock', 'NumLock', 'Num', '1 / 1'),
  placed('NumpadDivide', '/', '/', '1 / 2'),
  placed('NumpadMultiply', '*', '*', '1 / 3'),
  placed('NumpadSubtract', '-', '-', '1 / 4'),
  placed('Numpad7', '7', '7', '2 / 1'),
  placed('Numpad8', '8', '8', '2 / 2'),
  placed('Numpad9', '9', '9', '2 / 3'),
  placed('NumpadAdd', '+', '+', '2 / 4 / 4 / 5'),
  placed('Numpad4', '4', '4', '3 / 1'),
  placed('Numpad5', '5', '5', '3 / 2'),
  placed('Numpad6', '6', '6', '3 / 3'),
  placed('Numpad1', '1', '1', '4 / 1'),
  placed('Numpad2', '2', '2', '4 / 2'),
  placed('Numpad3', '3', '3', '4 / 3'),
  placed('NumpadEnter', 'Enter', '↵', '4 / 4 / 6 / 5'),
  placed('Numpad0', '0', '0', '5 / 1 / 6 / 3'),
  placed('NumpadDecimal', '.', '.', '5 / 3'),
]

export const ARROWS: PhysicalKey[] = [
  placed('ArrowUp', 'ArrowUp', '↑', '1 / 2'),
  placed('ArrowLeft', 'ArrowLeft', '←', '2 / 1'),
  placed('ArrowDown', 'ArrowDown', '↓', '2 / 2'),
  placed('ArrowRight', 'ArrowRight', '→', '2 / 3'),
]

const SHIFTED: Record<string, string> = {
  '`': '~', '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
  '-': '_', '=': '+', '[': '{', ']': '}', '\\': '|', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?',
}

const ACTION_GLYPH: Record<MacroActionType, string> = {
  BACKSPACE: '⌫', DELETE: '⌦', CTRL_BACKSPACE: '^⌫',
  LEFT: '←', RIGHT: '→', UP: '↑', DOWN: '↓',
  HOME: '⇤', END: '⇥', SELECT_ALL: '^A', COPY: '^C', PASTE: '^V',
}

const ACTION_GLYPHS: Record<MacroActionType, Glyph[]> = {
  BACKSPACE: ['backspace'], DELETE: ['delete'], CTRL_BACKSPACE: ['ctrl', 'backspace'],
  LEFT: ['left'], RIGHT: ['right'], UP: ['up'], DOWN: ['down'],
  HOME: ['home'], END: ['end'], SELECT_ALL: ['select'], COPY: ['copy'], PASTE: ['paste'],
}

const COMBO_GLYPHS: Record<MacroComboId, Glyph[]> = {
  SELECT_ALL_COPY: ['select', 'copy'],
  SELECT_ALL_PASTE: ['select', 'paste'],
}

const COMBO_GLYPH: Record<MacroComboId, string> = {
  SELECT_ALL_COPY: '^A^C',
  SELECT_ALL_PASTE: '^A^V',
}

function repeated(glyph: string, times: number): string {
  if (times <= 1) return glyph
  if (times <= 3 && Array.from(glyph).length === 1) return glyph.repeat(times)
  return `${glyph}${times}`
}

type Payload = { char?: string; action?: MacroActionType; repeat?: number; comboId?: MacroComboId }

export function effectOf(entry: MacroEntry): KeyEffect {
  const p = (entry.payloadJson ?? {}) as Payload
  const times = Number(p.repeat ?? 1) || 1
  const action = p.action && ACTION_GLYPH[p.action] ? p.action : 'BACKSPACE'
  const actionTitle = `${ACTION_LABEL[action]}${times > 1 ? ` x${times}` : ''}`
  switch (entry.macroType) {
    case 'CHAR_INSERT': return { kind: 'char', text: p.char ?? '', title: p.char ?? '', glyphs: [], times: 1 }
    case 'SUBMIT': return { kind: 'submit', text: '↵', title: 'Submit', glyphs: ['enter'], times: 1 }
    case 'SUBMIT_ACTION': return { kind: 'submit_action', text: `↵${repeated(ACTION_GLYPH[action], times)}`, title: `Submit, ${actionTitle}`, glyphs: ACTION_GLYPHS[action], times }
    case 'ACTION': return { kind: 'action', text: repeated(ACTION_GLYPH[action], times), title: actionTitle, glyphs: ACTION_GLYPHS[action], times }
    case 'TOGGLE': return { kind: 'toggle', text: '', title: 'Macros on/off', glyphs: [], times: 1 }
    case 'COMBO': {
      const combo = p.comboId && COMBO_GLYPH[p.comboId] ? p.comboId : 'SELECT_ALL_PASTE'
      return { kind: 'combo', text: COMBO_GLYPH[combo], title: COMBO_LABEL[combo], glyphs: COMBO_GLYPHS[combo], times: 1 }
    }
  }
}

function typedBy(key: PhysicalKey, layout: LayoutMap | null): string {
  if (key.label !== key.key || key.key.length !== 1) return key.key
  return layout?.get(key.code) ?? key.key
}

export function triggerOfKey(key: DrawnKey): string {
  const byCode = ['ShiftLeft', 'ShiftRight', 'AltLeft', 'NumLock'].includes(key.code) || key.code.startsWith('Numpad') || key.code.startsWith('Digit')
  if (byCode) return normalizeMacroTriggerKey(key.code)
  return normalizeMacroTriggerKey(key.key.length === 1 && key.key !== ' ' ? key.shown : key.key)
}

export function planKeyboard(entries: MacroEntry[], layout: LayoutMap | null, full = false): KeyboardPlan {
  const runtime: ActiveMacroRuntime = {
    source: 'thread', enabled: true, macroPresetId: null, macroPresetVersionId: null, macroPresetVersionNumber: null, entries,
  }
  const used = new Set<MacroEntry>()

  const draw = (key: PhysicalKey): DrawnKey => {
    const typed = typedBy(key, layout)
    const entry = findActiveMacroEntry(runtime, typed, key.code)
    const shift = SHIFTED[typed]
    const shiftEntry = shift ? findActiveMacroEntry(runtime, shift, key.code) : undefined
    const shiftOwn = shiftEntry && normalizeMacroTriggerKey(shiftEntry.triggerKey) === shift ? shiftEntry : undefined
    if (entry) used.add(entry)
    if (shiftOwn) used.add(shiftOwn)
    return {
      ...key,
      shown: key.label === key.key && key.key.length === 1 ? typed : key.label,
      effect: entry ? effectOf(entry) : null,
      shifted: shiftOwn ? effectOf(shiftOwn) : null,
      trigger: entry ? triggerLabel(entry.triggerKey) : null,
    }
  }

  const rows = MAIN_ROWS.map(row => row.map(draw))
  const numpad = NUMPAD.map(draw)
  const arrows = ARROWS.map(draw)
  const others = entries
    .filter(e => !used.has(e))
    .map(e => ({ trigger: triggerLabel(e.triggerKey), effect: effectOf(e) }))
  const triggers = entries.map(e => normalizeMacroTriggerKey(e.triggerKey))
  const uses = (...prefixes: string[]) => triggers.some(t => prefixes.some(p => t.startsWith(p)))

  return {
    rows,
    numpad: full || uses('numpad', 'numlock') ? numpad : null,
    arrows: full || uses('arrow') ? arrows : null,
    others,
  }
}

type KeyboardApi = { getLayoutMap?: () => Promise<LayoutMap> }

export async function readLayoutMap(): Promise<LayoutMap | null> {
  if (typeof navigator === 'undefined') return null
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardApi }).keyboard
  if (!keyboard?.getLayoutMap) return null
  try {
    return await keyboard.getLayoutMap()
  } catch {
    return null
  }
}
