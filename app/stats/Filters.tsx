'use client'

import { useState } from 'react'
import { CheckToggle, DateRange, ThreadFilter, UserFilter, fieldBox, parseNumberRange } from '@/components/filters/fields'
import type { CounterInfo } from '@/lib/counterUtils'
import { RELATIVE, type Rel } from './relative'
import { specialOf } from './Views'
import { listsPeople, type Measure } from './shape'
import { PATTERNS, dims, type Q, type Tri } from './request'
import Segmented from '@/components/stats/Segmented'
import { Field, Group, Section, inputStyle, selectStyle } from './ui'

export const ONE_THREAD: Measure[] = ['rollTime', 'getSpeed', 'splitSpeed']

export interface FilterProps {
  q: Q
  update: (patch: Partial<Q>) => void
  filterThreads: { uuid: string; name: string; title: string }[]
  authors: CounterInfo[]
  setAuthors: (cs: CounterInfo[]) => void
  excluded: CounterInfo[]
  setExcluded: (cs: CounterInfo[]) => void
}

type Key = 'threads' | 'skipThreads' | 'double' | 'reset' | 'counters' | 'skipCounters' | 'banned' | 'dates' | 'days' | 'numbers' | 'pattern'

const TRI: { value: Tri; label: string }[] = [
  { value: '', label: 'Any' },
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
]

const CORE: Key[] = ['threads', 'counters', 'dates']

function scopeOf(q: Q) {
  const board = specialOf(q.measure)
  return {
    single: ONE_THREAD.includes(q.measure),
    threads: board !== 'robs',
    counters: !board || board === 'best' || board === 'ratios',
    banned: board === 'best' || board === 'ratios' || (!board && dims(q).some(listsPeople)),
    numbers: !board && q.measure !== 'mistakes' && q.measure !== 'together' && q.measure !== 'rollTime',
  }
}

