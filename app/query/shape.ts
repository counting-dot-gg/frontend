import type { CounterInfo } from '@/lib/counterUtils'

export type Measure = 'counts' | 'posts' | 'mistakes' | 'comments' | 'counters' | 'together' | 'rollTime' | 'seconds'
export type Dim =
  | 'counter' | 'thread' | 'year' | 'month' | 'week' | 'day' | 'hour' | 'hourOfDay' | 'weekday'
  | 'lastDigit' | 'lastTwo' | 'range' | 'partner' | 'pair'
export type Pattern = '' | 'palindrome' | 'repdigit' | 'straight' | 'endsWith' | 'contains' | 'multipleOf'
export type Sort = '' | 'valueDesc' | 'valueAsc' | 'keyAsc' | 'keyDesc'

export interface QueryThread {
  id: number
  uuid: string
  name: string
  title: string
}

export interface QueryResult {
  measure: Measure
  groupBy: Dim[]
  rows: (string | number)[][]
  counters: CounterInfo[]
  truncated: boolean
  total?: number | null
  axisTotals?: [string, number][]
  ms?: number
}

export const MEASURES: { value: Measure; label: string; noun: [string, string] }[] = [
  { value: 'counts', label: 'Valid counts', noun: ['count', 'counts'] },
  { value: 'posts', label: 'Posts', noun: ['post', 'posts'] },
  { value: 'mistakes', label: 'Mistakes', noun: ['mistake', 'mistakes'] },
  { value: 'comments', label: 'Comments', noun: ['comment', 'comments'] },
  { value: 'counters', label: 'Counters', noun: ['counter', 'counters'] },
  { value: 'together', label: 'Counts together', noun: ['handoff', 'handoffs'] },
  { value: 'rollTime', label: 'Time for last…', noun: ['time', 'time'] },
  { value: 'seconds', label: 'Time posting', noun: ['time posting', 'time posting'] },
]

export const DIMS: { value: Dim; label: string }[] = [
  { value: 'counter', label: 'Counter' },
  { value: 'thread', label: 'Thread' },
  { value: 'year', label: 'Year' },
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
  { value: 'hour', label: 'Hour' },
  { value: 'hourOfDay', label: 'Hour of day' },
  { value: 'weekday', label: 'Weekday' },
  { value: 'lastDigit', label: 'Last digit' },
  { value: 'lastTwo', label: 'Last two digits' },
  { value: 'range', label: 'Number range' },
  { value: 'partner', label: 'Partner' },
  { value: 'pair', label: 'Duo' },
]

export const ROLL_SIZES = [100, 1_000, 10_000, 100_000, 1_000_000] as const
export type RollSize = (typeof ROLL_SIZES)[number]
export const ROLL_DIMS: Dim[] = ['year', 'month', 'week', 'day', 'hour', 'range']
export const isDuration = (m: Measure) => m === 'rollTime' || m === 'seconds'
export const QUERY_MEASURES = (all: typeof MEASURES) => all.filter(m => m.value !== 'seconds')

const SPAN_UNITS: [number, string][] = [[86_400_000, 'd'], [3_600_000, 'h'], [60_000, 'm'], [1_000, 's']]

export function formatSpan(ms: number): string {
  if (ms < 10_000) return `${(ms / 1000).toFixed(ms < 1000 ? 2 : 1)}s`
  const parts: string[] = []
  let rest = ms
  for (const [size, unit] of SPAN_UNITS) {
    const n = Math.floor(rest / size)
    if (n > 0 || parts.length > 0) parts.push(`${parts.length ? String(n).padStart(2, '0') : n.toLocaleString()}${unit}`)
    rest -= n * size
    if (parts.length === 2) break
  }
  return parts.join(' ')
}

export function formatSpanAxis(ms: number): string {
  for (const [size, unit] of SPAN_UNITS) {
    if (ms >= size) return `${Math.round(ms / size).toLocaleString()}${unit}`
  }
  return `${(ms / 1000).toFixed(1)}s`
}

export function formatValue(m: Measure, v: number): string {
  return isDuration(m) ? formatSpan(v) : v.toLocaleString()
}

