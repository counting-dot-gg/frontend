import { API } from '@/lib/apiBase'
import type { CounterInfo } from '@/lib/counterUtils'

export const BOT_ROWS = [3, 5, 10, 25] as const
export type BotRows = (typeof BOT_ROWS)[number]

export const BOT_SHOWS = ['bars', 'table', 'lines', 'area', 'donut'] as const
export type BotShows = (typeof BOT_SHOWS)[number]

export interface BotSettings {
  rows: BotRows
  open: boolean
  here: boolean
  shows: BotShows
}

export interface SavedPreset {
  id: number
  slug: string
  path: string
  title: string
  search: string
  bot: BotSettings
  uses: number
  stars: number
  starred: boolean
  createdAt: number
  updatedAt: number
  ownerUuid: string
  owner: CounterInfo | null
  hidden: boolean
}

export interface Viewer {
  uuid: string
  staff: boolean
  restricted: boolean
}

export const DEFAULT_BOT: BotSettings = { rows: 5, open: false, here: true, shows: 'bars' }

export const botCommand = (p: Pick<SavedPreset, 'slug' | 'id'>) => `ggbot stats ${p.slug}-${p.id}`

export function presetIdFromParam(param: string): number | null {
  const value = decodeURIComponent(param || '')
  const m = value.match(/(?:^|-)(\d+)$/)
  const id = m ? Number(m[1]) : NaN
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

async function send(path: string, method: string, body?: unknown): Promise<SavedPreset> {
  const res = await fetch(`${API}/api/query/presets${path}`, {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof data?.message === 'string' ? data.message : `Save failed (${res.status})`)
  return data as SavedPreset
}

export interface PresetDraft {
  title: string
  search: string
  bot: BotSettings
}

export const createPreset = (d: PresetDraft) => send('', 'POST', d)
export const updatePreset = (id: number, d: PresetDraft) => send(`/${id}`, 'POST', d)
export const deletePreset = (id: number) => send(`/${id}`, 'DELETE')
export const hidePreset = (id: number, hidden: boolean) => send(`/${id}/hide`, 'POST', { hidden })
export const starPreset = (id: number, starred: boolean) => send(`/${id}/star`, 'POST', { starred })

export async function listPresets(params: { owner?: string; mine?: boolean; sort?: 'popular' | 'new'; limit?: number; q?: string }, signal?: AbortSignal): Promise<SavedPreset[]> {
  const qs = new URLSearchParams()
  if (params.owner) qs.set('owner', params.owner)
  if (params.mine) qs.set('mine', 'true')
  if (params.sort) qs.set('sort', params.sort)
  if (params.limit) qs.set('limit', String(params.limit))
  if (params.q) qs.set('q', params.q)
  const res = await fetch(`${API}/api/query/presets?${qs}`, { credentials: 'include', signal })
  if (!res.ok) return []
  const data: { presets?: SavedPreset[] } = await res.json()
  return data.presets ?? []
}

export const GONE = 'gone'

const cache = new Map<number, Promise<SavedPreset | typeof GONE | null>>()

export function loadPreset(id: number): Promise<SavedPreset | typeof GONE | null> {
  let hit = cache.get(id)
  if (!hit) {
    hit = fetch(`${API}/api/query/presets/${id}`, { credentials: 'include' })
      .then(async (r): Promise<SavedPreset | typeof GONE | null> => {
        if (r.ok) return (await r.json()) as SavedPreset
        return r.status === 404 ? GONE : null
      })
      .catch(() => null)
    cache.set(id, hit)
  }
  return hit
}