function fields({ q, update, filterThreads, authors, setAuthors, excluded, setExcluded }: FilterProps) {
  const scope = scopeOf(q)
  const pattern = PATTERNS.find(x => x.value === q.pattern)!
  const badRange = parseNumberRange(q.num) === null
  const badDays = parseNumberRange(q.days) === null

  const available: Key[] = []
  if (scope.threads) available.push('threads')
  if (scope.threads && !scope.single && q.threads.length !== 1) available.push('skipThreads')
  if (scope.threads && !scope.single && q.threads.length !== 1) available.push('double', 'reset')
  if (scope.counters) available.push('counters', 'skipCounters')
  if (scope.banned) available.push('banned')
  available.push('dates')
  if (q.measure === 'bestDay') available.push('days')
  if (scope.numbers) available.push('numbers', 'pattern')

  const active: Record<Key, boolean> = {
    threads: q.threads.length > 0,
    skipThreads: q.skipThreads.length > 0,
    double: q.double !== '',
    reset: q.reset !== '',
    counters: authors.length > 0,
    skipCounters: excluded.length > 0,
    banned: q.banned,
    dates: q.rel !== '',
    days: q.days !== '',
    numbers: q.num !== '',
    pattern: q.pattern !== '',
  }

  const render: Record<Key, React.ReactNode> = {
    threads: (
      <div>
        {scope.single
          ? <ThreadFilter single threads={filterThreads} selected={q.threads} onChange={t => update({ threads: t })} />
          : <ThreadFilter threads={filterThreads} selected={q.threads} omit={q.skipThreads} onChange={t => update({ threads: t })} />}
      </div>
    ),
    skipThreads: (
      <div>
        <ThreadFilter placeholder="Exclude threads" excluded threads={filterThreads} selected={q.skipThreads} omit={q.threads} onChange={t => update({ skipThreads: t })} />
      </div>
    ),
    double: (
      <Group label="Double posting">
        <Segmented stretch value={q.double} options={TRI} onChange={double => update({ double })} />
      </Group>
    ),
    reset: (
      <Group label="Resets on mistakes">
        <Segmented stretch value={q.reset} options={TRI} onChange={reset => update({ reset })} />
      </Group>
    ),
    counters: <div><UserFilter selected={authors} onChange={cs => { setAuthors(cs); update({ authors: cs.map(c => c.uuid) }) }} /></div>,
    skipCounters: (
      <div>
        <UserFilter placeholder="Exclude counters" excluded selected={excluded} onChange={cs => { setExcluded(cs); update({ exclude: cs.map(c => c.uuid) }) }} />
      </div>
    ),
    banned: <div><CheckToggle on={q.banned} onChange={banned => update({ banned })} label="Include banned" /></div>,
    dates: (
      <Field label="When">
        <select value={q.rel} onChange={e => update({ rel: e.target.value as Rel })} style={{ ...selectStyle, fontWeight: q.rel ? 700 : 500 }}>
          {RELATIVE.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        {q.rel === 'custom' && <DateRange from={q.from} to={q.to} onChange={(from, to) => update({ from, to })} />}
      </Field>
    ),
    days: (
      <Field label="Days counted">
        <input
          value={q.days}
          onChange={e => update({ days: e.target.value })}
          placeholder="All, or 30-365"
          aria-invalid={badDays}
          inputMode="numeric"
          style={{ ...inputStyle, fontFamily: 'var(--font-mono)', borderColor: badDays ? 'var(--danger)' : fieldBox.borderColor }}
        />
      </Field>
    ),
    numbers: (
      <Field label="Numbers">
        <input
          value={q.num}
          onChange={e => update({ num: e.target.value })}
          placeholder="All, or 1000-1999"
          aria-invalid={badRange}
          inputMode="numeric"
          style={{ ...inputStyle, fontFamily: 'var(--font-mono)', borderColor: badRange ? 'var(--danger)' : fieldBox.borderColor }}
        />
      </Field>
    ),
    pattern: (
      <div style={{ display: 'grid', gridTemplateColumns: pattern.arg !== undefined ? 'minmax(0, 1fr) 96px' : 'minmax(0, 1fr)', gap: 8 }}>
        <select
          aria-label="Number pattern"
          value={q.pattern}
          onChange={e => {
            const next = PATTERNS.find(x => x.value === e.target.value)!
            update({ pattern: next.value, patternArg: next.arg ?? '' })
          }}
          style={selectStyle}
        >
          {PATTERNS.map(x => <option key={x.value} value={x.value}>{x.label}</option>)}
        </select>
        {pattern.arg !== undefined && (
          <input
            value={q.patternArg}
            onChange={e => update({ patternArg: e.target.value.replace(/\D/g, '') })}
            aria-label={pattern.label}
            inputMode="numeric"
            style={{ ...inputStyle, fontFamily: 'var(--font-mono)' }}
          />
        )}
      </div>
    ),
  }

  return { available, active, render }
}

export default function FilterSection(p: FilterProps) {
  const { available, active, render } = fields(p)
  const core = available.filter(k => CORE.includes(k))
  const more = available.filter(k => !CORE.includes(k))
  const hidden = more.filter(k => active[k]).length
  const [open, setOpen] = useState(hidden > 0)
  return (
    <Section title="Filter">
      {core.map(k => <div key={k} style={{ display: 'contents' }}>{render[k]}</div>)}
      {more.length > 0 && (
        <button
          onClick={() => setOpen(v => !v)}
          aria-expanded={open}
          style={{
            alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', padding: '2px 0',
            cursor: 'pointer', fontSize: 13, fontWeight: 800, color: 'var(--primary)',
          }}
        >
          {open ? 'Fewer filters' : 'More filters'}
          {!open && hidden > 0 && (
            <span style={{
              minWidth: 18, height: 18, borderRadius: 999, padding: '0 5px', boxSizing: 'border-box', display: 'inline-grid', placeItems: 'center',
              fontSize: 11, background: 'var(--primary)', color: 'var(--primary-foreground)',
            }}>
              {hidden}
            </span>
          )}
        </button>
      )}
      {open && more.map(k => <div key={k} style={{ display: 'contents' }}>{render[k]}</div>)}
    </Section>
  )
}
