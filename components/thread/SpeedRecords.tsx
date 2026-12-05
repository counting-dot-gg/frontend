'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CounterInfo } from '@/lib/counterUtils'
import { Spinner } from '@/components/stats/StatsUI'
import { SpeedTable, type SpeedRecord } from '@/components/stats/SpeedTable'
import { API } from '@/lib/apiBase'
import Segmented from '@/components/stats/Segmented'

interface DistributionStat {
  uuid: string
  attempts: number
  min: number
  q1: number
  median: number
  q3: number
  max: number
  plotMax: number
  custom?: number
}

interface HallRow { counter: string; obj: SpeedRecord; rank: number }

interface SpeedData {
  records: SpeedRecord[]
  hasMore: boolean
  total: number
  distributionStats: DistributionStat[]
  distributionStatsRealOnly: DistributionStat[]
  distributionStatsFakeOnly: DistributionStat[]
  hallOfSpeed: HallRow[]
  hallOfSpeedRealOnly: HallRow[]
  hallOfSpeedFakeOnly: HallRow[]
}

const EMPTY: SpeedData = {
  records: [], hasMore: false, total: 0,
  distributionStats: [], distributionStatsRealOnly: [], distributionStatsFakeOnly: [],
  hallOfSpeed: [], hallOfSpeedRealOnly: [], hallOfSpeedFakeOnly: [],
}

const PAGE = 50
const RETRY_MS = [10_000, 30_000, 60_000]

type SpeedPage = Partial<SpeedData> & { counters?: CounterInfo[] }

async function fetchPage(thread: string, type: Kind, solo: boolean, uuids: string[], offset: number): Promise<SpeedPage | null> {
  try {
    const res = await fetch(`${API}/api/stats/speed`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ thread, type, offset, limit: PAGE, selectedUserUUIDs: uuids, solo }),
    })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

type Kind = 'splitSpeed' | 'speed'

const KINDS: { value: Kind; label: string }[] = [{ value: 'splitSpeed', label: 'Splits' }, { value: 'speed', label: 'Gets' }]

export default function SpeedRecords({ active, threadName, validationType, doubleThread = false, userRoles = [], viewerUUID }: {
  active: boolean
  threadName: string
  validationType?: string
  doubleThread?: boolean
  userRoles?: string[]
  viewerUUID?: string
}) {
  const [open, setOpen] = useState(active)
  if (active && !open) setOpen(true)
  const [kind, setKind] = useState<Kind>('splitSpeed')
  const [solo, setSolo] = useState(doubleThread)
  const [selected, setSelected] = useState<string[]>([])
  const [data, setData] = useState<SpeedData>(EMPTY)
  const [loadedFor, setLoadedFor] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [counters, setCounters] = useState<Map<string, CounterInfo>>(new Map())
  const seq = useRef(0)

  const canModerate = userRoles.includes('speed_verifier') || userRoles.includes('mod') || userRoles.includes('admin')
  const canMarkOwn = !!viewerUUID && userRoles.includes('counter') && !userRoles.includes('banned') && !userRoles.includes('muted')

  const apply = useCallback((d: SpeedPage, offset: number, key: string) => {
    setCounters(prev => {
      const next = new Map(prev)
      for (const c of d.counters ?? []) next.set(c.uuid, c)
      return next
    })
    setData(prev => ({
      records: offset > 0 ? [...prev.records, ...(d.records ?? [])] : d.records ?? [],
      hasMore: d.hasMore ?? false,
      total: d.total ?? 0,
      distributionStats: d.distributionStats ?? [],
      distributionStatsRealOnly: d.distributionStatsRealOnly ?? [],
      distributionStatsFakeOnly: d.distributionStatsFakeOnly ?? [],
      hallOfSpeed: d.hallOfSpeed ?? [],
      hallOfSpeedRealOnly: d.hallOfSpeedRealOnly ?? [],
      hallOfSpeedFakeOnly: d.hallOfSpeedFakeOnly ?? [],
    }))
    setLoadedFor(key)
  }, [])

  const key = `${kind}|${solo}|${selected.join(',')}`

  useEffect(() => {
    if (!open) return
    let live = true
    let retry: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    const n = ++seq.current
    const load = () => fetchPage(threadName, kind, solo, selected, 0).then(d => {
      if (!live || n !== seq.current) return
      if (d) {
        apply(d, 0, `${kind}|${solo}|${selected.join(',')}`)
        return
      }
      const wait = RETRY_MS[failures]
      failures += 1
      if (wait != null) retry = setTimeout(load, wait)
    })
    load()
    return () => { live = false; clearTimeout(retry) }
  }, [open, threadName, kind, solo, selected, apply])

  const loadMore = (offset: number) => {
    const n = ++seq.current
    setLoadingMore(true)
    fetchPage(threadName, kind, solo, selected, offset)
      .then(d => { if (d && n === seq.current) apply(d, offset, key) })
      .finally(() => { if (n === seq.current) setLoadingMore(false) })
  }

  const records = useMemo(() => {
    return data.records.filter(r => !r.isFake)
  }, [data.records])

  const toggleFake = async ({ start, end, isFake }: { start: string; end: string; isFake: boolean }) => {
    await fetch(`${API}/api/thread/stats/markSplitFake`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ thread: threadName, start, end, isFake }),
    })
    setData(prev => ({ ...prev, records: prev.records.map(r => (r.start === start && r.end === end ? { ...r, isFake } : r)) }))
  }

  const splits = kind === 'splitSpeed'
  const loaded = loadedFor === key
  const loading = open && !loaded

  const controls = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <Segmented compact options={KINDS} value={kind} onChange={setKind} />
      {doubleThread && <Segmented compact options={[{ value: true, label: 'Solo' }, { value: false, label: 'Any' }]} value={solo} onChange={setSolo} />}
    </div>
  )

  return (
    <div style={{ display: active ? 'flex' : 'none', padding: '12px 16px 8px', flexDirection: 'column', gap: 10 }}>
      {loading ? <>{controls}<Spinner /></> : !loaded ? null : (
        <SpeedTable
          speed={records}
          threadName={threadName}
          validationType={validationType}
          isSplitTable={splits}
          canModerateSplits={splits && canModerate}
          canMarkOwnSplits={splits && canMarkOwn}
          viewerUUID={viewerUUID}
          onToggleSplitFake={splits && (canModerate || canMarkOwn) ? toggleFake : undefined}
          counters={counters}
          canLoadMore={data.hasMore}
          isLoadingMore={loadingMore}
          onEnsurePageLoaded={page => {
            if (page * PAGE < data.records.length) return
            loadMore(page * PAGE)
          }}
          onSelectedUsersChange={setSelected}
          totalCount={data.total}
          distributionStats={data.distributionStatsRealOnly}
          hallControls={controls}
          compact
          hallOfSpeedRows={data.hallOfSpeedRealOnly}
        />
      )}
    </div>
  )
}
