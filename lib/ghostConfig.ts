import { useSyncExternalStore } from 'react'

export const GHOST_MODES = ['natural', 'patient', 'strict'] as const
export type GhostMode = (typeof GHOST_MODES)[number]
export const RECOVERY_STYLES = ['fade', 'catchup'] as const
export type RecoveryStyle = (typeof RECOVERY_STYLES)[number]

export type GhostTiming = {
  selfReplyMs: number
  fastestSelfMs: number
  jitterFasterPercent: number
  jitterSlowerPercent: number
  followPercent: number
  phasePercent: number
  transitionBumpPercent: number
  maxStrikes: number
  keepGoingPercent: number
  noticeStrikeMs: number
  anticipateWindowMs: number
  anticipateMs: number
  reactMs: number
  reactPerLatePercent: number
  reactCapMs: number
  slipPercent: number
  carryPercent: number
  carryAfterMs: number
  recoverSlowMs: number
  recoverFastMs: number
  recoverFastCycles: number
  mistakeFirstPercent: number
  mistakeNextPercent: number
  mistakeFadePercent: number
}

export type GhostRunner = GhostTiming & { name: string; color: string; mode: GhostMode; recovery: RecoveryStyle; ghostId?: number }
export type GhostConfig = { runners: [GhostRunner, GhostRunner] }
export type SavedGhostConfig = { name: string; config: GhostConfig }

export const NATURAL_TIMING: GhostTiming = {
  selfReplyMs: 250,
  fastestSelfMs: 200,
  jitterFasterPercent: 7,
  jitterSlowerPercent: 7,
  followPercent: 0,
  phasePercent: 50,
  transitionBumpPercent: 18,
  maxStrikes: 2,
  keepGoingPercent: 0,
  noticeStrikeMs: 450,
  anticipateWindowMs: 100,
  anticipateMs: 50,
  reactMs: 260,
  reactPerLatePercent: 0,
  reactCapMs: 530,
  slipPercent: 100,
  carryPercent: 0,
  carryAfterMs: 100,
  recoverSlowMs: 0,
  recoverFastMs: 20,
  recoverFastCycles: 4,
  mistakeFirstPercent: 95,
  mistakeNextPercent: 16,
  mistakeFadePercent: 50,
}

export const JITTER_PRESETS: [string, number, number][] = [['In the zone', 5, 5], ['Locked in', 7, 7], ['Steady', 10, 14], ['Typical', 12, 19], ['Loose', 16, 24], ['Sloppy', 22, 30]]

export const MISTAKE_PRESETS: [name: string, first: number, next: number, fade: number][] = [
  ['Shake it off', 45, 12, 40],
  ['Typical', 95, 16, 50],
  ['Rattled', 145, 35, 50],
  ['Lingers', 95, 15, 80],
]

export const TIMING_KEYS = Object.keys(NATURAL_TIMING) as (keyof GhostTiming)[]

export const DEFAULT_CONFIG: GhostConfig = {
  runners: [
    { name: 'ghost 1', color: '#3b82f6', mode: 'natural', recovery: 'fade', ...NATURAL_TIMING },
    { name: 'ghost 2', color: '#a855f7', mode: 'natural', recovery: 'fade', ...NATURAL_TIMING },
  ],
}

export type GhostSize = 2 | 3

const TRIO_TIMING: Partial<GhostTiming> = { selfReplyMs: 600, fastestSelfMs: 450 }

export function defaultConfig(size: GhostSize): GhostConfig {
  if (size === 2) return DEFAULT_CONFIG
  return { runners: [{ ...DEFAULT_CONFIG.runners[0], ...TRIO_TIMING }, { ...DEFAULT_CONFIG.runners[1], ...TRIO_TIMING }] }
}

const TEXT_PREFIX = 'ghosts:'
const OLD_TEXT_PREFIX = 'pacers:'
const ACTIVE_COOKIE = 'w2pace_active'
const SAVED_COOKIE = 'w2pace_saved_'
const SAVED_MAX = 8
const YEAR_SECONDS = 365 * 24 * 3600
const NAME_MAX = 32
const COLOR = /^#[0-9a-f]{6}$/i

type RunnerDiff = Partial<GhostRunner>

function cleanRunner(raw: unknown, fallback: GhostRunner): GhostRunner {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: GhostRunner = { ...fallback }
  if (typeof r.name === 'string' && r.name.trim()) out.name = r.name.trim().slice(0, NAME_MAX)
  if (typeof r.color === 'string' && COLOR.test(r.color)) out.color = r.color
  if (typeof r.mode === 'string' && (GHOST_MODES as readonly string[]).includes(r.mode)) out.mode = r.mode as GhostMode
  if (typeof r.recovery === 'string' && (RECOVERY_STYLES as readonly string[]).includes(r.recovery)) out.recovery = r.recovery as RecoveryStyle
  if (Number.isSafeInteger(r.ghostId) && (r.ghostId as number) > 0) out.ghostId = r.ghostId as number
  for (const key of TIMING_KEYS) {
    const v = Number(r[key])
    if (Number.isFinite(v) && v >= 0) out[key] = Math.round(v)
  }
  return out
}

export function cleanConfig(raw: unknown): GhostConfig {
  const runners = (raw && typeof raw === 'object' && Array.isArray((raw as { runners?: unknown }).runners))
    ? (raw as { runners: unknown[] }).runners
    : []
  return {
    runners: [
      cleanRunner(runners[0], DEFAULT_CONFIG.runners[0]),
      cleanRunner(runners[1], DEFAULT_CONFIG.runners[1]),
    ],
  }
}