export const RANGE_SIZES = [1_000, 10_000, 100_000, 1_000_000] as const
export type RangeSize = (typeof RANGE_SIZES)[number]

const TIMELINE: Dim[] = ['year', 'month', 'week', 'day', 'hour']
const CYCLES: Dim[] = ['hourOfDay', 'weekday']
const NUMERIC: Dim[] = ['lastDigit', 'lastTwo', 'range']
const DOMAINS: Partial<Record<Dim, string[]>> = {
  weekday: Array.from({ length: 7 }, (_, i) => String(i + 1)),
  hourOfDay: Array.from({ length: 24 }, (_, i) => String(i)),
  lastDigit: Array.from({ length: 10 }, (_, i) => String(i)),
  lastTwo: Array.from({ length: 100 }, (_, i) => String(i)),
}
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const isPerson = (d: Dim) => d === 'counter' || d === 'partner'
export const isEntity = (d: Dim) => isPerson(d) || d === 'thread' || d === 'pair'
export const PARTNER_DIMS: Dim[] = ['counter', 'partner', 'pair', 'thread', 'year', 'month', 'week', 'day', 'weekday']
export const isTimeline = (d: Dim) => TIMELINE.includes(d)
export const isCycle = (d: Dim) => CYCLES.includes(d)
export const isNumeric = (d: Dim) => NUMERIC.includes(d)
export const isOrdinal = (d: Dim) => !isEntity(d)

export function dimLabel(d: Dim): string {
  return DIMS.find(x => x.value === d)?.label ?? d
}

export function nounFor(m: Measure, n: number): string {
  const [one, many] = MEASURES.find(x => x.value === m)!.noun
  return n === 1 ? one : many
}

function parseDay(key: string): Date {
  const [y, m, d] = key.slice(0, 10).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function formatKey(d: Dim, key: string | number): string {
  const k = String(key)
  switch (d) {
    case 'weekday':
      return WEEKDAYS[Number(k) - 1] ?? k
    case 'hourOfDay':
      return `${k.padStart(2, '0')}:00`
    case 'lastDigit':
      return `…${k}`
    case 'lastTwo':
      return `…${k.padStart(2, '0')}`
    case 'range':
      return Number(k).toLocaleString()
    case 'year':
      return k
    case 'month':
      return parseDay(k).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
    case 'week':
    case 'day':
      return parseDay(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    case 'hour':
      return `${parseDay(k).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} ${k.slice(11, 16)}`
    default:
      return k
  }
}

function isoDay(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function step(d: Dim, key: string): string {
  if (d === 'year') return String(Number(key) + 1)
  const date = parseDay(key)
  if (d === 'month') date.setMonth(date.getMonth() + 1)
  if (d === 'week') date.setDate(date.getDate() + 7)
  if (d === 'day') date.setDate(date.getDate() + 1)
  return isoDay(date)
}

export function shiftKey(d: Dim, key: string, by: number): string {
  if (d === 'year') return String(Number(key) + by)
  const date = parseDay(key)
  if (d === 'month') date.setMonth(date.getMonth() + by)
  if (d === 'week') date.setDate(date.getDate() + 7 * by)
  if (d === 'day') date.setDate(date.getDate() + by)
  return isoDay(date)
}

const FILLABLE: Dim[] = ['year', 'month', 'week', 'day']
const MAX_FILLED = 20_000

export function axisKeys(d: Dim, keys: string[]): string[] {
  const domain = DOMAINS[d]
  if (domain) return domain
  if (d === 'range') return [...new Set(keys)].sort((a, b) => Number(a) - Number(b))
  return timelineKeys(d, keys)
}

export function timelineKeys(d: Dim, keys: string[]): string[] {
  const sorted = [...new Set(keys)].sort()
  if (!FILLABLE.includes(d) || sorted.length < 2) return sorted
  const out: string[] = []
  let k = sorted[0]
  const last = sorted[sorted.length - 1]
  while (k <= last && out.length < MAX_FILLED) {
    out.push(k)
    k = step(d, k)
  }
  return out
}

export function counterMap(result: QueryResult): Map<string, CounterInfo> {
  return new Map(result.counters.map(c => [c.uuid, c]))
}
