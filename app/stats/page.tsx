import type { Metadata } from 'next'
import QueryClient from './QueryClient'
import { getThreads, getViewer, toSearch } from './serverData'

export const metadata: Metadata = {
  title: 'Stats | counting.gg',
}

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [threads, viewer, params] = await Promise.all([getThreads(), getViewer(), searchParams])
  return <QueryClient threads={threads} viewer={viewer} initialSearch={toSearch(params)} preset={null} />
}
