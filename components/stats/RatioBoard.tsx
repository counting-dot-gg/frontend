'use client'

import { useEffect, useState } from 'react'
import { API } from '@/lib/apiBase'
import { buildCounterMap, medal, type CounterInfo } from '@/lib/counterUtils'
import { CounterCell, Empty, ErrorBox, NumInput, Spinner, th, describeNetworkFailure } from './StatsUI'
import type { ThreadTraits } from '@/app/stats/request'

export type RatioKind = 'double' | 'odd'

interface RatioRow {
  uuid: string
  part: number
  total: number
}

interface RatioData {
  rows: RatioRow[]
  counters: CounterInfo[]
}

const SIDES: Record<RatioKind, [string, string]> = { double: ['Double', 'Non-double'], odd: ['Odd', 'Even'] }
const DEFAULT_MIN_COUNTS = '1000'

const cell: React.CSSProperties = { padding: '5px 8px' }
const num: React.CSSProperties = {
  ...cell, textAlign: 'right', fontFamily: 'monospace', fontVariantNumeric: 'tabular-nums', color: 'var(--ink-2)',
}
const pct = (r: number) => `${(r * 100).toFixed(1)}%`

function SortHeader({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <th style={{ ...th, textAlign: 'right' }}>
      <button
        onClick={onClick}
        aria-pressed={active}
        style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: active ? 800 : 600, color: active ? 'var(--foreground)' : 'inherit' }}
      >
        {label}{active ? ' ↓' : ''}
      </button>
    </th>
  )
}

export default function RatioBoard({ kind, threads, skipThreads, traits, includeBanned, authors, exclude, from, to }: {
  kind: RatioKind
  threads: string[]
  skipThreads: string[]
  traits?: ThreadTraits
  includeBanned: boolean
  authors: string[]
  exclude: string[]
  from?: number
  to?: number
}) {
  const key = JSON.stringify({ kind, threads, excludeThreads: skipThreads, threadTraits: traits, includeBanned, from, to })
  const [state, setState] = useState<{ key: string; data?: RatioData; error?: string } | null>(null)
  const [minCounts, setMinCounts] = useState(DEFAULT_MIN_COUNTS)
  const [byRest, setByRest] = useState(false)

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/ratios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ctrl.signal,
      body: key,
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: RatioData) => setState({ key, data }))
      .catch(e => { if (!ctrl.signal.aborted) setState({ key, error: describeNetworkFailure(e, 'ratios') }) })
    return () => ctrl.abort()
  }, [key])

  if (!state || state.key !== key) return <Spinner />
  if (state.error) return <ErrorBox message={state.error} />
  const data = state.data!
  const counters = buildCounterMap(data.counters)
  const least = Number(minCounts) || 0
  const share = (r: RatioRow) => (byRest ? r.total - r.part : r.part) / r.total
  const rows = data.rows
    .filter(r => r.total >= least && (!authors.length || authors.includes(r.uuid)) && !exclude.includes(r.uuid))
    .sort((a, b) => share(b) - share(a) || b.total - a.total)
  const [partLabel, restLabel] = SIDES[kind]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <NumInput label="Min counts" value={minCounts} onChange={setMinCounts} />
      </div>
      {rows.length === 0 ? (
        <Empty>No counts</Empty>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, tableLayout: 'fixed' }}>
          <colgroup>
            <col style={{ width: 36 }} />
            <col />
            <col style={{ width: 100 }} />
            <col style={{ width: 100 }} />
            <col style={{ width: 100 }} />
          </colgroup>
          <thead>
            <tr style={{ borderBottom: '1px solid rgb(var(--ink-rgb) / 0.08)' }}>
              <th style={{ ...th, textAlign: 'center' }}>#</th>
              <th style={{ ...th, textAlign: 'left' }}>Counter</th>
              <SortHeader label={partLabel} active={!byRest} onClick={() => setByRest(false)} />
              <SortHeader label={restLabel} active={byRest} onClick={() => setByRest(true)} />
              <th style={{ ...th, textAlign: 'right' }}>Counts</th>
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
                  <td style={{ ...num, fontWeight: byRest ? 400 : 700, color: byRest ? 'var(--ink-2)' : 'var(--ink-1)' }}>{pct(r.part / r.total)}</td>
                  <td style={{ ...num, fontWeight: byRest ? 700 : 400, color: byRest ? 'var(--ink-1)' : 'var(--ink-2)' }}>{pct((r.total - r.part) / r.total)}</td>
                  <td style={num}>{r.total.toLocaleString()}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
