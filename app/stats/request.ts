import { parseNumberRange } from '@/components/filters/fields'
import {
  DIMS, MEASURES, PARTNER_DIMS, RANGE_SIZES, READS_REPLIES, ROLL_DIMS, ROLL_SIZES, isBoard, isEntity, isNumeric, isPerson, isPlace,
  type Dim, type Measure, type Pattern, type RangeSize, type RollSize, type Sort,
} from './shape'
import { DEFAULT_VIEW, viewFromSearch, viewToSearch, type View } from './view'
import { REL_VALUES, relativeLabel, relativeRange, zoneDayStart, type Rel } from './relative'

export const ALL_ROWS = 10_000
export const LIMITS = [10, 25, 50, 100, ALL_ROWS] as const
export type Limit = (typeof LIMITS)[number]
export const SERIES_SIZES = [3, 5, 8, 10, 15, 20] as const
export type SeriesSize = (typeof SERIES_SIZES)[number]
export type Tri = '' | 'yes' | 'no'
const TRI_VALUES: Tri[] = ['', 'yes', 'no']

export interface ThreadTraits { double?: boolean; reset?: boolean }

export interface Q {
  measure: Measure
  by: Dim | ''
  split: Dim | ''
  threads: string[]
  skipThreads: string[]
  authors: string[]
  exclude: string[]
  banned: boolean
  double: Tri
  reset: Tri
  rel: Rel
  from: string
  to: string
  num: string
  days: string
  pattern: Pattern
  patternArg: string
  sort: Sort
  limit: Limit
  series: SeriesSize
  range: RangeSize
  roll: RollSize
  view: View
}

export const EMPTY: Q = {
  measure: 'counts', by: 'counter', split: '', threads: [], skipThreads: [], authors: [], exclude: [], banned: false, double: '', reset: '', rel: '', from: '', to: '',
  num: '', days: '', pattern: '', patternArg: '', sort: '', limit: ALL_ROWS, series: 8, range: 1_000, roll: 1_000, view: DEFAULT_VIEW,
}

export const PATTERNS: { value: Pattern; label: string; arg?: string }[] = [
  { value: '', label: 'Any number' },
  { value: 'get', label: 'Gets' },
  { value: 'assist', label: 'Assists' },
  { value: 'palindrome', label: 'Palindromes' },
  { value: 'repdigit', label: 'Repdigits' },
  { value: 'straight', label: 'Straights' },
  { value: 'endsWith', label: 'Ending in', arg: '69' },
  { value: 'contains', label: 'Containing', arg: '1337' },
  { value: 'multipleOf', label: 'Multiples of', arg: '1000' },
]

const DIM_VALUES = DIMS.map(d => d.value)
const MEASURE_VALUES = MEASURES.map(m => m.value)
const PATTERN_VALUES = PATTERNS.map(p => p.value)
const SORT_VALUES: Sort[] = ['', 'valueDesc', 'valueAsc', 'keyAsc', 'keyDesc']

function pick<T extends string>(v: string | null, allowed: readonly T[], fallback: T): T {
  return v !== null && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
}

function isDate(v: string | null): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v)
}

export function queryFromSearch(search: string): Q {
  const p = new URLSearchParams(search)
  const list = (k: string) => (p.get(k) ?? '').split(',').filter(Boolean)
  const lim = Number(p.get('lim'))
  const ser = Number(p.get('ser'))
  const rs = Number(p.get('rs'))
  const roll = Number(p.get('roll'))
  return {
    measure: pick(p.get('m'), MEASURE_VALUES, EMPTY.measure),
    by: p.has('by') ? pick(p.get('by'), ['', ...DIM_VALUES] as const, EMPTY.by) : EMPTY.by,
    split: pick(p.get('split'), ['', ...DIM_VALUES] as const, ''),
    threads: list('t'),
    skipThreads: list('xt'),
    authors: list('u'),
    exclude: list('xu'),
    banned: p.get('ban') === '1',
    double: pick(p.get('dp'), TRI_VALUES, ''),
    reset: pick(p.get('rm'), TRI_VALUES, ''),
    rel: pick(p.get('when'), REL_VALUES, (isDate(p.get('from')) || isDate(p.get('to'))) ? 'custom' : ''),
    from: isDate(p.get('from')) ? p.get('from')! : '',
    to: isDate(p.get('to')) ? p.get('to')! : '',
    num: p.get('n') ?? '',
    days: p.get('dc') ?? '',
    pattern: pick(p.get('pat'), PATTERN_VALUES, ''),
    patternArg: p.get('arg') ?? '',
    sort: pick(p.get('sort'), SORT_VALUES, ''),
    limit: (LIMITS as readonly number[]).includes(lim) ? (lim as Limit) : EMPTY.limit,
    series: (SERIES_SIZES as readonly number[]).includes(ser) ? (ser as SeriesSize) : EMPTY.series,
    range: (RANGE_SIZES as readonly number[]).includes(rs) ? (rs as RangeSize) : EMPTY.range,
    roll: (ROLL_SIZES as readonly number[]).includes(roll) ? (roll as RollSize) : EMPTY.roll,
    view: viewFromSearch(p),
  }
}

export const sameSearch = (a: string, b: string) => queryToSearch(queryFromSearch(a)) === queryToSearch(queryFromSearch(b))

