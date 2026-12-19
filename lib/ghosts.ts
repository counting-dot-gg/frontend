import { useSyncExternalStore } from 'react'
import type { SyncRule } from './syncThreads'
import { getGhostConfig, type GhostRunner, type GhostSize } from './ghostConfig'
import { oneWayMs } from './serverClock'

export type Runner = { id: string; name: string; color: string }
export type PracticePost = {
  uuid: string
  text: string
  n: number | null
  valid: boolean
  author: Runner | null
  at: number
  replyMs: number | null
  info?: GhostPostInfo
}
export type PracticeHost = {
  rule: SyncRule
  base: () => number
  me: string
  myName: () => string
  fakeStrikes: boolean
  show: (post: PracticePost) => void
  counted: (count: { n: number; author: string; at: number }) => void
  started: () => void
  stopped: () => void
}

export type GhostPostKind = 'beat' | 'near beat' | 'just after you' | 'saw you' | 'waited' | 'retry' | 'first' | 'slip' | 'patient' | 'kept going'
export type GhostPostInfo = {
  kind: GhostPostKind
  number: number
  expectedNumber: number
  selfMs: number | null
  cycleMs: number
  beatVsYouMs: number | null
  jitterMs: number
  carryMs: number
  recoveryMs: number
  bumpMs?: number
  strikes: number
  firedAt: number
  settings: GhostRunner
  trace: string[]
}

type Plan = { kind: GhostPostKind; cycleMs: number; beatVsYouMs: number | null; jitterMs: number; carryMs: number; recoveryMs: number; bumpMs?: number }

const SPLIT = 100

type Ghost = {
  index: 0 | 1
  size: GhostSize
  id: string
  ownLast: number | null
  beatAt: number | null
  plan: Plan | null
  waiting: boolean
  carry: number
  recovering: boolean
  fastLeft: number
  sinceMistake: number | null
  wrong: { n: number; at: number } | null
  slipped: boolean
  strikes: number
  fire: ReturnType<typeof setTimeout> | null
  fireDue: number | null
  target: number | null
  trace: string[]
}

type Run = {
  host: PracticeHost
  order: string[]
  ghosts: Map<string, Ghost>
  last: number
  lastAuthor: string
  lastAt: number
  recent: string[]
  mine: number[]
  myLast: number | null
  sentReplies: Map<number, number | null>
  struck: Map<number, boolean>
  serial: number
  shownAt: number | null
  timers: Set<ReturnType<typeof setTimeout>>
}

const SELF_SAMPLES = 6
const SELF_MAX_MS = 3000
const INFO_KEEP = 500

let run: Run | null = null
let host: PracticeHost | null = null
const infos = new Map<string, GhostPostInfo>()
const listeners = new Set<() => void>()

const settingsOf = (p: Ghost): GhostRunner => getGhostConfig(p.size).runners[p.index]
const chance = (percent: number) => Math.random() * 100 < percent

