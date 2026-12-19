import { describe, expect, it } from 'vitest'
import { findActiveMacroEntry, findToggleMacroEntry, type ActiveMacroRuntime } from './macroRuntime'
import type { MacroEntry, MacroEntryPayload, MacroEntryType } from './macroUtils'

let nextId = 1
const entry = (triggerKey: string, macroType: MacroEntryType, payloadJson: MacroEntryPayload = {}): MacroEntry =>
  ({ id: nextId++, triggerKey, macroType, payloadJson })
const types = (triggerKey: string, c: string) => entry(triggerKey, 'CHAR_INSERT', { char: c })

const runtimeOf = (entries: MacroEntry[]): ActiveMacroRuntime => ({
  source: 'thread', enabled: true, macroPresetId: 1, macroPresetVersionId: 1, macroPresetVersionNumber: 1, entries,
})

const typed = (entries: MacroEntry[], key: string, code: string) => {
  const found = findActiveMacroEntry(runtimeOf(entries), key, code)
  return found ? (found.payloadJson as { char?: string }).char ?? found.macroType : null
}

describe('findActiveMacroEntry', () => {
  it('matches what a QWERTY key types', () => {
    expect(typed([types('q', '6'), types('o', '1')], 'q', 'KeyQ')).toBe('6')
    expect(typed([entry('space', 'SUBMIT')], ' ', 'Space')).toBe('SUBMIT')
  })

  it('uses the character a Dvorak key types, whatever the entry order', () => {
    const preset = [types('o', '1'), types('r', '9'), types('q', '6')]
    expect(typed(preset, 'r', 'KeyO')).toBe('9')
    expect(typed(preset, 'o', 'KeyS')).toBe('1')
    expect(typed(preset, 'q', 'KeyX')).toBe('6')
  })

  it('never fires a letter from the key that types another character', () => {
    expect(typed([types('q', '6')], "'", 'KeyQ')).toBeNull()
  })

  it('falls back to the QWERTY letter on non-Latin layouts', () => {
    expect(typed([types('q', '6')], 'й', 'KeyQ')).toBe('6')
    expect(typed([types('q', '6')], 'Dead', 'KeyQ')).toBe('6')
  })

  it('keeps digit triggers on the number row under AZERTY', () => {
    expect(typed([types('1', '7')], '&', 'Digit1')).toBe('7')
    expect(typed([types('1', '7'), types('&', '3')], '&', 'Digit1')).toBe('3')
  })

  it('matches physical key names', () => {
    expect(typed([types('numpad3', '9')], '3', 'Numpad3')).toBe('9')
    expect(typed([types('3', '5'), types('numpad3', '9')], '3', 'Numpad3')).toBe('9')
    expect(typed([entry('shiftleft', 'SUBMIT')], 'Shift', 'ShiftLeft')).toBe('SUBMIT')
  })

  it('does nothing while macros are off', () => {
    expect(findActiveMacroEntry({ ...runtimeOf([types('q', '6')]), enabled: false }, 'q', 'KeyQ')).toBeUndefined()
  })
})

describe('findToggleMacroEntry', () => {
  it('finds the toggle even while macros are off', () => {
    const runtime = { ...runtimeOf([types('-', '1'), entry('}', 'TOGGLE')]), enabled: false }
    expect(findToggleMacroEntry(runtime, '}', 'BracketRight')?.macroType).toBe('TOGGLE')
    expect(findToggleMacroEntry(runtime, '-', 'Minus')).toBeUndefined()
  })
  it('keeps the number row and the numpad apart', () => {
    const preset = [types('1', 'a'), types('numpad1', 'b'), types('digit2', 'c')]
    expect(typed(preset, '1', 'Numpad1')).toBe('b')
    expect(typed(preset, '1', 'Digit1')).toBe('a')
    expect(typed(preset, '2', 'Digit2')).toBe('c')
    expect(typed(preset, '2', 'Numpad2')).toBeNull()
    expect(typed([types('1', 'a')], '1', 'Numpad1')).toBe('a')
  })
})
