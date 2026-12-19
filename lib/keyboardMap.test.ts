import { describe, expect, it } from 'vitest'
import { effectOf, planKeyboard, type DrawnKey, type KeyboardPlan } from './keyboardMap'
import type { MacroEntry, MacroEntryPayload, MacroEntryType } from './macroUtils'

let nextId = 1
const entry = (triggerKey: string, macroType: MacroEntryType, payloadJson: MacroEntryPayload = {}): MacroEntry =>
  ({ id: nextId++, triggerKey, macroType, payloadJson })
const types = (triggerKey: string, c: string) => entry(triggerKey, 'CHAR_INSERT', { char: c })

const retsni = [
  entry(',', 'ACTION', { action: 'BACKSPACE' }),
  types(';', '9'), types('[', '5'), types('e', '8'), types('l', '7'), types('o', '1'),
  types('p', '3'), types('q', '6'), types('r', '9'), types('t', '0'), types('w', '7'),
  entry('space', 'SUBMIT_ACTION', { action: 'BACKSPACE', repeat: 2 }),
]

function find(plan: KeyboardPlan, code: string): DrawnKey {
  const all = [...plan.rows.flat(), ...(plan.numpad ?? []), ...(plan.arrows ?? [])]
  const key = all.find(k => k.code === code)
  if (!key) throw new Error(`no key ${code}`)
  return key
}

const dvorak = new Map([
  ['KeyQ', "'"], ['KeyW', ','], ['KeyE', '.'], ['KeyR', 'p'], ['KeyT', 'y'],
  ['KeyS', 'o'], ['KeyD', 'e'], ['KeyX', 'q'], ['KeyO', 'r'], ['KeyP', 'l'],
])

describe('planKeyboard', () => {
  it('puts each trigger on its QWERTY key without a layout map', () => {
    const plan = planKeyboard(retsni, null)
    expect(find(plan, 'KeyO').effect?.text).toBe('1')
    expect(find(plan, 'BracketLeft').effect?.text).toBe('5')
    expect(find(plan, 'Comma').effect?.text).toBe('⌫')
    expect(find(plan, 'Space').effect?.text).toBe('↵⌫⌫')
    expect(find(plan, 'KeyA').effect).toBeNull()
    expect(plan.numpad).toBeNull()
    expect(plan.others).toEqual([])
  })

  it('labels keys with what the layout types', () => {
    const plan = planKeyboard([types('o', '1')], dvorak)
    expect(find(plan, 'KeyS').shown).toBe('o')
    expect(find(plan, 'KeyS').effect?.text).toBe('1')
  })

  it('puts a trigger only on the key that types it', () => {
    const plan = planKeyboard(retsni, dvorak)
    expect(find(plan, 'KeyX').effect?.text).toBe('6')
    expect(find(plan, 'KeyQ').effect).toBeNull()
    expect(find(plan, 'KeyO').effect?.text).toBe('9')
    expect(find(plan, 'KeyS').effect?.text).toBe('1')
  })

  it('puts shifted symbols on their key', () => {
    const plan = planKeyboard([entry('}', 'TOGGLE'), types('5', '0')], null)
    expect(find(plan, 'BracketRight').effect).toBeNull()
    expect(find(plan, 'BracketRight').shifted?.kind).toBe('toggle')
    expect(find(plan, 'Digit5').effect?.text).toBe('0')
  })

  it('shows the numpad and arrows only when used', () => {
    const plan = planKeyboard([types('numpad3', '9'), entry('numpadadd', 'SUBMIT'), entry('arrowup', 'TOGGLE')], null)
    expect(find(plan, 'Numpad3').effect?.text).toBe('9')
    expect(find(plan, 'NumpadAdd').effect?.text).toBe('↵')
    expect(find(plan, 'ArrowUp').effect?.kind).toBe('toggle')
    expect(planKeyboard(retsni, null).arrows).toBeNull()
  })

  it('keeps the numpad hidden for number row triggers', () => {
    const plan = planKeyboard([types('5', '0'), entry('-', 'TOGGLE'), entry('.', 'SUBMIT')], null)
    expect(plan.numpad).toBeNull()
    expect(find(plan, 'Digit5').effect?.text).toBe('0')
  })

  it('lists triggers with no key on the map', () => {
    const plan = planKeyboard([entry('scrolllock', 'SUBMIT'), types('pad:1', '7'), types('e', '8')], null)
    expect(plan.others.map(o => [o.trigger, o.effect.text])).toEqual([['scrolllock', '↵'], ['Pad 1', '7']])
  })
})

describe('effectOf', () => {
  it('abbreviates actions and combos', () => {
    expect(effectOf(entry('a', 'ACTION', { action: 'BACKSPACE', repeat: 4 })).text).toBe('⌫4')
    expect(effectOf(entry('a', 'ACTION', { action: 'PASTE', repeat: 3 })).text).toBe('^V3')
    expect(effectOf(entry('a', 'COMBO', { comboId: 'SELECT_ALL_PASTE' })).text).toBe('^A^V')
    expect(effectOf(entry('a', 'SUBMIT_ACTION', { action: 'END' })).title).toBe('Submit, End')
  })
})
