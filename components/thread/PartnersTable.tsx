'use client'

import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import { CounterCell } from '@/components/stats/StatsUI'
import { ColumnHeader, ColumnsMenu, type SortDir } from '@/components/ui/ColumnHeaders'
import { useColumns, type ColumnDef } from '@/lib/useColumns'
import { secs } from '@/lib/speedTime'

interface PartnerRow { uuid: string; count: number; days: number; last: string; splitMs: number | null; getMs: number | null }
interface Reply { rows: PartnerRow[]; counters: CounterInfo[] }

type Key = 'count' | 'splitMs' | 'getMs' | 'days' | 'last'

const COLUMNS: ColumnDef[] = [
  { key: 'count', label: 'Counts', on: true },
  { key: 'splitMs', label: 'Split PB', on: true },
  { key: 'getMs', label: 'Get PB' },
  { key: 'days', label: 'Days' },
  { key: 'last', label: 'Last' },
]

const WIDTH: Record<Key, number> = { count: 58, splitMs: 58, getMs: 62, days: 44, last: 82 }
const GAP = 8
const MENU_WIDTH = 18
const NAME_MIN = 110

const cache = new Map<string, Reply>()

function usePartners(counter: string, thread: string): Reply | null {
  const key = `${counter}|${thread}`
  const [state, setState] = useState<{ key: string; data: Reply | null }>(() => ({ key, data: cache.get(key) ?? null }))
  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`${API}/api/stats/personal/detail`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', signal: ctrl.signal,
      body: JSON.stringify({ counter, threads: [thread], kind: 'partners' }),
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Reply) => {
        cache.set(key, d)
        setState({ key, data: d })
      })
      .catch(() => {})
    return () => ctrl.abort()
  }, [key, counter, thread])
  return state.key === key ? state.data : cache.get(key) ?? null
}

function value(r: PartnerRow, k: Key): number | string | null {
  return r[k]
}

function shown(r: PartnerRow, k: Key): string {
  const v = r[k]
  if (v == null) return '—'
  if (k === 'splitMs' || k === 'getMs') return secs(v as number)
  if (k === 'last') return new Date(`${v}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  return (v as number).toLocaleString()
}

function compare(a: PartnerRow, b: PartnerRow, k: Key, dir: SortDir) {
  const x = value(a, k)
  const y = value(b, k)
  if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
  const d = x < y ? -1 : x > y ? 1 : 0
  return dir === 'asc' ? d : -d
}

const num: CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }

export default function PartnersTable({ counter, thread }: { counter: string; thread: string }) {
  const data = usePartners(counter, thread)
  const cols = useColumns('you-partners', COLUMNS, true)
  const keys = cols.shown as Key[]
  const [sort, setSort] = useState<{ key: Key; dir: SortDir }>({ key: 'count', dir: 'desc' })
  const sortKey = keys.includes(sort.key) ? sort.key : keys[0] ?? 'count'
  const dir = keys.includes(sort.key) ? sort.dir : 'desc'
  const counters = useMemo(() => new Map((data?.counters ?? []).map(c => [c.uuid, c])), [data])
  const rows = useMemo(() => [...(data?.rows ?? [])].sort((a, b) => compare(a, b, sortKey, dir) || b.count - a.count), [data, sortKey, dir])
  if (!data) return null
  if (!data.rows.length) return <div style={{ fontSize: 12, color: 'var(--thread-muted)' }}>No partners yet</div>
  const minWidth = NAME_MIN + keys.reduce((a, k) => a + WIDTH[k], 0) + MENU_WIDTH + (keys.length + 1) * GAP
  const template = `minmax(${NAME_MIN}px, 1fr) ${keys.map(k => `${WIDTH[k]}px`).join(' ')} ${MENU_WIDTH}px`
  const grid: CSSProperties = { display: 'grid', gridTemplateColumns: template, alignItems: 'center', columnGap: GAP }
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
      <div style={{ overflowX: 'auto' }}>
        <div style={{ minWidth }}>
          <div style={{ ...grid, fontSize: 11, color: 'var(--thread-muted)', paddingBottom: 4, borderBottom: '1px solid var(--thread-line)' }}>
            <span>Counter</span>
            {keys.map((k, i) => {
              const column = cols.all.find(c => c.key === k)!
              return (
                <ColumnHeader
                  key={k}
                  label={column.label}
                  column={column}
                  index={i}
                  count={keys.length}
                  align="right"
                  sort={sortKey === k ? dir : null}
                  onSort={d => setSort({ key: k, dir: d })}
                  onShift={d => cols.shift(k, d)}
                  onHide={() => cols.setOn(k, false)}
                />
              )
            })}
            <ColumnsMenu columns={cols.all} onToggle={cols.setOn} />
          </div>
          {rows.map(r => {
            const c = counters.get(r.uuid)
            return (
              <div key={r.uuid} style={{ ...grid, padding: '3px 0', borderBottom: '1px solid var(--thread-line)' }}>
                <span style={{ minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap' }}>
                  {c ? <CounterCell counter={c} /> : <span style={{ color: 'var(--thread-muted)' }}>Unknown</span>}
                </span>
                {keys.map(k => (
                  <span key={k} style={{ ...num, color: r[k] == null ? 'var(--thread-muted)' : 'var(--thread-ink)', fontWeight: k === sortKey ? 700 : 400 }}>
                    {shown(r, k)}
                  </span>
                ))}
                <span />
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