function normal(): number {
  const u = 1 - Math.random()
  const v = Math.random()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

function wobble(ms: number, s: GhostRunner): number {
  const z = normal()
  const sigma = (z < 0 ? s.jitterFasterPercent : s.jitterSlowerPercent) / 100
  return ms * Math.exp(sigma * z) - ms
}

function reactionJitter(ms: number, s: GhostRunner): number {
  return ms * Math.exp((s.jitterSlowerPercent / 100) * Math.abs(normal())) - ms
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function later(r: Run, atMs: number, fn: () => void): ReturnType<typeof setTimeout> {
  const timer = setTimeout(() => {
    r.timers.delete(timer)
    if (run === r) fn()
  }, Math.max(0, atMs - Date.now()))
  r.timers.add(timer)
  return timer
}

function cancel(r: Run, timer: ReturnType<typeof setTimeout> | null): void {
  if (!timer) return
  clearTimeout(timer)
  r.timers.delete(timer)
}

const TRACE_KEEP = 30

function note(p: Ghost, text: string): void {
  const since = p.ownLast === null ? '' : `+${Math.round(Date.now() - p.ownLast)} `
  p.trace.push(`${since}${text}`)
  if (p.trace.length > TRACE_KEEP) p.trace.shift()
}

const inMs = (at: number) => `${Math.round(at - Date.now())}ms`

function arm(r: Run, p: Ghost, at: number, target: number | null, fn: () => void): void {
  cancel(r, p.fire)
  p.fireDue = at
  p.target = target
  p.fire = later(r, at, () => {
    p.fire = null
    p.fireDue = null
    fn()
  })
}

function tooLateToStop(r: Run, p: Ghost, plan: Plan): boolean {
  const target = p.target
  p.target = null
  if (target === null || canPost(r, p) === target || r.last < target) return false
  if (Date.now() - r.lastAt >= settingsOf(p).reactMs) return false
  note(p, `${r.last} landed ${Math.round(Date.now() - r.lastAt)}ms ago, too late to stop ${target}`)
  post(r, p, target, plan)
  reactLate(r, p, r.lastAt, 'retry')
  return true
}

function reactLate(r: Run, p: Ghost, t: number, kind: GhostPostKind): void {
  if (p.fire || canPost(r, p) === null) return
  const s = settingsOf(p)
  const jitterMs = reactionJitter(s.reactMs, s)
  p.waiting = false
  p.slipped = false
  fireAt(r, p, Math.max(Date.now(), t + s.reactMs + jitterMs), { kind, cycleMs: cycleOf(r, p), beatVsYouMs: null, jitterMs, carryMs: 0, recoveryMs: 0 })
}

function ownerAfter(r: Run, author: string): string {
  return r.order[(r.order.indexOf(author) + 1) % r.order.length]
}

function turnsUntil(r: Run, id: string): number {
  const from = r.order.indexOf(r.lastAuthor)
  return ((r.order.indexOf(id) - from + r.order.length) % r.order.length) || r.order.length
}

function predecessorOf(r: Run, id: string): string {
  return r.order[(r.order.indexOf(id) - 1 + r.order.length) % r.order.length]
}

function canPost(r: Run, p: Ghost): number | null {
  if (ownerAfter(r, r.lastAuthor) !== p.id) return null
  return r.host.rule.wait > 0 && r.recent.slice(-r.host.rule.wait).includes(p.id) ? null : r.last + 1
}

function wouldPost(r: Run, p: Ghost): number {
  return r.last + turnsUntil(r, p.id)
}

function runnerOf(p: Ghost): Runner {
  const s = settingsOf(p)
  return { id: p.id, name: s.name, color: s.color }
}

function yourCycle(r: Run): number | null {
  const gaps: number[] = []
  for (let i = 1; i < r.mine.length; i++) {
    const gap = r.mine[i] - r.mine[i - 1]
    if (gap > 0 && gap < SELF_MAX_MS) gaps.push(gap)
  }
  return median(gaps)
}

function cycleOf(r: Run, p: Ghost): number {
  const s = settingsOf(p)
  const yours = yourCycle(r)
  if (yours === null || s.mode === 'strict') return s.selfReplyMs
  return s.selfReplyMs + (yours - s.selfReplyMs) * (s.followPercent / 100)
}

function stampReply(r: Run, at: number): number | null {
  const reply = r.shownAt === null ? null : Math.max(0, Math.round(at - r.shownAt))
  r.shownAt = at
  return reply
}

export function practiceReplyFor(n: number | null): number | null {
  return run && n !== null ? run.sentReplies.get(n) ?? null : null
}

export function practiceSent(text: string): void {
  const r = run
  if (!r) return
  const n = parseCount(text)
  if (n === null) return
  const opening = r.myLast === null
  const expected = r.myLast === null ? null : r.myLast + r.order.length
  const wrong = !opening && (n !== r.last + 1 || (expected !== null && n !== expected))
  judge(r, n, wrong)
  if (wrong) mistake(r)
  const stands = !r.host.fakeStrikes && n === expected && n > r.last
  if (wrong && !stands) return
  const at = Date.now()
  r.myLast = n
  r.sentReplies.set(n, stampReply(r, at))
  if (r.sentReplies.size > INFO_KEEP) r.sentReplies.delete(r.sentReplies.keys().next().value!)
  r.mine.push(at)
  if (r.mine.length > SELF_SAMPLES) r.mine.shift()
  for (const p of r.ghosts.values()) p.strikes = 0
  accept(r, n, r.host.me, at, at + 2 * oneWayMs())
}

function judge(r: Run, n: number, wrong: boolean): void {
  if (!r.host.fakeStrikes) return
  r.struck.set(n, wrong)
  if (r.struck.size > INFO_KEEP) r.struck.delete(r.struck.keys().next().value!)
}

export function practiceStruck(n: number | null): boolean {
  return !!run && n !== null && run.host.fakeStrikes && run.struck.get(n) === true
}

export function practiceJudged(n: number | null): boolean {
  return !!run && n !== null && run.host.fakeStrikes && run.struck.has(n)
}

function accept(r: Run, n: number, id: string, at: number, seenAt = at): void {
  r.last = n
  r.lastAuthor = id
  r.lastAt = seenAt
  r.recent.push(id)
  if (r.recent.length > r.order.length) r.recent.shift()
  r.host.counted({ n, author: id, at })
  landed(r, id, seenAt)
}

function mistake(r: Run): void {
  for (const p of r.ghosts.values()) {
    p.recovering = true
    p.sinceMistake = 0
  }
}

function remember(uuid: string, info: GhostPostInfo): void {
  infos.set(uuid, info)
  if (infos.size > INFO_KEEP) infos.delete(infos.keys().next().value!)
}

function post(r: Run, p: Ghost, n: number, plan: Plan): void {
  const s = settingsOf(p)
  if (p.strikes >= s.maxStrikes) {
    note(p, `skip ${n}: ${p.strikes} strikes`)
    return
  }
  const allowed = canPost(r, p)
  const expectedNumber = allowed ?? wouldPost(r, p)
  const valid = allowed === n
  p.strikes = valid ? 0 : p.strikes + 1
  p.wrong = valid ? null : { n, at: plan.kind === 'kept going' && p.wrong ? p.wrong.at : Date.now() }
  const at = Date.now()
  const selfMs = p.ownLast === null ? null : Math.round(at - p.ownLast)
  const uuid = `practice-${++r.serial}`
  const info: GhostPostInfo = {
    ...plan,
    cycleMs: Math.round(plan.cycleMs),
    jitterMs: Math.round(plan.jitterMs),
    carryMs: Math.round(plan.carryMs),
    number: n, expectedNumber, selfMs, firedAt: at, strikes: p.strikes, settings: { ...s }, trace: p.trace,
  }
  p.trace = []
  remember(uuid, info)
  r.host.show({ uuid, text: String(n), n, valid, author: runnerOf(p), at, replyMs: stampReply(r, at), info })
  if (valid) {
    countSinceMistake(p)
    accept(r, n, p.id, at)
  } else mistake(r)
}

const FADE_FLOOR_MS = 1
const FADE_MAX_COUNTS = 30

function fadeAfterMistake(p: Ghost, cycleMs: number): number {
  if (p.sinceMistake === null) return 0
  const s = settingsOf(p)
  const upcoming = p.sinceMistake + 1
  if (upcoming < 2) return 0
  if (upcoming === 2) return cycleMs * (s.mistakeFirstPercent / 100)
  const extra = cycleMs * (s.mistakeNextPercent / 100) * (s.mistakeFadePercent / 100) ** (upcoming - 3)
  return extra < FADE_FLOOR_MS ? 0 : extra
}

function countSinceMistake(p: Ghost): void {
  if (p.sinceMistake === null) return
  p.sinceMistake++
  if (p.sinceMistake > FADE_MAX_COUNTS) p.sinceMistake = null
}

function recoveryAdjust(p: Ghost, cycleMs: number): number {
  const s = settingsOf(p)
  if (s.recovery === 'fade') return fadeAfterMistake(p, cycleMs)
  if (p.recovering) {
    p.recovering = false
    p.fastLeft = s.recoverFastCycles
    return s.recoverSlowMs
  }
  if (p.fastLeft > 0) {
    p.fastLeft--
    return -s.recoverFastMs
  }
  return 0
}

function bumpFor(r: Run, p: Ghost, n: number, cycleMs: number): number {
  return n % SPLIT < r.order.length ? cycleMs * (settingsOf(p).transitionBumpPercent / 100) : 0
}

function fireAt(r: Run, p: Ghost, at: number, base: Plan): void {
  const target = canPost(r, p) ?? wouldPost(r, p)
  const bumpMs = base.bumpMs ?? bumpFor(r, p, target, base.cycleMs)
  const plan = { ...base, bumpMs }
  at += base.bumpMs === undefined ? bumpMs : 0
  note(p, `${plan.kind} in ${inMs(at)}${bumpMs ? `, +${Math.round(bumpMs)}ms transition` : ''}${p.fire ? ' (replaces timer)' : ''}`)
  arm(r, p, at, target, () => {
    if (tooLateToStop(r, p, plan)) return
    const n = canPost(r, p)
    if (n === null) {
      note(p, `${plan.kind} timer: not my turn, wait`)
      p.waiting = true
      return
    }
    post(r, p, n, plan)
  })
}

function scheduleBeat(r: Run, p: Ghost, from: number): void {
  const s = settingsOf(p)
  cancel(r, p.fire)
  p.fire = null
  p.fireDue = null
  p.waiting = false
  if (s.mode === 'patient') {
    p.beatAt = null
    return
  }
  const cycleMs = cycleOf(r, p)
  const recoveryMs = s.mode === 'strict' ? 0 : recoveryAdjust(p, cycleMs)
  const carryMs = p.carry
  p.carry = 0
  const planned = cycleMs + wobble(cycleMs, s) + recoveryMs + carryMs
  const jitterMs = Math.max(planned, s.fastestSelfMs) - cycleMs - recoveryMs - carryMs
  const bumpMs = bumpFor(r, p, p.ownLast === from ? r.last + r.order.length : wouldPost(r, p), cycleMs)
  const beatAt = from + cycleMs + jitterMs + recoveryMs + carryMs + bumpMs
  p.beatAt = beatAt
  note(p, `beat set in ${inMs(beatAt)}${bumpMs ? `, +${Math.round(bumpMs)}ms transition` : ''}${recoveryMs > 0 ? `, +${Math.round(recoveryMs)}ms after mistake` : ''}`)
  p.plan = { kind: 'beat', cycleMs, beatVsYouMs: null, jitterMs, carryMs, recoveryMs, bumpMs }
  arm(r, p, beatAt, p.ownLast === from ? r.last + r.order.length : null, () => onBeat(r, p, beatAt))
}

function keptGoing(r: Run, p: Ghost): number | null {
  const s = settingsOf(p)
  if (!p.wrong || s.keepGoingPercent <= 0 || p.strikes >= s.maxStrikes) return null
  if (Date.now() - p.wrong.at >= s.noticeStrikeMs) return null
  return chance(s.keepGoingPercent) ? p.wrong.n + r.order.length : null
}

function onBeat(r: Run, p: Ghost, beatAt: number): void {
  if (p.beatAt !== beatAt) return
  const s = settingsOf(p)
  const plan = p.plan!
  if (tooLateToStop(r, p, plan)) return
  const kept = keptGoing(r, p)
  if (kept !== null && kept !== canPost(r, p)) {
    note(p, `beat: kept going ${kept}, first struck ${Math.round(Date.now() - p.wrong!.at)}ms ago`)
    post(r, p, kept, { ...plan, kind: 'kept going', beatVsYouMs: Math.round(beatAt - r.lastAt) })
    scheduleBeat(r, p, beatAt)
    p.waiting = true
    p.slipped = true
    return
  }
  const n = canPost(r, p)
  note(p, n === null ? 'beat: not my turn' : `beat: post ${n}`)
  if (n !== null) {
    post(r, p, n, { ...plan, beatVsYouMs: Math.round(beatAt - r.lastAt) })
    return
  }
  const slips = s.mode === 'strict' || chance(s.slipPercent)
  if (slips) {
    post(r, p, wouldPost(r, p), { ...plan, kind: 'slip', beatVsYouMs: Math.round(beatAt - r.lastAt) })
    scheduleBeat(r, p, beatAt)
  }
  p.waiting = true
  p.slipped = p.slipped || slips
}

function react(r: Run, p: Ghost, author: string, t: number): void {
  const s = settingsOf(p)
  note(p, `saw ${author === r.host.me ? 'you' : 'ghost'} ${r.last}, beat in ${p.beatAt === null ? '-' : inMs(p.beatAt)}${p.waiting ? ', waiting' : ''}${p.slipped ? ', slipped' : ''}`)
  if (p.fire && p.fireDue !== null && p.fireDue - t < s.reactMs) {
    note(p, `committed, posting in ${inMs(p.fireDue)}`)
    return
  }
  const cycleMs = cycleOf(r, p)
  const fromPredecessor = author === predecessorOf(r, p.id)
  const quiet = { cycleMs, carryMs: 0, recoveryMs: 0 }
  if (s.mode === 'patient') {
    if (fromPredecessor) fireAt(r, p, t + s.reactMs + reactionJitter(s.reactMs, s), { ...quiet, jitterMs: 0, kind: 'patient', beatVsYouMs: null })
    return
  }
  if (p.beatAt === null) {
    if (!fromPredecessor) return
    const first = cycleMs / r.order.length
    fireAt(r, p, t + first + wobble(first, s), { ...quiet, jitterMs: 0, kind: 'first', beatVsYouMs: null })
    return
  }
  if (s.mode === 'strict') return
  if (p.waiting) {
    if (canPost(r, p) === null) return
    p.waiting = false
    const retry = p.slipped
    p.slipped = false
    const late = t - p.beatAt
    if (late > s.carryAfterMs) p.carry = (s.carryPercent / 100) * late
    const justLate = !retry && late < s.anticipateWindowMs
    const delay = justLate ? s.anticipateMs : Math.min(s.reactCapMs, s.reactMs + (s.reactPerLatePercent / 100) * late)
    const kind: GhostPostKind = retry ? 'retry' : justLate ? 'just after you' : 'waited'
    const jitterMs = justLate ? 0 : reactionJitter(delay, s)
    if (retry && p.fire && p.beatAt < t + delay + jitterMs) return
    fireAt(r, p, t + delay + jitterMs, { ...quiet, jitterMs, kind, beatVsYouMs: -Math.round(late) })
    return
  }
  if (!fromPredecessor) return
  if (s.phasePercent > 0 && p.fire && p.plan) {
    const target = t + cycleMs / r.order.length + (p.plan.bumpMs ?? 0)
    const shifted = Math.max(p.ownLast === null ? 0 : p.ownLast + s.fastestSelfMs, p.beatAt + (target - p.beatAt) * (s.phasePercent / 100))
    if (Math.abs(shifted - p.beatAt) >= 1) {
      note(p, `phase ${Math.round(shifted - p.beatAt)}ms`)
      const beatAt = shifted
      p.beatAt = beatAt
      arm(r, p, beatAt, p.target, () => onBeat(r, p, beatAt))
    }
  }
  const ahead = p.beatAt - t
  if (ahead >= 0 && ahead < s.anticipateWindowMs) {
    fireAt(r, p, p.beatAt + s.anticipateMs, { ...p.plan!, kind: 'near beat', beatVsYouMs: Math.round(ahead) })
    return
  }
  const jitterMs = reactionJitter(s.reactMs, s)
  const sawAt = t + s.reactMs + jitterMs
  if (sawAt < p.beatAt) fireAt(r, p, sawAt, { ...quiet, jitterMs, kind: 'saw you', beatVsYouMs: Math.round(ahead) })
  else if (!p.fire) reactLate(r, p, t, 'waited')
}

function landed(r: Run, id: string, t: number): void {
  const own = r.ghosts.get(id)
  if (own) {
    own.ownLast = t
    own.slipped = false
    scheduleBeat(r, own, t)
  }
  for (const p of r.ghosts.values()) if (p.id !== id) react(r, p, id, t)
}

function emit(): void {
  for (const listener of listeners) listener()
}

const COUNT_PREFIX = /^\s*(\d(?:[\d,]|\s(?=\d{3}(?!\d)))*)/

export function splitCount(text: string): { count: string; rest: string } | null {
  const m = COUNT_PREFIX.exec(text)
  return m ? { count: m[1], rest: text.slice(m[0].length).trim() } : null
}

export function parseCount(text: string): number | null {
  const m = COUNT_PREFIX.exec(text)
  if (!m) return null
  const n = Number(m[1].replace(/[,\s]/g, ''))
  return Number.isSafeInteger(n) ? n : null
}

export function practiceInfo(uuid: string): GhostPostInfo | null {
  return infos.get(uuid) ?? null
}

export function setPracticeHost(next: PracticeHost | null): void {
  if (!next) stopPractice()
  host = next
  emit()
}

export function startPractice(): void {
  if (!host || run) return
  const rule = host.rule
  const base = host.base()
  const ghosts = new Map<string, Ghost>()
  for (let i = 0; i < rule.rotation - 1; i++) {
    const id = `practice-ghost-${i + 1}`
    ghosts.set(id, {
      index: i as 0 | 1, size: rule.rotation === 3 ? 3 : 2, id, ownLast: null, beatAt: null, plan: null, waiting: false, carry: 0, trace: [], fireDue: null, target: null,
      recovering: false, fastLeft: 0, sinceMistake: null, wrong: null, slipped: false, strikes: 0, fire: null,
    })
  }
  const order = [host.me, ...ghosts.keys()]
  const lastAuthor = order[order.length - 1]
  const now = Date.now()
  run = {
    host, order, ghosts, last: base, lastAuthor, lastAt: now,
    recent: [], mine: [], myLast: null, sentReplies: new Map(), struck: new Map(), serial: 0, shownAt: now, timers: new Set(),
  }
  host.started()
  greet(run)
  emit()
}

const GREETED_KEY = 'ghost_greeted_at'
const GREET_QUIET_MS = 30 * 60 * 1000

function partOfDay(hour: number): string {
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 17) return 'afternoon'
  return 'evening'
}

const GREETINGS: ((ghost: string, me: string) => string)[] = [
  () => 'boo',
  () => 'BOO!',
  () => 'boo... i guess... fuck it',
  ghost => `Hi! I'm ${ghost} and I'll be your ghost this ${partOfDay(new Date().getHours())}`,
  () => 'Rawr xD',
  (_, me) => `Hi ${me}`,
]

function greetingDue(): boolean {
  try {
    const last = Number(localStorage.getItem(GREETED_KEY))
    if (Number.isFinite(last) && Date.now() - last < GREET_QUIET_MS) return false
    localStorage.setItem(GREETED_KEY, String(Date.now()))
    return true
  } catch {
    return false
  }
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function greet(r: Run): void {
  if (!greetingDue()) return
  const me = r.host.myName()
  const lines = shuffled(GREETINGS.filter((_, i) => me || i !== GREETINGS.length - 1))
  let at = Date.now()
  for (const [i, p] of [...r.ghosts.values()].entries()) {
    at += 500 + Math.random() * 900
    const line = lines[i % lines.length]
    later(r, at, () => {
      const author = runnerOf(p)
      r.host.show({ uuid: `practice-${++r.serial}`, text: line(author.name, me), n: null, valid: false, author, at: Date.now(), replyMs: null })
    })
  }
}

export function stopPractice(): void {
  if (!run) return
  for (const timer of run.timers) clearTimeout(timer)
  const ended = run
  run = null
  ended.host.stopped()
  emit()
}

export function isPracticing(): boolean {
  return run !== null
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export type PracticeState = 'unavailable' | 'ready' | 'running'

function state(): PracticeState {
  return run ? 'running' : host ? 'ready' : 'unavailable'
}

export function usePractice(): PracticeState {
  return useSyncExternalStore(subscribe, state, () => 'unavailable')
}
