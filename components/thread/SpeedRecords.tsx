'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CounterInfo } from '@/lib/counterUtils'
import { Spinner } from '@/components/stats/StatsUI'
import { SpeedTable, type SpeedRecord } from '@/components/stats/SpeedTable'
import { API } from '@/lib/apiBase'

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
type ViewMode = 'all' | 'real_only' | 'fake_only'

const KINDS: { value: Kind; label: string }[] = [{ value: 'splitSpeed', label: 'Splits' }, { value: 'speed', label: 'Gets' }]
const MODES: { value: ViewMode; label: string }[] = [{ value: 'all', label: 'All' }, { value: 'real_only', label: 'Real only' }, { value: 'fake_only', label: 'Fake only' }]

export function Chips<T extends string | boolean>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
      {options.map(o => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            style={{
              padding: '3px 10px', borderRadius: 10, fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap',
              border: `1px solid ${on ? 'var(--thread-accent)' : 'var(--thread-line)'}`,
              background: on ? 'var(--thread-accent-soft)' : 'transparent',
              color: on ? 'var(--thread-accent)' : 'var(--thread-muted)',
            }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

function pick<T>(mode: ViewMode, all: T, real: T, fake: T): T {
  return mode === 'all' ? all : mode === 'fake_only' ? fake : real
}

function useVisible() {
  const ref = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) setSeen(true) }, { rootMargin: '200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  return { ref, seen }
}

export default function SpeedRecords({ threadName, validationType, doubleThread = false, userRoles = [], viewerUUID }: {
  threadName: string
  validationType?: string
  doubleThread?: boolean
  userRoles?: string[]
  viewerUUID?: string
}) {
  const { ref, seen } = useVisible()
  const [kind, setKind] = useState<Kind>('splitSpeed')
  const [mode, setMode] = useState<ViewMode>('real_only')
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
    if (!seen) return
    let live = true
    const n = ++seq.current
    fetchPage(threadName, kind, solo, selected, 0)
      .then(d => { if (live && d && n === seq.current) apply(d, 0, `${kind}|${solo}|${selected.join(',')}`) })
    return () => { live = false }
  }, [seen, threadName, kind, solo, selected, apply])

  const loadMore = (offset: number) => {
    const n = ++seq.current
    setLoadingMore(true)
    fetchPage(threadName, kind, solo, selected, offset)
      .then(d => { if (d && n === seq.current) apply(d, offset, key) })
      .finally(() => { if (n === seq.current) setLoadingMore(false) })
  }

  const records = useMemo(() => {
    if (mode === 'all') return data.records
    return data.records.filter(r => (mode === 'fake_only' ? r.isFake : !r.isFake))
  }, [data.records, mode])

  const toggleFake = async ({ start, end, isFake }: { start: string; end: string; isFake: boolean }) => {
    await fetch(`${API}/api/thread/stats/markSplitFake`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
      body: JSON.stringify({ thread: threadName, start, end, isFake }),
    })
    setData(prev => ({ ...prev, records: prev.records.map(r => (r.start === start && r.end === end ? { ...r, isFake } : r)) }))
  }

  const splits = kind === 'splitSpeed'
  const loaded = loadedFor === key
  const loading = seen && !loaded

  return (
    <div ref={ref} style={{ padding: '16px 16px 8px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--thread-ink)' }}>Records</span>
        <Chips options={KINDS} value={kind} onChange={setKind} />
        <Chips options={MODES} value={mode} onChange={setMode} />
        {doubleThread && <Chips options={[{ value: true, label: 'Solo' }, { value: false, label: 'Any' }]} value={solo} onChange={setSolo} />}
      </div>
      {loading ? <Spinner /> : !loaded ? null : (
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
          distributionStats={pick(mode, data.distributionStats, data.distributionStatsRealOnly, data.distributionStatsFakeOnly)}
          hallOfSpeedRows={pick(mode, data.hallOfSpeed, data.hallOfSpeedRealOnly, data.hallOfSpeedFakeOnly)}
        />
      )}
    </div>
  )
}
