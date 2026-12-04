'use client'

import { setRowInteractive } from '@/components/thread/ThreadView'
import PostSearch from './PostSearch'
import type { FinderThread } from './types'

export type { FinderThread } from './types'

export default function PostFinderClient({ threads, initialQuery }: { threads: FinderThread[]; initialQuery: string }) {
  setRowInteractive(false)
  return (
    <div style={{ maxWidth: 1280, margin: '0 auto', padding: '24px 16px 80px', boxSizing: 'border-box' }}>
      <PostSearch threads={threads} initialQuery={initialQuery} />
    </div>
  )
}
