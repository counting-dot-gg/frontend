export type Rel =
  | '' | 'today' | 'yesterday' | 'week' | 'lastWeek' | '7d' | 'month' | 'lastMonth' | '30d' | 'year' | 'lastYear' | 'custom'

export const RELATIVE: { value: Rel; label: string }[] = [
  { value: '', label: 'All time' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'This week' },
  { value: 'lastWeek', label: 'Last week' },
  { value: '7d', label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'year', label: 'This year' },
  { value: 'lastYear', label: 'Last year' },
  { value: 'custom', label: 'Dates…' },
]

export const REL_VALUES = RELATIVE.map(r => r.value)

const ZONE = 'America/New_York'

interface Ymd {
  y: number
  m: number
  d: number
}

function zoneParts(ms: number): Ymd & { h: number; min: number; s: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms))
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value)
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour'), min: get('minute'), s: get('second') }
}

function offsetAt(ms: number): number {
  const p = zoneParts(ms)
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(ms / 1000) * 1000
}

export function zoneMidnight({ y, m, d }: Ymd): number {
  const guess = Date.UTC(y, m - 1, d)
  const first = guess - offsetAt(guess)
  return guess - offsetAt(first)
}

function shiftDays(day: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(day.y, day.m - 1, day.d + n))
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }
}

export function zoneDayStart(date: string, addDays = 0): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return undefined
  return zoneMidnight(shiftDays({ y: +m[1], m: +m[2], d: +m[3] }, addDays))
}

function weekday(day: Ymd): number {
  return new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay()
}

export function relativeRange(rel: Rel, now = Date.now()): { from?: number; to?: number } {
  const today: Ymd = zoneParts(now)
  const at = (day: Ymd) => zoneMidnight(day)
  const weekStart = shiftDays(today, -weekday(today))
  const firstOfMonth = { ...today, d: 1 }
  switch (rel) {
    case 'today': return { from: at(today) }
    case 'yesterday': return { from: at(shiftDays(today, -1)), to: at(today) }
    case 'week': return { from: at(weekStart) }
    case 'lastWeek': return { from: at(shiftDays(weekStart, -7)), to: at(weekStart) }
    case '7d': return { from: at(shiftDays(today, -6)) }
    case 'month': return { from: at(firstOfMonth) }
    case 'lastMonth': {
      const prev = today.m === 1 ? { y: today.y - 1, m: 12, d: 1 } : { y: today.y, m: today.m - 1, d: 1 }
      return { from: at(prev), to: at(firstOfMonth) }
    }
    case '30d': return { from: at(shiftDays(today, -29)) }
    case 'year': return { from: at({ y: today.y, m: 1, d: 1 }) }
    case 'lastYear': return { from: at({ y: today.y - 1, m: 1, d: 1 }), to: at({ y: today.y, m: 1, d: 1 }) }
    default: return {}
  }
}

export const relativeLabel = (rel: Rel) => RELATIVE.find(r => r.value === rel)?.label ?? ''
