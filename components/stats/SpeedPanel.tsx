'use client'

import { useEffect, useMemo, useState } from 'react'
import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'
import { SpeedTable, type SpeedRecord } from './SpeedTable'
import Segmented from './Segmented'
import { ErrorBox, Spinner, describeHttpFailure, describeNetworkFailure } from './StatsUI'

export type Kind = 'speed' | 'splitSpeed'
type Sort = 'fastest' | 'slowest' | 'newest' | 'oldest'
type SpeedTableProps = React.ComponentProps<typeof SpeedTable>

interface Reply {
  records?: SpeedRecord[]
  counters?: CounterInfo[]
  hallOfSpeed?: SpeedTableProps['hallOfSpeedRows']
  hallOfSpeedRealOnly?: SpeedTableProps['hallOfSpeedRows']
  distributionStats?: SpeedTableProps['distributionStats']
  distributionStatsRealOnly?: SpeedTableProps['distributionStats']
  total?: number
  hasMore?: boolean
}

interface Loaded {
  key: string
  first?: Reply
  more: SpeedRecord[]
  pages: Set<number>
  hasMore: boolean
  loadingMore: boolean
  counters: Map<string, CounterInfo>
  error?: string
}

export interface SpeedViewer {
  uuid: string
  moderator: boolean
  restricted: boolean
}

const PAGE_SIZE = 50
const KINDS: { value: Kind; label: string }[] = [
  { value: 'speed', label: 'Gets' },
  { value: 'splitSpeed', label: 'Splits' },
]

function counterMap(prev: Map<string, CounterInfo>, list: CounterInfo[] = []) {
  const next = new Map(prev)
  for (const c of list) if (!c.roles?.includes('banned')) next.set(c.uuid, c)
  return next
}

async function fetchPage(request: object, index: number): Promise<Reply> {
  const res = await fetch(`${API}/api/stats/speed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ ...request, offset: index * PAGE_SIZE, limit: PAGE_SIZE }),
  })
  if (!res.ok) throw new Error(await describeHttpFailure(res, 'speed records'))
  return res.json()
}

export default function SpeedPanel({ thread, kind, onKind, from, to, viewer, header }: {
  thread: string
  kind: Kind
  onKind: (k: Kind) => void
  from?: number
  to?: number
  viewer?: SpeedViewer | null
  header?: React.ReactNode
}) {
  const [sort, setSort] = useState<Sort>('fastest')
  const [selected, setSelected] = useState<string[]>([])
  const [hideFake, setHideFake] = useState(true)
  const [marks, setMarks] = useState<Map<string, boolean>>(new Map())
  const request = useMemo(() => ({
    thread, type: kind, sortOrder: sort, from, to, ...(selected.length ? { selectedUserUUIDs: selected } : {}),
  }), [thread, kind, sort, from, to, selected])
  const key = JSON.stringify(request)
  const [state, setState] = useState<Loaded | null>(null)

  useEffect(() => {
    let live = true
    fetchPage(request, 0)
      .then(first => {
        if (!live) return
        setState({
          key, first, more: [], pages: new Set([0]), hasMore: first.hasMore ?? false, loadingMore: false,
          counters: counterMap(new Map(), first.counters),
        })
      })
      .catch(e => {
        if (live) setState({ key, more: [], pages: new Set(), hasMore: false, loadingMore: false, counters: new Map(), error: describeNetworkFailure(e, 'speed records') })
      })
    return () => { live = false }
  }, [request, key])

  const loadMore = (index: number) => {
    if (!state || state.key !== key || state.pages.has(index) || state.loadingMore) return
    setState({ ...state, loadingMore: true })
    fetchPage(request, index)
      .then(reply => setState(s => (s && s.key === key ? {
        ...s,
        more: [...s.more, ...(reply.records ?? [])],
        pages: new Set([...s.pages, index]),
        hasMore: reply.hasMore ?? false,
        loadingMore: false,
        counters: counterMap(s.counters, reply.counters),
      } : s)))
      .catch(() => setState(s => (s && s.key === key ? { ...s, loadingMore: false } : s)))
  }

  const toggleFake = async ({ start, end, isFake }: { start: string; end: string; isFake: boolean }) => {
    await fetch(`${API}/api/thread/stats/markSplitFake`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ thread, start, end, isFake }),
    })
    setMarks(m => new Map(m).set(`${start}|${end}`, isFake))
  }

  const splits = kind === 'splitSpeed'
  const ready = state && state.key === key ? state : null
  const records = (ready?.first ? [...(ready.first.records ?? []), ...ready.more] : []).map(r => {
    const mark = marks.get(`${r.start}|${r.end}`)
    return mark === undefined ? r : { ...r, isFake: mark }
  })
  const shown = splits && hideFake ? records.filter(r => !r.isFake) : records
  const first = ready?.first

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        {header}
        <Segmented value={kind} options={KINDS} onChange={k => { onKind(k); setSort('fastest'); setSelected([]) }} />
        {splits && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 7, marginLeft: 'auto', fontSize: 13, fontWeight: 600, color: 'var(--muted-foreground)', cursor: 'pointer' }}>
            <input type="checkbox" checked={hideFake} onChange={e => setHideFake(e.target.checked)} style={{ accentColor: 'var(--primary)', width: 14, height: 14 }} />
            Hide fakes
          </label>
        )}
      </div>
      {ready?.error ? (
        <ErrorBox message={ready.error} />
      ) : !first ? (
        <Spinner />
      ) : (
        <SpeedTable
          key={`${thread}|${kind}`}
          speed={shown}
          threadName={thread}
          isSplitTable={splits}
          canModerateSplits={!!viewer?.moderator}
          canMarkOwnSplits={!!viewer && !viewer.restricted}
          viewerUUID={viewer?.uuid}
          onToggleSplitFake={splits ? toggleFake : undefined}
          hallOfSpeedRows={splits && hideFake ? first.hallOfSpeedRealOnly : first.hallOfSpeed}
          distributionStats={splits && hideFake ? first.distributionStatsRealOnly : first.distributionStats}
          totalCount={first.total ?? 0}
          canLoadMore={ready?.hasMore ?? false}
          isLoadingMore={ready?.loadingMore ?? false}
          counters={ready?.counters ?? new Map()}
          sortOrder={sort}
          onSortChange={setSort}
          onEnsurePageLoaded={(index, uuids) => {
            if (JSON.stringify(uuids) !== JSON.stringify(selected)) setSelected(uuids)
            else loadMore(index)
          }}
          onSelectedUsersChange={setSelected}
        />
      )}
    </div>
  )
}
