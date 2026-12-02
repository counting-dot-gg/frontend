'use client'

import { useEffect, useRef } from 'react'
import type { Q } from './request'
import type { Measure } from './shape'
import { relativeRange } from './relative'
import { DEFAULT_VIEW } from './view'

export type Special = 'speed' | 'best' | 'ratios' | 'robs'

interface QueryView {
  key: string
  label: string
  title: (scope: string | null) => string
  q: Partial<Q>
}

const PLAIN = { split: '', pattern: '', patternArg: '', view: DEFAULT_VIEW } as const

export const QUERY_VIEWS: QueryView[] = [
  { key: 'counts', label: 'Counts', title: t => `${t ?? 'Sitewide'} counts`, q: { measure: 'counts', by: 'counter', ...PLAIN } },
  { key: 'daily', label: 'Daily', title: t => `${t ? `${t} c` : 'C'}ounts per day`, q: { measure: 'counts', by: 'day', ...PLAIN } },
  { key: 'race', label: 'Race', title: t => `${t ? `${t} r` : 'Counter r'}ace`, q: { measure: 'counts', by: 'day', ...PLAIN, split: 'counter', view: { ...DEFAULT_VIEW, cum: true } } },
  { key: 'gets', label: 'Gets', title: t => `Most gets${t ? ` in ${t}` : ''}`, q: { measure: 'counts', by: 'counter', ...PLAIN, pattern: 'get' } },
  { key: 'assists', label: 'Assists', title: t => `Most assists${t ? ` in ${t}` : ''}`, q: { measure: 'counts', by: 'counter', ...PLAIN, pattern: 'assist' } },
  { key: 'time', label: 'Time', title: t => `Time spent counting${t ? ` in ${t}` : ''}`, q: { measure: 'seconds', by: 'counter', ...PLAIN } },
  { key: 'palindromes', label: 'Palindromes', title: t => `Most palindromes${t ? ` in ${t}` : ''}`, q: { measure: 'counts', by: 'counter', ...PLAIN, pattern: 'palindrome' } },
  { key: 'repdigits', label: 'Repdigits', title: t => `Most repdigits${t ? ` in ${t}` : ''}`, q: { measure: 'counts', by: 'counter', ...PLAIN, pattern: 'repdigit' } },
]

const BOARD_RESET = { by: 'counter', split: '', pattern: '', patternArg: '', num: '' } as const

const SPECIAL_VIEWS: { key: Special; label: string; measure: Measure }[] = [
  { key: 'speed', label: 'Speed', measure: 'getSpeed' },
  { key: 'best', label: 'Best', measure: 'bestDay' },
  { key: 'ratios', label: 'Ratios', measure: 'accuracy' },
  { key: 'robs', label: 'Robs', measure: 'robs' },
]

export function specialOf(m: Measure): Special | null {
  if (m === 'getSpeed' || m === 'splitSpeed') return 'speed'
  if (m === 'bestDay' || m === 'bestHour' || m === 'bestMinute' || m === 'bestSecond') return 'best'
  if (m === 'accuracy' || m === 'doubleShare' || m === 'oddShare') return 'ratios'
  if (m === 'robs') return m
  return null
}


const matches = (q: Q, patch: Partial<Q>) =>
  Object.entries(patch).every(([k, v]) => JSON.stringify(q[k as keyof Q]) === JSON.stringify(v))

const UNSCOPED: Partial<Q> = { authors: [], exclude: [], num: '' }

export function viewTitle(q: Q, threadTitle: (uuid: string) => string | undefined): string | null {
  const view = QUERY_VIEWS.find(v => matches(q, v.q) && matches(q, UNSCOPED))
  if (!view || q.threads.length > 1) return null
  const scope = q.threads.length === 1 ? threadTitle(q.threads[0]) ?? null : null
  return view.title(scope)
}


const easternDay = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

export function dayRange(q: Q): { startDate?: string; endDate?: string } {
  if (q.rel === 'custom') return { startDate: q.from || undefined, endDate: q.to || undefined }
  const { from, to } = relativeRange(q.rel)
  return {
    startDate: from === undefined ? undefined : easternDay(from),
    endDate: easternDay(to === undefined ? Date.now() : to - 1),
  }
}

const ROW_CSS = `
.views-line { display: flex; align-items: center; gap: 12px; border-bottom: 1px solid rgb(var(--ink-rgb) / 0.1); }
.tab-row { display: flex; flex: 1; min-width: 0; flex-wrap: wrap; align-items: stretch; column-gap: 18px; }
@media (max-width: 899px) {
  .tab-row { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin-left: -16px; padding-left: 16px; }
  .tab-row::-webkit-scrollbar { display: none; }
}
`

function useScrolledIntoView<T extends HTMLElement>(active: boolean) {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [active])
  return ref
}

const tabStyle = (active: boolean): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', padding: '10px 0', marginBottom: -1, background: 'none', border: 'none',
  borderBottom: `2px solid ${active ? 'var(--primary)' : 'transparent'}`, cursor: 'pointer', whiteSpace: 'nowrap',
  fontSize: 14, fontWeight: active ? 800 : 600, textDecoration: 'none',
  color: active ? 'var(--foreground)' : 'var(--muted-foreground)',
})

function Tab({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  const ref = useScrolledIntoView<HTMLButtonElement>(active)
  return <button ref={ref} role="tab" aria-selected={active} onClick={onClick} style={tabStyle(active)}>{label}</button>
}


export default function Views({ q, presetId, onView }: {
  q: Q
  presetId: number | null
  onView: (patch: Partial<Q>) => void
}) {
  const builtIn = presetId === null
  const special = specialOf(q.measure)
  return (
    <nav aria-label="Stats views">
      <style>{ROW_CSS}</style>
      <div className="views-line">
      <div className="tab-row" role="tablist">
        {QUERY_VIEWS.map(v => (
          <Tab key={v.key} label={v.label} active={builtIn && !special && matches(q, v.q)} onClick={() => onView(v.q)} />
        ))}
        {SPECIAL_VIEWS.map(v => (
          <Tab key={v.key} label={v.label} active={builtIn && special === v.key} onClick={() => onView({ ...BOARD_RESET, measure: v.measure })} />
        ))}
      </div>
      </div>
    </nav>
  )
}
