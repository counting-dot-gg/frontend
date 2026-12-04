'use client'

import { avatarUrl, displayName, type CounterInfo } from '@/lib/counterUtils'
import { textHalo, useThemeBackground } from '@/lib/readableColor'

export function Who({ c, uuid }: { c: CounterInfo | undefined; uuid: string }) {
  const bg = useThemeBackground()
  if (!c) return <span style={{ color: 'var(--ink-4)' }}>{uuid.slice(0, 8)}</span>
  const tint = c.color || 'var(--ink-1)'
  const avatar = avatarUrl(c, 32)
  return (
    <a href={`/counter/${encodeURIComponent(c.username)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, textDecoration: 'none', color: tint, fontWeight: 800, textShadow: textHalo(c.color, bg) }}>
      {avatar
        ? <img src={avatar} alt="" width={20} height={20} style={{ borderRadius: '50%', flexShrink: 0 }} />
        : <span style={{ width: 20, height: 20, borderRadius: '50%', background: tint, flexShrink: 0 }} />}
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName(c)}</span>
    </a>
  )
}
