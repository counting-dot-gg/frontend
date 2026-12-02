'use client'

import { useEffect, useState } from 'react'
import { API } from '@/lib/apiBase'
import { buildCounterMap, medal, type CounterInfo } from '@/lib/counterUtils'
import { CounterCell, Empty, ErrorBox, Spinner, th, describeNetworkFailure } from './StatsUI'
import type { ThreadTraits } from '@/app/stats/request'

interface DayRow {
  uuid: string
  count: number
  bestDay: string
  daysCount: number
}

interface DaysData {
  rows: DayRow[]
  counters: CounterInfo[]
}

const cell: React.CSSProperties = { padding: '5px 8px' }
const num: React.CSSProperties = {
  ...cell, textAlign: 'right', fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', color: 'var(--ink-2)',
}

export type BestGrain = 'day' | 'hour' | 'minute' | 'second'

const FORMAT: Record<BestGrain, Intl.DateTimeFormatOptions> = {
  day: { year: 'numeric', month: 'short', day: 'numeric' },
  hour: { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric' },
  minute: { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  second: { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' },
}

const SPAN_LABEL: Partial<Record<BestGrain, string>> = { day: 'Days' }
const AT_WIDTH: Record<BestGrain, number> = { day: 120, hour: 150, minute: 170, second: 190 }

function prettyAt(key: string, grain: BestGrain) {
  const [y, mo, d, h, mi, se] = key.split(/[- :]/).map(Number)
  return new Date(y, mo - 1, d, h || 0, mi || 0, se || 0).toLocaleString(undefined, FORMAT[grain])
}

export default function BestDaysBoard({ grain, threads, skipThreads, traits, includeBanned, authors, exclude, daysCounted = {}, from, to }: {
  grain: BestGrain
  threads: string[]
  skipThreads: string[]
  traits?: ThreadTraits
  includeBanned: boolean
  authors: string[]
  exclude: string[]
  daysCounted?: { min?: number; max?: number }
  from?: number
  to?: number
}) {
  const key = JSON.stringify({ grain, threads, excludeThreads: skipThreads, threadTraits: traits, includeBanned, from, to })
  const [state, setState] = useState<{ key: string; data?: DaysData; error?: string } | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/days`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: key,
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: DaysData) => setState({ key, data }))
      .catch(e => { if (!ctrl.signal.aborted) setState({ key, error: describeNetworkFailure(e, 'best days') }) })
    return () => ctrl.abort()
  }, [key])

  if (!state || state.key !== key) return <Spinner />
  if (state.error) return <ErrorBox message={state.error} />
  const data = state.data!
  const counters = buildCounterMap(data.counters)
  const { min: lo, max: hi } = daysCounted
  const spanLabel = SPAN_LABEL[grain]
  const rows = data.rows.filter(r => (!spanLabel || ((lo === undefined || r.daysCount >= lo) && (hi === undefined || r.daysCount <= hi)))
    && (!authors.length || authors.includes(r.uuid)) && !exclude.includes(r.uuid))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {rows.length === 0 ? (
        <Empty>No counts</Empty>
      ) : (
        <div>
          <style>{'@media (max-width: 559px) { .days-wide { display: none; } }'}</style>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: 36 }} />
              <col />
              <col style={{ width: 90 }} />
              {spanLabel && <col className="days-wide" style={{ width: 70 }} />}
              <col style={{ width: AT_WIDTH[grain] }} />
            </colgroup>
            <thead>
              <tr style={{ borderBottom: '1px solid rgb(var(--ink-rgb) / 0.08)' }}>
                <th style={{ ...th, textAlign: 'center' }}>#</th>
                <th style={{ ...th, textAlign: 'left' }}>Counter</th>
                <th style={{ ...th, textAlign: 'right' }}>Counts</th>
                {spanLabel && <th className="days-wide" style={{ ...th, textAlign: 'right' }}>{spanLabel}</th>}
                <th style={{ ...th, textAlign: 'right' }}>When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const c = counters.get(r.uuid)
                const m = medal(i + 1)
                return (
                  <tr key={r.uuid} style={{ borderBottom: '1px solid rgb(var(--ink-rgb) / 0.04)' }}>
                    <td style={{
                      ...cell, textAlign: 'center', background: m?.bg ?? 'transparent',
                      color: m?.color ?? 'var(--ink-3)', fontWeight: m ? 700 : 400, fontSize: 12,
                    }}>{i + 1}</td>
                    <td style={{ ...cell, overflow: 'hidden' }}>{c ? <CounterCell counter={c} /> : r.uuid}</td>
                    <td style={{ ...num, fontWeight: 700, color: 'var(--ink-1)' }}>{r.count.toLocaleString()}</td>
                    {spanLabel && <td className="days-wide" style={num}>{r.daysCount.toLocaleString()}</td>}
                    <td style={{ ...num, fontFamily: 'inherit', fontSize: 12 }}>{prettyAt(r.bestDay, grain)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
