import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GhostConfig, GhostRunner, GhostSize } from './ghostConfig'

const settings = vi.hoisted(() => ({ current: {} as Record<number, GhostConfig> }))

vi.mock('./ghostConfig', async importOriginal => {
  const actual = await importOriginal<typeof import('./ghostConfig')>()
  return { ...actual, getGhostConfig: (size: GhostSize) => settings.current[size] ?? actual.defaultConfig(size) }
})

import { defaultConfig } from './ghostConfig'
import {
  parseCount, practiceJudged, practiceReplyFor, practiceSent, practiceStruck, setPracticeHost, splitCount, startPractice, stopPractice,
  type PracticeHost, type PracticePost,
} from './ghosts'

const BASE = 18_163_333
const REACT_MS = 200

function quiet(change: Partial<GhostRunner> = {}): Partial<GhostRunner> {
  return {
    jitterFasterPercent: 0, jitterSlowerPercent: 0, transitionBumpPercent: 0, reactMs: REACT_MS, reactPerLatePercent: 0,
    anticipateWindowMs: 0, keepGoingPercent: 0, maxStrikes: 2, ...change,
  }
}

function useRunners(size: GhostSize, ...changes: Partial<GhostRunner>[]): void {
  const runners = defaultConfig(size).runners.map((r, i) => ({ ...r, ...quiet(changes[i] ?? changes[0]) })) as GhostConfig['runners']
  settings.current = { ...settings.current, [size]: { runners } }
}

type Practice = { shown: PracticePost[]; stopped: ReturnType<typeof vi.fn>; ghostCounts: () => [number | null, boolean, string][] }

function practise({ rotation = 2, fakeStrikes = false, base = BASE } = {}): Practice {
  const shown: PracticePost[] = []
  const stopped = vi.fn()
  const host: PracticeHost = {
    rule: { rotation, wait: 0 }, base: () => base, me: 'me', myName: () => 'pull', fakeStrikes,
    show: post => { shown.push(post) }, counted: () => {}, started: () => {}, stopped,
  }
  setPracticeHost(host)
  startPractice()
  return { shown, stopped, ghostCounts: () => shown.filter(p => p.n !== null).map(p => [p.n, p.valid, p.author!.id]) }
}

const say = (n: number) => practiceSent(n.toLocaleString('en-US'))
const wait = (ms: number) => vi.advanceTimersByTime(ms)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-18T12:00:00Z'))
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  settings.current = {}
})

