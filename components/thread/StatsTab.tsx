'use client'

import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { medal, type CounterInfo } from '@/lib/counterUtils'
import { CounterCell, DateInput } from '@/components/stats/StatsUI'
import { Bar, SkeletonStyles } from '@/components/Skeleton'
import { ColumnHeader, ColumnsMenu, type SortDir } from '@/components/ui/ColumnHeaders'
import { useColumns, type ColumnDef } from '@/lib/useColumns'
import { relativeLabel, relativeRange, type Rel } from '@/app/stats/relative'
import { API } from '@/lib/apiBase'
import WideTabs from './WideTabs'
import YouTab from './YouTab'
import PartnersTable from './PartnersTable'
import { dayStart, useEasternDay } from '@/lib/easternDay'
import { useThreadStats } from '@/lib/threadStatsStore'
import type { DailyHOCEntry } from './ThreadView'

type Key = 'counts' | 'share' | 'gets' | 'assists' | 'palindromes' | 'repdigits'
type Fetched = Exclude<Key, 'share'>

const PATTERN: Record<Fetched, string | undefined> = {
  counts: undefined, gets: 'get', assists: 'assist', palindromes: 'palindrome', repdigits: 'repdigit',
}

const COLUMNS: ColumnDef[] = [
  { key: 'counts', label: 'Counts', on: true },
  { key: 'share', label: 'Share' },
  { key: 'gets', label: 'Gets', on: true },
  { key: 'assists', label: 'Assists' },
  { key: 'palindromes', label: 'Palindromes' },
  { key: 'repdigits', label: 'Repdigits' },
]

const PERIODS: Rel[] = ['today', 'yesterday', 'week', '7d', 'month', '30d', 'year', '', 'custom']
const PERIOD_KEY = 'thread-stats-period'

interface Period { rel: Rel; from: string; to: string }

function savedPeriod(): Period {
  try {
    const v = JSON.parse(localStorage.getItem(PERIOD_KEY) ?? 'null')
    if (v && PERIODS.includes(v.rel)) return { rel: v.rel, from: String(v.from ?? ''), to: String(v.to ?? '') }
  } catch {}
  return { rel: 'today', from: '', to: '' }
}

function usePeriod() {
  const [period, setPeriod] = useState<Period>(savedPeriod)
  const update = (next: Partial<Period>) => setPeriod(prev => {
    const merged = { ...prev, ...next }
    try { localStorage.setItem(PERIOD_KEY, JSON.stringify(merged)) } catch {}
    return merged
  })
  return [period, update] as const
}

function PeriodSelect({ value, onChange }: { value: Rel; onChange: (v: Rel) => void }) {
  return (
    <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start', color: 'var(--thread-ink)' }}>
      <select
        value={value}
        onChange={e => onChange(e.currentTarget.value as Rel)}
        aria-label="Period"
        style={{
          appearance: 'none', cursor: 'pointer', font: 'inherit', fontSize: 12.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase',
          color: 'inherit', background: 'rgb(var(--ink-rgb) / 0.06)', border: '1.5px solid rgb(var(--ink-rgb) / 0.22)', borderRadius: 7, padding: '3px 26px 3px 10px',
        }}
      >
        {PERIODS.map(p => <option key={p} value={p}>{relativeLabel(p).replace('…', '')}</option>)}
      </select>
      <span aria-hidden style={{ position: 'absolute', right: 10, top: '50%', width: 6, height: 6, marginTop: -5, borderRight: '1.8px solid currentColor', borderBottom: '1.8px solid currentColor', transform: 'rotate(45deg)', pointerEvents: 'none' }} />
    </span>
  )
}

const LIMIT = 500
const PAD = 16
const RANK_WIDTH = 34
const VALUE_WIDTH = 70

type Board = Map<string, number>

interface Result { boards: Partial<Record<Fetched, Board>>; totals: Partial<Record<Fetched, number>>; counters: Map<string, CounterInfo> }

function windowFor(rel: Rel, from: string, to: string): { from?: number; to?: number } {
  if (rel !== 'custom') return relativeRange(rel)
  return { from: from ? dayStart(from) : undefined, to: to ? dayStart(to, 1) : undefined }
}

