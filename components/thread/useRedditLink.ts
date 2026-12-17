'use client'

import { useEffect, useState } from 'react'
import { refreshRedditAccess } from '@/lib/reddit'

type DeviceLink = { reddit: string; access?: string; needsRelink: boolean }

export function useRedditLink(linkedReddit?: string): { reddit?: string; redditAccess?: string } {
  const [device, setDevice] = useState<DeviceLink | null>(null)

  useEffect(() => {
    if (!linkedReddit) return
    let cancelled = false
    refreshRedditAccess().then((result) => {
      if (cancelled) return
      setDevice({
        reddit: linkedReddit,
        access: 'token' in result ? result.token : undefined,
        needsRelink: 'relink' in result,
      })
    })
    return () => { cancelled = true }
  }, [linkedReddit])

  if (!linkedReddit) return {}
  const current = device?.reddit === linkedReddit ? device : null
  if (current?.needsRelink) return {}
  return { reddit: linkedReddit, redditAccess: current?.access }
}