afterEach(() => {
  setPracticeHost(null)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('reading counts', () => {
  it.each([
    ['18,163,335', 18163335],
    ['18 163 335 nice', 18163335],
    ['  42', 42],
    ['181634', 181634],
    ['7 days', 7],
  ])('%s is %s', (text, n) => expect(parseCount(text)).toBe(n))

  it.each(['hello', '', ', 12', '99999999999999999999'])('%j is not a count', text => expect(parseCount(text)).toBeNull())

  it('splits the count from the rest of the post', () => {
    expect(splitCount('18,163,335 🎉 pull 🎉')).toEqual({ count: '18,163,335', rest: '🎉 pull 🎉' })
    expect(splitCount('gg')).toBeNull()
  })
})

describe('one ghost in a real double thread', () => {
  beforeEach(() => useRunners(2, { mode: 'patient' }))

  it('answers each of your counts with the next number', () => {
    const run = practise()
    say(BASE + 2)
    wait(REACT_MS)
    say(BASE + 4)
    wait(REACT_MS)
    expect(run.ghostCounts()).toEqual([[BASE + 3, true, 'practice-ghost-1'], [BASE + 5, true, 'practice-ghost-1']])
  })

  it('takes your first count after Start as the starting point, wherever the thread was', () => {
    const run = practise({ base: BASE })
    say(BASE + 2)
    wait(REACT_MS)
    expect(run.ghostCounts()).toEqual([[BASE + 3, true, 'practice-ghost-1']])
  })

  it('lets your next real count stand when you jump ahead of its post, and strikes its late one', () => {
    const run = practise()
    say(BASE + 2)
    wait(REACT_MS / 2)
    say(BASE + 4)
    wait(REACT_MS * 3)
    expect(run.ghostCounts()).toEqual([[BASE + 3, false, 'practice-ghost-1'], [BASE + 5, true, 'practice-ghost-1']])
  })

  it('ignores a typo, which the server strikes anyway', () => {
    const run = practise()
    say(BASE + 2)
    wait(REACT_MS)
    say(181_634)
    wait(REACT_MS * 3)
    say(BASE + 4)
    wait(REACT_MS)
    expect(run.ghostCounts()).toEqual([[BASE + 3, true, 'practice-ghost-1'], [BASE + 5, true, 'practice-ghost-1']])
  })

  it('never fakes a strike', () => {
    practise()
    say(BASE + 2)
    wait(REACT_MS / 2)
    say(BASE + 4)
    say(181_634)
    expect(practiceStruck(BASE + 4)).toBe(false)
    expect(practiceStruck(181_634)).toBe(false)
    expect(practiceJudged(BASE + 2)).toBe(false)
  })

  it('records how long you took since the post before', () => {
    practise()
    say(BASE + 2)
    wait(REACT_MS)
    wait(150)
    say(BASE + 4)
    expect(practiceReplyFor(BASE + 4)).toBe(150)
  })
})

describe('No Counting', () => {
  beforeEach(() => useRunners(2, { mode: 'patient' }))

  it('never strikes your first count', () => {
    practise({ fakeStrikes: true, base: 0 })
    say(270)
    expect(practiceJudged(270)).toBe(true)
    expect(practiceStruck(270)).toBe(false)
  })

  it('strikes a count that is not exactly the next one, and the ghost carries on from the last good count', () => {
    const run = practise({ fakeStrikes: true, base: 0 })
    say(268)
    wait(REACT_MS / 2)
    say(270)
    wait(REACT_MS)
    expect(practiceStruck(270)).toBe(true)
    expect(run.ghostCounts()).toEqual([[269, true, 'practice-ghost-1']])
    say(270)
    expect(practiceStruck(270)).toBe(false)
  })
})

describe('two ghosts', () => {
  beforeEach(() => useRunners(3, { mode: 'patient' }))

  it('take the next two numbers in turn, then wait for you', () => {
    const run = practise({ rotation: 3 })
    say(BASE + 3)
    wait(REACT_MS * 5)
    expect(run.ghostCounts()).toEqual([[BASE + 4, true, 'practice-ghost-1'], [BASE + 5, true, 'practice-ghost-2']])
  })
})

describe('metronome', () => {
  it('keeps posting on its beat without you, and stops after its wrong counts in a row', () => {
    useRunners(2, { mode: 'strict', selfReplyMs: 400, fastestSelfMs: 400, maxStrikes: 2 })
    const run = practise()
    say(BASE + 2)
    wait(10_000)
    expect(run.ghostCounts()).toEqual([
      [BASE + 3, true, 'practice-ghost-1'],
      [BASE + 5, false, 'practice-ghost-1'],
      [BASE + 5, false, 'practice-ghost-1'],
    ])
  })
})

describe('stopping', () => {
  it('cancels everything still planned', () => {
    useRunners(2, { mode: 'patient' })
    const run = practise()
    say(BASE + 2)
    stopPractice()
    wait(REACT_MS * 5)
    expect(run.ghostCounts()).toEqual([])
    expect(run.stopped).toHaveBeenCalledOnce()
  })

  it('ignores your counts once stopped', () => {
    useRunners(2, { mode: 'patient' })
    const run = practise()
    stopPractice()
    say(BASE + 2)
    wait(REACT_MS * 5)
    expect(run.ghostCounts()).toEqual([])
  })
})
