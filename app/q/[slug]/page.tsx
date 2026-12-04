import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { apiFetch } from '@/lib/apiFetch'
import QueryClient from '../../stats/QueryClient'
import { presetIdFromParam, type SavedPreset } from '../../stats/presets'
import { API_HOST, getThreads, getViewer, toSearch } from '../../stats/serverData'

async function getPreset(slug: string): Promise<SavedPreset | null> {
  const id = presetIdFromParam(slug)
  if (!id) return null
  try {
    const res = await apiFetch(`${API_HOST}/api/query/presets/${id}`, { cache: 'no-store' })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const preset = await getPreset((await params).slug)
  return { title: preset ? `${preset.title} | counting.gg` : 'Query | counting.gg' }
}

export default async function SavedQueryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams])
  const preset = await getPreset(slug)
  if (!preset) notFound()
  const search = toSearch(query)
  if (`/q/${slug}` !== preset.path) permanentRedirect(search ? `${preset.path}?${search}` : preset.path)
  const [threads, viewer] = await Promise.all([getThreads(), getViewer()])
  return <QueryClient threads={threads} viewer={viewer} initialSearch={search || preset.search} preset={preset} />
}