async function fetchBoard(threadUUID: string, key: Fetched, range: { from?: number; to?: number }) {
  const res = await fetch(`${API}/api/stats/query`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
    body: JSON.stringify({ measure: 'counts', groupBy: ['counter'], threads: [threadUUID], pattern: PATTERN[key], limit: LIMIT, ...range }),
  })
  if (!res.ok) throw new Error(String(res.status))
  const d: { rows?: [string, number][]; counters?: CounterInfo[] } = await res.json()
  return { board: new Map(d.rows ?? []), counters: d.counters ?? [] }
}

async function fetchTotal(threadUUID: string, key: Fetched, range: { from?: number; to?: number }) {
  const res = await fetch(`${API}/api/stats/query`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
    body: JSON.stringify({ measure: 'counts', groupBy: [], threads: [threadUUID], pattern: PATTERN[key], ...range }),
  })
  if (!res.ok) throw new Error(String(res.status))
  const d: { rows?: [number][] } = await res.json()
  return Number(d.rows?.[0]?.[0] ?? 0)
}

type Range = { from?: number; to?: number }

const EMPTY_RESULT: Result = { boards: {}, totals: {}, counters: new Map() }

function split(range: Range, todayStart: number): { past: Range | null; live: boolean } {
  const live = range.to === undefined || range.to > todayStart
  if (!live) return { past: range, live }
  if (range.from !== undefined && range.from >= todayStart) return { past: null, live }
  return { past: { ...range, to: todayStart }, live }
}

function useBoards(threadUUID: string | undefined, keys: Fetched[], past: Range | null) {
  const [result, setResult] = useState<(Result & { key: string }) | null>(null)
  const wanted = keys.join(',')
  const key = `${threadUUID}|${wanted}|${past?.from}|${past?.to}`
  const pastFrom = past?.from
  const pastTo = past?.to
  const needed = past !== null
  useEffect(() => {
    if (!threadUUID || !needed) return
    let live = true
    const range = { from: pastFrom, to: pastTo }
    const list = wanted.split(',').filter(Boolean) as Fetched[]
    Promise.all([
      Promise.all(list.map(k => fetchBoard(threadUUID, k, range).catch(() => null))),
      Promise.all(list.map(k => fetchTotal(threadUUID, k, range).catch(() => null))),
    ])
      .then(([all, sums]) => {
        if (!live) return
        const boards: Result['boards'] = {}
        const totals: Result['totals'] = {}
        const counters = new Map<string, CounterInfo>()
        all.forEach((r, i) => {
          if (!r) return
          boards[list[i]] = r.board
          for (const c of r.counters) counters.set(c.uuid, c)
        })
        sums.forEach((t, i) => { if (t != null) totals[list[i]] = t })
        setResult({ boards, totals, counters, key })
      })
    return () => { live = false }
  }, [threadUUID, wanted, needed, pastFrom, pastTo, key])
  if (!needed) return EMPTY_RESULT
  return result?.key === key ? result : null
}

interface Row { uuid: string; counter?: CounterInfo; values: Record<Key, number> }

function rowsFrom(result: Result): { rows: Row[]; total: number } {
  const total = result.totals.counts ?? 0
  const uuids = new Set<string>()
  for (const b of Object.values(result.boards)) for (const u of b.keys()) uuids.add(u)
  const rows = [...uuids].map(uuid => {
    const values = {} as Record<Key, number>
    for (const k of Object.keys(PATTERN) as Fetched[]) values[k] = result.boards[k]?.get(uuid) ?? 0
    values.share = total ? values.counts / total : 0
    return { uuid, counter: result.counters.get(uuid), values }
  })
  return { rows, total }
}

const LIVE_KEYS: Fetched[] = ['counts', 'gets', 'assists', 'palindromes', 'repdigits']

