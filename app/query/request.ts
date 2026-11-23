import { localDayStart, parseNumberRange } from '@/components/filters/fields'
import {
  DIMS, MEASURES, PARTNER_DIMS, RANGE_SIZES, ROLL_DIMS, ROLL_SIZES, isNumeric, isPerson,
  type Dim, type Measure, type Pattern, type RangeSize, type RollSize, type Sort,
} from './shape'
import { DEFAULT_VIEW, viewFromSearch, viewToSearch, type View } from './view'
import { REL_VALUES, relativeLabel, relativeRange, type Rel } from './relative'

export const LIMITS = [10, 25, 50, 100] as const
export type Limit = (typeof LIMITS)[number]
export interface Q {
  measure: Measure
  by: Dim | ''
  split: Dim | ''
  threads: string[]
  authors: string[]
  exclude: string[]
  rel: Rel
  from: string
  to: string
  num: string
  pattern: Pattern
  patternArg: string
  sort: Sort
  limit: Limit
  range: RangeSize
  roll: RollSize
  view: View
}

export const EMPTY: Q = {
  measure: 'counts', by: 'counter', split: '', threads: [], authors: [], exclude: [], rel: '', from: '', to: '',
  num: '', pattern: '', patternArg: '', sort: '', limit: 25, range: 1_000, roll: 1_000, view: DEFAULT_VIEW,
}

export const PATTERNS: { value: Pattern; label: string; arg?: string }[] = [
  { value: '', label: 'Any number' },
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
  const rs = Number(p.get('rs'))
  const roll = Number(p.get('roll'))
  return {
    measure: pick(p.get('m'), MEASURE_VALUES, EMPTY.measure),
    by: p.has('by') ? pick(p.get('by'), ['', ...DIM_VALUES] as const, EMPTY.by) : EMPTY.by,
    split: pick(p.get('split'), ['', ...DIM_VALUES] as const, ''),
    threads: list('t'),
    authors: list('u'),
    exclude: list('xu'),
    rel: pick(p.get('when'), REL_VALUES, (isDate(p.get('from')) || isDate(p.get('to'))) ? 'custom' : ''),
    from: isDate(p.get('from')) ? p.get('from')! : '',
    to: isDate(p.get('to')) ? p.get('to')! : '',
    num: p.get('n') ?? '',
    pattern: pick(p.get('pat'), PATTERN_VALUES, ''),
    patternArg: p.get('arg') ?? '',
    sort: pick(p.get('sort'), SORT_VALUES, ''),
    limit: (LIMITS as readonly number[]).includes(lim) ? (lim as Limit) : EMPTY.limit,
    range: (RANGE_SIZES as readonly number[]).includes(rs) ? (rs as RangeSize) : EMPTY.range,
    roll: (ROLL_SIZES as readonly number[]).includes(roll) ? (roll as RollSize) : EMPTY.roll,
    view: viewFromSearch(p),
  }
}

export function queryToSearch(q: Q): string {
  const p = new URLSearchParams()
  if (q.measure !== EMPTY.measure) p.set('m', q.measure)
  if (q.by !== EMPTY.by) p.set('by', q.by)
  if (q.split) p.set('split', q.split)
  if (q.threads.length) p.set('t', q.threads.join(','))
  if (q.authors.length) p.set('u', q.authors.join(','))
  if (q.exclude.length) p.set('xu', q.exclude.join(','))
  if (q.rel && q.rel !== 'custom') p.set('when', q.rel)
  if (q.rel === 'custom' && q.from) p.set('from', q.from)
  if (q.rel === 'custom' && q.to) p.set('to', q.to)
  if (q.num) p.set('n', q.num)
  if (q.pattern) p.set('pat', q.pattern)
  if (q.patternArg) p.set('arg', q.patternArg)
  if (q.sort) p.set('sort', q.sort)
  if (q.limit !== EMPTY.limit) p.set('lim', String(q.limit))
  if (dims(q).includes('range') && q.range !== EMPTY.range) p.set('rs', String(q.range))
  if (q.measure === 'rollTime' && q.roll !== EMPTY.roll) p.set('roll', String(q.roll))
  viewToSearch(q.view, p)
  return p.toString()
}

export function dims(q: Q): Dim[] {
  const out: Dim[] = []
  if (q.by) out.push(q.by)
  if (q.split && q.split !== q.by) out.push(q.split)
  return out
}

function timeWindow(q: Q): { from?: number; to?: number } {
  if (q.rel === 'custom') return { from: localDayStart(q.from), to: localDayStart(q.to, 1) }
  return relativeRange(q.rel)
}

export function requestBody(q: Q) {
  const range = parseNumberRange(q.num) ?? {}
  const window = timeWindow(q)
  return {
    measure: q.measure,
    groupBy: dims(q),
    threads: q.threads,
    authors: q.authors,
    excludeAuthors: q.exclude,
    from: window.from,
    to: window.to,
    min: range.min,
    max: range.max,
    pattern: q.pattern || undefined,
    patternArg: q.patternArg || undefined,
    sort: q.sort || undefined,
    limit: q.limit,
    range: dims(q).includes('range') ? q.range : undefined,
    roll: q.measure === 'rollTime' ? q.roll : undefined,
  }
}

export function invalid(q: Q): boolean {
  if (parseNumberRange(q.num) === null) return true
  if (q.measure === 'counters' && dims(q).includes('counter')) return true
  if (q.measure === 'mistakes' && (q.num || q.pattern || dims(q).some(isNumeric))) return true
  const ds = dims(q)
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
  if (status === 429) return 'Too many queries. Try again in a minute.'
  if (status === 400) return 'That combination is not supported.'
  return `Query failed (${status})`
}

export function describe(q: Q): string {
  const measure = MEASURES.find(m => m.value === q.measure)!.label
  const by = dims(q).map(d => DIMS.find(x => x.value === d)!.label.toLowerCase())
  const pattern = PATTERNS.find(p => p.value === q.pattern)
  const parts = [by.length ? `${measure} by ${by.join(' and ')}` : measure]
  if (pattern?.value) parts.push(pattern.arg !== undefined ? `${pattern.label.toLowerCase()} ${q.patternArg}` : pattern.label.toLowerCase())
  if (q.num) parts.push(q.num)
  if (q.rel === 'custom' && (q.from || q.to)) parts.push(`${q.from || '…'} → ${q.to || 'now'}`)
  else if (q.rel) parts.push(relativeLabel(q.rel).toLowerCase())
  return parts.join(' · ')
}

