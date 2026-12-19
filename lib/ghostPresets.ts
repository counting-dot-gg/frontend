import { useEffect, useState } from 'react'
import { API } from './apiBase'
import { getGhostConfig, loadRunner, updateRunner, type GhostRunner, type GhostSize, type GhostTiming } from './ghostConfig'

export type SharedGhost = {
  id: number
  name: string
  ref: string
  runner: Partial<GhostTiming> & { color?: string; mode?: GhostRunner['mode'] }
  mine: boolean
  ownerName: string | null
  updatedAt: number
}

export type GhostSaveResult = { ok: true; ghost: SharedGhost } | { ok: false; status: number }

const BASE = `${API}/api/ghost/presets`

export type GhostProfile = { name: string; color: string; runner: Partial<GhostTiming> }

export type ProfileResult = { profile: GhostProfile } | { error: string }

export async function fetchGhostProfile(username: string, threadName: string, size: GhostSize): Promise<ProfileResult> {
  const params = new URLSearchParams({ thread: threadName, size: String(size) })
  const res = await fetch(`${API}/api/ghost/profile/${encodeURIComponent(username)}?${params}`, { credentials: 'include' }).catch(() => null)
  if (!res) return { error: "Couldn't reach the server." }
  const body: unknown = await res.json().catch(() => null)
  if (res.ok && body) return { profile: body as GhostProfile }
  const message = body && typeof body === 'object' && 'message' in body && typeof body.message === 'string' ? body.message : null
  return { error: message ?? `Couldn't load ${username} (${res.status}).` }
}

function hexToHsl(hex: string): [number, number, number] | null {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return null
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [(h * 60 + 360) % 360, s, l]
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return `#${[r, g, b].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')}`
}

export function turnHue(hex: string, degrees: number): string {
  const hsl = hexToHsl(hex)
  if (!hsl) return hex
  const [h, s, l] = hsl
  return hslToHex((h + degrees) % 360, Math.max(s, 0.45), Math.min(Math.max(l, 0.35), 0.7))
}

const SECOND_CLONE_TURN = 90

function baseName(name: string): string {
  return name.replace(/ [12]$/, '')
}

export function applyClone(size: GhostSize, index: 0 | 1, profile: GhostProfile): void {
  const other = (1 - index) as 0 | 1
  const twin = size === 3 && baseName(getGhostConfig(size).runners[other].name) === profile.name
  const look = (i: 0 | 1) => ({
    name: twin ? `${profile.name} ${i + 1}` : profile.name,
    color: twin && i === 1 ? turnHue(profile.color, SECOND_CLONE_TURN) : profile.color,
  })
  loadRunner(size, index, { ...profile.runner, ...look(index), ghostId: undefined })
  if (twin) updateRunner(size, other, look(other))
}

function runnerBody(runner: GhostRunner) {
  const { name, ghostId, ...settings } = runner
  void ghostId
  return { name, runner: settings }
}

async function send(url: string, init: RequestInit): Promise<GhostSaveResult> {
  const res = await fetch(url, { ...init, credentials: 'include', headers: { 'Content-Type': 'application/json' } }).catch(() => null)
  if (!res?.ok) return { ok: false, status: res?.status ?? 0 }
  return { ok: true, ghost: await res.json() }
}

export function saveGhost(runner: GhostRunner): Promise<GhostSaveResult> {
  const body = JSON.stringify(runnerBody(runner))
  return runner.ghostId
    ? send(`${BASE}/${runner.ghostId}`, { method: 'POST', body })
    : send(BASE, { method: 'POST', body })
}

export async function deleteGhost(id: number): Promise<boolean> {
  const res = await fetch(`${BASE}/${id}`, { method: 'DELETE', credentials: 'include' }).catch(() => null)
  return !!res?.ok
}

async function listGhosts(params: Record<string, string>, signal: AbortSignal): Promise<SharedGhost[]> {
  const res = await fetch(`${BASE}?${new URLSearchParams(params)}`, { credentials: 'include', signal })
  if (!res.ok) return []
  const body: { ghosts: SharedGhost[] } = await res.json()
  return body.ghosts
}

export function useGhostSearch(term: string, enabled: boolean): { mine: SharedGhost[]; others: SharedGhost[] } {
  const [found, setFound] = useState<{ term: string; mine: SharedGhost[]; others: SharedGhost[] }>({ term: '', mine: [], others: [] })
  const [stamp, setStamp] = useState(0)
  useEffect(() => {
    const refresh = () => setStamp(s => s + 1)
    window.addEventListener('ghosts-changed', refresh)
    return () => window.removeEventListener('ghosts-changed', refresh)
  }, [])
  useEffect(() => {
    if (!enabled) return
    const ctrl = new AbortController()
    const q: Record<string, string> = term ? { q: term } : {}
    Promise.all([
      listGhosts({ ...q, mine: 'true' }, ctrl.signal),
      term ? listGhosts(q, ctrl.signal) : Promise.resolve([]),
    ])
      .then(([mine, others]) => setFound({ term, mine, others }))
      .catch(() => {})
    return () => ctrl.abort()
  }, [term, enabled, stamp])
  return found.term === term ? found : { mine: [], others: [] }
}

export function announceGhostsChanged(): void {
  window.dispatchEvent(new Event('ghosts-changed'))
}
