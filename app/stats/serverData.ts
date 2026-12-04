import { getSession } from '@/lib/session'
import type { Viewer } from './presets'
import type { QueryThread } from './shape'

export const API_HOST = process.env.API_HOST || process.env.NEXT_PUBLIC_API_HOST || 'http://localhost:3001'

interface ApiThread {
  id: number
  uuid: string
  name: string
  title: string
}

export async function getThreads(): Promise<QueryThread[]> {
  try {
    const res = await fetch(`${API_HOST}/api/thread/all`, { next: { revalidate: 300 } })
    if (!res.ok) return []
    const rows: ApiThread[] = await res.json()
    return (rows ?? []).map(t => ({ id: t.id, uuid: t.uuid, name: t.name, title: t.title }))
  } catch {
    return []
  }
}

export async function getViewer(): Promise<Viewer | null> {
  const session = await getSession()
  if (!session) return null
  const roles = session.counter?.roles ?? []
  return {
    uuid: session.counter?.uuid ?? session.uuid,
    staff: roles.includes('admin') || roles.includes('mod'),
    restricted: roles.includes('banned') || roles.includes('muted'),
  }
}

export function toSearch(params: Record<string, string | string[] | undefined>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'string') qs.set(k, v)
  }
  return qs.toString()
}