function diff(runner: GhostRunner, base: GhostRunner): RunnerDiff {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(runner) as (keyof GhostRunner)[]) {
    if (runner[key] !== base[key]) out[key] = runner[key]
  }
  return out as RunnerDiff
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): string {
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))
}

export function exportConfig(config: GhostConfig): string {
  const runners = config.runners.map((r, i) => diff(r, DEFAULT_CONFIG.runners[i]))
  return TEXT_PREFIX + toBase64Url(JSON.stringify({ runners }))
}

export function importConfig(text: string): GhostConfig | null {
  const trimmed = text.trim()
  try {
    const prefix = [TEXT_PREFIX, OLD_TEXT_PREFIX].find(p => trimmed.startsWith(p))
    const json = prefix ? fromBase64Url(trimmed.slice(prefix.length)) : trimmed
    return cleanConfig(JSON.parse(json))
  } catch {
    return null
  }
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const hit = document.cookie.split('; ').find(c => c.startsWith(`${name}=`))
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null
}

function writeCookie(name: string, value: string | null): void {
  document.cookie = value === null
    ? `${name}=; path=/; max-age=0; samesite=lax`
    : `${name}=${encodeURIComponent(value)}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`
}

type Store = { active: Record<GhostSize, GhostConfig>; saved: SavedGhostConfig[] }

const activeCookie = (size: GhostSize) => (size === 3 ? `${ACTIVE_COOKIE}_3` : ACTIVE_COOKIE)

let store: Store | null = null
const listeners = new Set<() => void>()
const EMPTY: Store = { active: { 2: defaultConfig(2), 3: defaultConfig(3) }, saved: [] }

function load(): Store {
  if (store) return store
  const active = {
    2: importConfig(readCookie(activeCookie(2)) ?? '') ?? defaultConfig(2),
    3: importConfig(readCookie(activeCookie(3)) ?? '') ?? defaultConfig(3),
  }
  const saved: SavedGhostConfig[] = []
  for (let i = 0; i < SAVED_MAX; i++) {
    const raw = readCookie(`${SAVED_COOKIE}${i}`)
    const cut = raw?.indexOf('|') ?? -1
    if (!raw || cut < 1) continue
    const config = importConfig(raw.slice(cut + 1))
    if (config) saved.push({ name: raw.slice(0, cut), config })
  }
  store = { active, saved }
  return store
}

function persistSaved(saved: SavedGhostConfig[]): void {
  for (let i = 0; i < SAVED_MAX; i++) {
    const entry = saved[i]
    writeCookie(`${SAVED_COOKIE}${i}`, entry ? `${entry.name.replace(/\|/g, '')}|${exportConfig(entry.config)}` : null)
  }
}

function emit(): void {
  for (const listener of listeners) listener()
}

export function getGhostConfig(size: GhostSize): GhostConfig {
  return typeof document === 'undefined' ? defaultConfig(size) : load().active[size]
}

export function setGhostConfig(size: GhostSize, config: GhostConfig): void {
  const current = load()
  writeCookie(activeCookie(size), exportConfig(config))
  store = { ...current, active: { ...current.active, [size]: config } }
  emit()
}

export function updateRunner(size: GhostSize, index: 0 | 1, change: Partial<GhostRunner>): void {
  const runners = [...getGhostConfig(size).runners] as GhostConfig['runners']
  runners[index] = { ...runners[index], ...change }
  setGhostConfig(size, { runners })
}

export function saveGhostConfig(size: GhostSize, name: string): void {
  const current = load()
  const label = name.trim().slice(0, NAME_MAX) || `config ${current.saved.length + 1}`
  const saved = [{ name: label, config: current.active[size] }, ...current.saved.filter(s => s.name !== label)].slice(0, SAVED_MAX)
  persistSaved(saved)
  store = { ...current, saved }
  emit()
}

export function forgetGhostConfig(name: string): void {
  const current = load()
  const saved = current.saved.filter(s => s.name !== name)
  persistSaved(saved)
  store = { ...current, saved }
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const baseKey = (size: GhostSize) => `ghost_base_${size}`
const bases: Partial<Record<GhostSize, GhostConfig>> = {}

function readBase(size: GhostSize): GhostConfig {
  const cached = bases[size]
  if (cached) return cached
  let stored: GhostConfig | null = null
  try {
    stored = importConfig(localStorage.getItem(baseKey(size)) ?? '')
  } catch {}
  const base = stored ?? load().active[size]
  bases[size] = base
  if (!stored) writeBase(size, base)
  return base
}

function writeBase(size: GhostSize, config: GhostConfig): void {
  bases[size] = config
  try {
    localStorage.setItem(baseKey(size), exportConfig(config))
  } catch {}
}

export function markBase(size: GhostSize, index: 0 | 1): void {
  const runners = [...readBase(size).runners] as GhostConfig['runners']
  runners[index] = getGhostConfig(size).runners[index]
  writeBase(size, { runners })
  emit()
}

export function loadRunner(size: GhostSize, index: 0 | 1, change: Partial<GhostRunner>): void {
  updateRunner(size, index, change)
  markBase(size, index)
}

export function loadGhostConfig(size: GhostSize, config: GhostConfig): void {
  setGhostConfig(size, config)
  writeBase(size, config)
  emit()
}

export function useGhostBase(size: GhostSize): GhostConfig {
  return useSyncExternalStore(subscribe, () => (typeof document === 'undefined' ? EMPTY.active[size] : readBase(size)), () => EMPTY.active[size])
}

export function useGhostStore(): Store {
  return useSyncExternalStore(subscribe, () => (typeof document === 'undefined' ? EMPTY : load()), () => EMPTY)
}
