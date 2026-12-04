import { API } from '@/lib/apiBase'
import { avatarUrl, displayName, type CounterInfo } from '@/lib/counterUtils'

export interface DirectoryEntry {
  uuid: string
  name: string
  color: string
  avatarUrl?: string
}

interface KnownAuthor {
  authorUUID: string
  authorName: string
  authorColor: string
  authorEmoji?: string
  authorAvatarUrl?: string
}

const BATCH_DELAY_MS = 40
const UNKNOWN_NAME = 'unknown'

const entries = new Map<string, DirectoryEntry>()
const missing = new Set<string>()
const inFlight = new Map<string, Promise<void>>()
let queued = new Set<string>()
let flushTimer: ReturnType<typeof setTimeout> | null = null
let flushDone: Promise<void> | null = null
let resolveFlush: (() => void) | null = null

export function lookupCounter(uuid: string): DirectoryEntry | undefined {
  return entries.get(uuid)
}

export function learnAuthors(rows: Iterable<KnownAuthor>) {
  for (const r of rows) {
    if (!r.authorUUID || entries.has(r.authorUUID) || r.authorName === UNKNOWN_NAME) continue
    entries.set(r.authorUUID, {
      uuid: r.authorUUID,
      name: r.authorEmoji ? `${r.authorEmoji} ${r.authorName} ${r.authorEmoji}` : r.authorName,
      color: r.authorColor,
      avatarUrl: r.authorAvatarUrl,
    })
  }
}

function learnCounters(counters: CounterInfo[]) {
  for (const c of counters) {
    if (!c?.uuid) continue
    entries.set(c.uuid, { uuid: c.uuid, name: displayName(c), color: c.color, avatarUrl: avatarUrl(c, 32) })
  }
}

async function fetchCounters(uuids: string[]) {
  try {
    const res = await fetch(`${API}/api/counter/load_counters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uuid: uuids }),
    })
    if (!res.ok) return
    learnCounters(await res.json())
    for (const uuid of uuids) if (!entries.has(uuid)) missing.add(uuid)
  } catch {}
}

function flush() {
  const batch = [...queued]
  const done = resolveFlush
  queued = new Set()
  flushTimer = null
  flushDone = null
  resolveFlush = null
  const request = fetchCounters(batch)
  for (const uuid of batch) inFlight.set(uuid, request)
  request.finally(() => {
    for (const uuid of batch) inFlight.delete(uuid)
    done?.()
  })
}

export function ensureCounters(uuids: string[]): Promise<void> {
  const waits: Promise<void>[] = []
  for (const uuid of uuids) {
    if (entries.has(uuid) || missing.has(uuid)) continue
    const pending = inFlight.get(uuid)
    if (pending) {
      waits.push(pending)
      continue
    }
    queued.add(uuid)
  }
  if (queued.size > 0) {
    if (!flushDone) flushDone = new Promise(resolve => { resolveFlush = resolve })
    if (!flushTimer) flushTimer = setTimeout(flush, BATCH_DELAY_MS)
    waits.push(flushDone)
  }
  return Promise.all(waits).then(() => undefined)
}