export function queryToSearch(q: Q): string {
  const p = new URLSearchParams()
  if (q.measure !== EMPTY.measure) p.set('m', q.measure)
  if (q.by !== EMPTY.by) p.set('by', q.by)
  if (q.split) p.set('split', q.split)
  if (q.threads.length) p.set('t', q.threads.join(','))
  if (q.skipThreads.length) p.set('xt', q.skipThreads.join(','))
  if (q.authors.length) p.set('u', q.authors.join(','))
  if (q.exclude.length) p.set('xu', q.exclude.join(','))
  if (q.banned) p.set('ban', '1')
  if (q.double) p.set('dp', q.double)
  if (q.reset) p.set('rm', q.reset)
  if (q.rel && q.rel !== 'custom') p.set('when', q.rel)
  if (q.rel === 'custom' && q.from) p.set('from', q.from)
  if (q.rel === 'custom' && q.to) p.set('to', q.to)
  if (q.num) p.set('n', q.num)
  if (q.days) p.set('dc', q.days)
  if (q.pattern) p.set('pat', q.pattern)
  if (q.patternArg) p.set('arg', q.patternArg)
  if (q.sort) p.set('sort', q.sort)
  if (q.limit !== EMPTY.limit) p.set('lim', String(q.limit))
  if (splitsSeries(q) && q.series !== EMPTY.series) p.set('ser', String(q.series))
  if (dims(q).includes('range') && q.range !== EMPTY.range) p.set('rs', String(q.range))
  if (q.measure === 'rollTime' && q.roll !== EMPTY.roll) p.set('roll', String(q.roll))
  viewToSearch(q.view, p)
  return p.toString()
}

export function splitsSeries(q: Q): boolean {
  const [a, b] = dims(q)
  return !!a && !!b && isEntity(a) !== isEntity(b)
}

export function dims(q: Q): Dim[] {
  const out: Dim[] = []
  if (q.by) out.push(q.by)
  if (q.split && q.split !== q.by) out.push(q.split)
  return out
}

function timeWindow(q: Q): { from?: number; to?: number } {
  if (q.rel === 'custom') return { from: zoneDayStart(q.from), to: zoneDayStart(q.to, 1) }
  return relativeRange(q.rel)
}

const triBool = (t: Tri) => (t === '' ? undefined : t === 'yes')

export function threadTraits(q: Q): ThreadTraits | undefined {
  if (!q.double && !q.reset) return undefined
  return { double: triBool(q.double), reset: triBool(q.reset) }
}

export function requestBody(q: Q) {
  const range = parseNumberRange(q.num) ?? {}
  const window = timeWindow(q)
  return {
    measure: q.measure,
    groupBy: dims(q),
    threads: q.threads,
    excludeThreads: q.skipThreads,
    threadTraits: threadTraits(q),
    authors: q.authors,
    excludeAuthors: q.exclude,
    includeBanned: q.banned || undefined,
    from: window.from,
    to: window.to,
    min: range.min,
    max: range.max,
    pattern: q.pattern || undefined,
    patternArg: q.patternArg || undefined,
    sort: q.sort || undefined,
    limit: q.limit,
    series: splitsSeries(q) ? q.series : undefined,
    range: dims(q).includes('range') ? q.range : undefined,
    roll: q.measure === 'rollTime' ? q.roll : undefined,
  }
}

export function invalid(q: Q): boolean {
  if (isBoard(q.measure)) return true
  if (parseNumberRange(q.num) === null) return true
  if (q.measure === 'counters' && dims(q).includes('counter')) return true
  if (q.measure === 'mistakes' && (q.num || q.pattern || dims(q).some(isNumeric))) return true
  const ds = dims(q)
  if (q.measure === 'seconds') {
    if (ds.some(d => isNumeric(d) || isPlace(d)) || ((q.num || q.pattern) && q.authors.length !== 1)) return true
  }
  if ((READS_REPLIES.includes(q.measure) || ds.some(isPlace)) && (q.pattern === 'get' || q.pattern === 'assist')) return true
  if (q.measure === 'rollTime') {
    if (q.threads.length !== 1 || q.pattern || ds.length > 1 || ds.some(d => !ROLL_DIMS.includes(d))) return true
  }
  if (q.measure === 'together') {
    if (q.num || q.pattern || ds.some(d => !PARTNER_DIMS.includes(d))) return true
    if (ds.includes('pair') && ds.some(isPerson)) return true
  } else if (ds.includes('partner') || ds.includes('pair')) {
    return true
  }
  return false
}

export function errorFor(status: number): string {
  if (status === 503) return 'Query is unavailable right now.'
  if (status === 413) return 'Too big. Pick fewer threads or a shorter time.'
  if (status === 429) return 'Too many queries. Try again in a minute.'
  if (status === 400) return 'That combination is not supported.'
  return `Query failed (${status})`
}

export function describe(q: Q, threadTitle: (uuid: string) => string | undefined = () => undefined): string {
  const measure = q.measure === 'rollTime'
    ? `Time for last ${q.roll.toLocaleString()} counts`
    : MEASURES.find(m => m.value === q.measure)!.label
  const by = dims(q).map(d => DIMS.find(x => x.value === d)!.label.toLowerCase())
  const pattern = PATTERNS.find(p => p.value === q.pattern)
  const parts = [by.length ? `${measure} by ${by.join(' and ')}` : measure]
  if (q.threads.length === 1) parts.push(threadTitle(q.threads[0]) ?? '1 thread')
  else if (q.threads.length > 1) parts.push(`${q.threads.length} threads`)
  if (q.double) parts.push(q.double === 'yes' ? 'double posting' : 'no double posting')
  if (q.reset) parts.push(q.reset === 'yes' ? 'resets on mistakes' : 'no resets')
  if (pattern?.value) parts.push(pattern.arg !== undefined ? `${pattern.label.toLowerCase()} ${q.patternArg}` : pattern.label.toLowerCase())
  if (q.num) parts.push(q.num)
  if (q.rel === 'custom' && (q.from || q.to)) parts.push(`${q.from || '…'} → ${q.to || 'now'}`)
  else if (q.rel) parts.push(relativeLabel(q.rel).toLowerCase())
  return parts.join(', ')
}