function withLive(result: Result | null, daily: DailyHOCEntry[]): Result | null {
  if (!result || !daily.length) return result
  const boards: Result['boards'] = {}
  const totals: Result['totals'] = { ...result.totals }
  for (const k of LIVE_KEYS) boards[k] = new Map(result.boards[k] ?? [])
  const counters = new Map(result.counters)
  for (const e of daily) {
    const uuid = e.counter?.uuid
    if (!uuid) continue
    if (!counters.has(uuid)) counters.set(uuid, e.counter)
    for (const k of LIVE_KEYS) {
      const n = e[k] ?? 0
      if (!n) continue
      boards[k]!.set(uuid, (boards[k]!.get(uuid) ?? 0) + n)
      totals[k] = (totals[k] ?? 0) + n
    }
  }
  return { boards, totals, counters }
}

function shown(key: Key, v: number) {
  if (key === 'share') return v === 1 ? '100%' : `${(v * 100).toFixed(v >= 0.1 ? 1 : 2)}%`
  return v.toLocaleString()
}

const num: CSSProperties = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontFamily: 'var(--font-sans)', whiteSpace: 'nowrap' }

const GAP = 8
const NAME_MIN = 110
const MENU_WIDTH = 18

function minWidth(count: number) {
  return RANK_WIDTH + NAME_MIN + count * VALUE_WIDTH + MENU_WIDTH + (count + 2) * GAP + PAD
}

function template(count: number) {
  return `${RANK_WIDTH}px minmax(${NAME_MIN}px, 1fr) repeat(${count}, ${VALUE_WIDTH}px) ${MENU_WIDTH}px`
}

