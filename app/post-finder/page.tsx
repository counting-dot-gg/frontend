import type { Metadata } from 'next'
import PostFinderClient, { type FinderThread } from './PostFinderClient'

const API = process.env.API_HOST || process.env.NEXT_PUBLIC_API_HOST || 'http://localhost:3001'

export const metadata: Metadata = {
  title: 'Post Finder | counting.gg',
}

async function getThreads(): Promise<FinderThread[]> {
  try {
    const res = await fetch(`${API}/api/thread/all`, { next: { revalidate: 300 } })
    if (!res.ok) return []
    const rows = await res.json()
    return (rows ?? []).map((t: any) => ({ uuid: t.uuid, name: t.name, title: t.title, validationType: t.validationType }))
  } catch {
    return []
  }
}

function toQueryString(params: Record<string, string | string[] | undefined>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'string') qs.set(k, v)
  }
  return qs.toString()
}

export default async function PostFinderPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [threads, params] = await Promise.all([getThreads(), searchParams])
  return <PostFinderClient threads={threads} initialQuery={toQueryString(params)} />
}
