'use client'

import { setRowInteractive } from '@/components/thread/ThreadView'
import PostSearch from './PostSearch'
import type { FinderThread } from './types'

export type { FinderThread } from './types'

export default function PostFinderClient({ threads, initialQuery }: { threads: FinderThread[]; initialQuery: string }) {
  setRowInteractive(false)
  return (
    <div style={{ maxWidth: 900, margin: '0 auto', padding: '32px 16px 80px' }}>
      <h1 style={{ fontSize: '1.6rem', fontWeight: 900, margin: '0 0 28px', letterSpacing: '-0.02em' }}>
        Post Finder
      </h1>
      <PostSearch threads={threads} initialQuery={initialQuery} />
    </div>
  )
}
