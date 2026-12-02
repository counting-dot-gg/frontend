'use client'

import { useEffect, useState } from 'react'
import { API } from '@/lib/apiBase'
import { buildCounterMap, medal, type CounterInfo } from '@/lib/counterUtils'
import { CounterCell, Empty, ErrorBox, Spinner, th, describeNetworkFailure } from './StatsUI'
import type { ThreadTraits } from '@/app/stats/request'

interface AccuracyRow {
  counter: string
  counts: number
  mistakes: number
  accuracy: number
}

interface AccuracyData {
  rows: AccuracyRow[]
  counters: CounterInfo[]
}

const cell: React.CSSProperties = { padding: '5px 8px' }
const num: React.CSSProperties = {
  ...cell, textAlign: 'right', fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', color: 'var(--ink-2)',
}
const pct = (r: number) => `${(r * 100).toFixed(2)}%`

export default function AccuracyBoard({ threads, skipThreads, traits, includeBanned, authors, exclude, from, to }: {
  threads: string[]
  skipThreads: string[]
  traits?: ThreadTraits
  includeBanned: boolean
  authors: string[]
  exclude: string[]
  from?: number
  to?: number
}) {
  const key = JSON.stringify({ threads, excludeThreads: skipThreads, threadTraits: traits, includeBanned, from, to })
  const [state, setState] = useState<{ key: string; data?: AccuracyData; error?: string } | null>(null)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/accuracy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: key,
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: AccuracyData) => setState({ key, data }))
      .catch(e => { if (!ctrl.signal.aborted) setState({ key, error: describeNetworkFailure(e, 'accuracy') }) })
    return () => ctrl.abort()
  }, [key])

  if (!state || state.key !== key) return <Spinner />
  if (state.error) return <ErrorBox message={state.error} />
  const data = state.data!
  const rows = data.rows.filter(r => (!authors.length || authors.includes(r.counter)) && !exclude.includes(r.counter))
  if (!rows.length) return <Empty>No counts</Empty>
  const counters = buildCounterMap(data.counters)

  return (
    <div>
      <style>{'@media (max-width: 559px) { .acc-wide { display: none; } }'}</style>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
        <colgroup>
          <col style={{ width: 36 }} />
          <col />
          <col style={{ width: 90 }} />
          <col className="acc-wide" style={{ width: 100 }} />
          <col className="acc-wide" style={{ width: 90 }} />
        </colgroup>
        <thead>
          <tr style={{ borderBottom: '1px solid rgb(var(--ink-rgb) / 0.08)' }}>
            <th style={{ ...th, textAlign: 'center' }}>#</th>
            <th style={{ ...th, textAlign: 'left' }}>Counter</th>
            <th style={{ ...th, textAlign: 'right' }}>Accuracy</th>
            <th className="acc-wide" style={{ ...th, textAlign: 'right' }}>Counts</th>
            <th className="acc-wide" style={{ ...th, textAlign: 'right' }}>Mistakes</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const c = counters.get(r.counter)
            const m = medal(i + 1)
            return (
              <tr key={r.counter} style={{ borderBottom: '1px solid rgb(var(--ink-rgb) / 0.04)' }}>
                <td style={{
                  ...cell, textAlign: 'center', background: m?.bg ?? 'transparent',
                  color: m?.color ?? 'var(--ink-3)', fontWeight: m ? 700 : 400, fontSize: 12,
                }}>{i + 1}</td>
                <td style={{ ...cell, overflow: 'hidden' }}>{c ? <CounterCell counter={c} /> : r.counter}</td>
                <td style={{ ...num, fontWeight: 700, color: 'var(--ink-1)' }}>{pct(r.accuracy)}</td>
                <td className="acc-wide" style={num}>{r.counts.toLocaleString()}</td>
                <td className="acc-wide" style={num}>{r.mistakes.toLocaleString()}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