function Leaderboard({ threadUUID, signedIn, viewerUUID }: { threadUUID?: string; signedIn: boolean; viewerUUID?: string }) {
  const cols = useColumns('thread-stats', COLUMNS, signedIn)
  const keys = cols.shown as Key[]
  const [{ rel, from, to }, setPeriod] = usePeriod()
  const [sort, setSort] = useState<{ key: Key; dir: SortDir }>({ key: 'counts', dir: 'desc' })
  const fetched = useMemo(() => {
    const need = new Set<Fetched>(['counts'])
    for (const k of keys) if (k !== 'share') need.add(k)
    return [...need].sort()
  }, [keys])
  const day = useEasternDay()
  const { past, live } = useMemo(() => split(windowFor(rel, from, to), dayStart(day)), [rel, from, to, day])
  const fetchedResult = useBoards(threadUUID, fetched, past)
  const { dailyHOC } = useThreadStats()
  const result = useMemo(() => (live ? withLive(fetchedResult, dailyHOC) : fetchedResult), [live, fetchedResult, dailyHOC])
  const sortKey = keys.includes(sort.key) ? sort.key : keys[0] ?? 'counts'
  const dir = keys.includes(sort.key) ? sort.dir : 'desc'

  const { rows, total } = useMemo(() => {
    if (!result) return { rows: [] as Row[], total: 0 }
    const r = rowsFrom(result)
    const visible = r.rows.filter(x => keys.some(k => x.values[k] > 0))
    visible.sort((a, b) => (dir === 'desc' ? b.values[sortKey] - a.values[sortKey] : a.values[sortKey] - b.values[sortKey]) || a.uuid.localeCompare(b.uuid))
    return { rows: visible, total: r.total }
  }, [result, keys, sortKey, dir])

  const ranks = useMemo(() => {
    const out: number[] = []
    rows.forEach((r, i) => { out.push(i > 0 && r.values[sortKey] === rows[i - 1].values[sortKey] ? out[i - 1] : i + 1) })
    return out
  }, [rows, sortKey])

  const grid: CSSProperties = { display: 'grid', gridTemplateColumns: template(keys.length), alignItems: 'center', columnGap: GAP, padding: `0 ${PAD}px 0 0` }

  return (
    <>
      <div style={{ padding: `0 ${PAD}px`, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <PeriodSelect value={rel} onChange={r => setPeriod({ rel: r })} />
        {rel === 'custom' && (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <DateInput label="From" value={from} onChange={v => setPeriod({ from: v })} />
            <DateInput label="To" value={to} onChange={v => setPeriod({ to: v })} />
          </div>
        )}
      </div>
      <div style={{ overflowX: 'auto', marginTop: 10 }}>
        <div style={{ width: '100%', minWidth: minWidth(keys.length), fontSize: 13 }}>
          <div style={{ ...grid, fontSize: 11, color: 'var(--thread-muted)', padding: `6px ${PAD}px 6px 0`, borderBottom: '1px solid var(--thread-line)' }}>
            <span style={{ textAlign: 'center' }}>#</span>
            <span>Counter</span>
            {keys.map((k, i) => (
              <ColumnHeader
                key={k}
                label={cols.all.find(c => c.key === k)!.label}
                column={cols.all.find(c => c.key === k)!}
                index={i}
                count={keys.length}
                align="right"
                sort={sortKey === k ? dir : null}
                onSort={d => setSort({ key: k, dir: d })}
                onShift={d => cols.shift(k, d)}
                onHide={() => cols.setOn(k, false)}
              />
            ))}
            <ColumnsMenu columns={cols.all} onToggle={cols.setOn} />
          </div>
          {!result ? (
            <>
              <SkeletonStyles />
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} style={{ ...grid, padding: `7px ${PAD}px 7px 0` }}>
                  <span />
                  <Bar w={110} h={12} />
                  {keys.map(k => <Bar key={k} w={50} h={12} style={{ justifySelf: 'end' }} />)}
                  <span />
                </div>
              ))}
            </>
          ) : (
            <>
              {total > 0 && (
                <div style={{ ...grid, padding: `6px ${PAD}px 6px 0`, borderBottom: '1px solid var(--thread-line)', fontWeight: 800, color: 'var(--thread-ink)' }}>
                  <span />
                  <span>Everyone</span>
                  {keys.map(k => <span key={k} style={num}>{k === 'share' ? shown(k, 1) : (result.totals[k] ?? 0).toLocaleString()}</span>)}
                  <span />
                </div>
              )}
              {rows.map((r, i) => {
                const m = dir === 'desc' ? medal(ranks[i]) : null
                const you = r.uuid === viewerUUID
                return (
                  <div key={r.uuid} style={{ ...grid, borderBottom: '1px solid var(--thread-line)', background: you ? 'var(--thread-accent-soft)' : undefined }}>
                    <span style={{ alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center', width: RANK_WIDTH, fontSize: 11, fontWeight: m ? 700 : 400, background: m?.bg ?? 'transparent', color: m?.color ?? 'var(--thread-muted)' }}>
                      {ranks[i]}
                    </span>
                    <span style={{ padding: '5px 0', minWidth: 0 }}>
                      {r.counter ? <CounterCell counter={r.counter} /> : <span style={{ color: 'var(--thread-muted)' }}>Unknown</span>}
                    </span>
                    {keys.map(k => (
                      <span key={k} style={{ ...num, color: r.values[k] ? 'var(--thread-ink)' : 'var(--thread-muted)', fontWeight: k === sortKey ? 700 : 400 }}>
                        {shown(k, r.values[k])}
                      </span>
                    ))}
                    <span />
                  </div>
                )
              })}
              {rows.length === 0 && <div style={{ padding: `12px ${PAD}px`, fontSize: 12, color: 'var(--thread-muted)' }}>No counts</div>}
            </>
          )}
        </div>
      </div>
    </>
  )
}

interface StatsTabProps {
  threadUUID?: string
  viewerUUID?: string
}

export default function StatsTab({ threadUUID, viewerUUID }: StatsTabProps) {
  const canYou = !!viewerUUID && !!threadUUID
  const [view, setView] = useState<'everyone' | 'you' | 'partners'>('everyone')

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: canYou ? '0 0 12px' : '12px 0' }}>
      {canYou && (
        <div style={{ marginBottom: 12 }}>
          <WideTabs options={[{ value: 'everyone' as const, label: 'Everyone' }, { value: 'you' as const, label: 'You' }, { value: 'partners' as const, label: 'Partners' }]} value={view} onChange={setView} />
        </div>
      )}
      {view === 'you' && canYou
        ? <div style={{ padding: `0 ${PAD}px` }}><YouTab counter={viewerUUID!} thread={threadUUID!} /></div>
        : view === 'partners' && canYou
        ? <div style={{ padding: `0 ${PAD}px` }}><PartnersTable counter={viewerUUID!} thread={threadUUID!} /></div>
        : <Leaderboard threadUUID={threadUUID} signedIn={!!viewerUUID} viewerUUID={viewerUUID} />}
    </div>
  )
}
