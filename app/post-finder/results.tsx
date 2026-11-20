'use client'

import { useLayoutEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { buildRowHTML, defaultRenderPrefs, setRowThreadName, type PostRow } from '@/components/thread/ThreadView'
import { avatarUrl } from '@/lib/counterUtils'
import type { FinderCounter, FinderThread } from './types'

const RENDER_PREFS = defaultRenderPrefs()

export type MatchMode = 'contains' | 'word' | 'exact'

export interface Highlight {
  needle: string
  match: MatchMode
  caseSensitive: boolean
}

interface ApiPost {
  uuid: string
  thread: string
  rawText?: string
  countContent?: string
  rawCount?: string
  comment?: string
  isValidCount: boolean
  stricken: boolean
  timestamp: string
  timeSinceLastPost?: number
  authorUUID: string
  reactions?: PostRow['reactions']
}

export interface SearchPayload {
  posts?: ApiPost[]
  counters?: FinderCounter[]
  total?: number | null
}

export interface FoundPost {
  row: PostRow
  thread: string
  timestamp: number
}

function toPostRow(post: ApiPost, counters: Map<string, FinderCounter>): PostRow {
  const c = counters.get(post.authorUUID)
  return {
    uuid: post.uuid,
    rawText: post.rawText ?? '',
    countContent: post.countContent,
    rawCount: post.rawCount,
    comment: post.comment,
    isValidCount: post.isValidCount,
    stricken: post.stricken,
    timestamp: post.timestamp,
    timeSinceLastPost: post.timeSinceLastPost,
    authorUUID: post.authorUUID,
    authorUsername: c?.username ?? 'unknown',
    authorName: c?.name ?? c?.username ?? 'unknown',
    authorColor: c?.color ?? '#888888',
    authorEmoji: c?.emoji,
    authorAvatarUrl: c ? avatarUrl(c) : undefined,
    reactions: post.reactions ?? undefined,
  }
}

export function parseFound(data: SearchPayload): FoundPost[] {
  const counters = new Map((data.counters ?? []).map(c => [c.uuid, c]))
  return (data.posts ?? []).map(p => ({
    row: toPostRow(p, counters),
    thread: p.thread,
    timestamp: Number(p.timestamp),
  }))
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function highlightPattern(h: Highlight | null): RegExp | null {
  if (!h || !h.needle || h.match === 'exact') return null
  const needle = escapeRegex(h.needle)
  const body = h.match === 'word' ? `(?<![\\p{L}\\p{N}])${needle}(?![\\p{L}\\p{N}])` : needle
  return new RegExp(body, h.caseSensitive ? 'gu' : 'giu')
}

function markTextNode(node: Text, re: RegExp) {
  const text = node.data
  const hits = [...text.matchAll(re)]
  if (hits.length === 0) return
  const frag = document.createDocumentFragment()
  let last = 0
  for (const hit of hits) {
    const at = hit.index ?? 0
    frag.append(text.slice(last, at))
    const mark = document.createElement('mark')
    mark.className = 'finder-hit'
    mark.textContent = hit[0]
    frag.append(mark)
    last = at + hit[0].length
  }
  frag.append(text.slice(last))
  node.replaceWith(frag)
}

function markMatches(root: HTMLElement, re: RegExp) {
  root.querySelectorAll('.md').forEach(md => {
    const walker = document.createTreeWalker(md, NodeFilter.SHOW_TEXT)
    const nodes: Text[] = []
    while (walker.nextNode()) nodes.push(walker.currentNode as Text)
    nodes
      .filter(n => !n.parentElement?.classList.contains('finder-hit'))
      .forEach(n => markTextNode(n, re))
  })
}

function formatWhen(ms: number): string {
  if (!Number.isFinite(ms)) return ''
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  })
}

export function FoundList({
  found,
  threads,
  showThread,
  highlight,
}: {
  found: FoundPost[]
  threads: FinderThread[]
  showThread: boolean
  highlight: Highlight | null
}) {
  const listRef = useRef<HTMLUListElement>(null)
  const threadByUuid = useMemo(() => new Map(threads.map(t => [t.uuid, t])), [threads])
  const pattern = useMemo(() => highlightPattern(highlight), [highlight])

  useLayoutEffect(() => {
    if (listRef.current && pattern) markMatches(listRef.current, pattern)
  }, [found, pattern])

  return (
    <ul ref={listRef} style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <style>{`.finder-hit{background:color-mix(in oklch, var(--primary) 30%, transparent);color:inherit;border-radius:3px;padding:0 1px}`}</style>
      {found.map(({ row, thread, timestamp }) => {
        const t = threadByUuid.get(thread)
        setRowThreadName(t?.name ?? '', false, t?.validationType)
        return (
          <li key={row.uuid} style={{
            background: 'rgb(var(--ink-rgb) / 0.02)', border: '1px solid rgb(var(--ink-rgb) / 0.06)',
            borderRadius: 8, padding: '6px 4px',
          }}>
            <div style={{
              display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap',
              fontSize: '0.68rem', color: 'var(--muted-foreground)', padding: '0 8px 2px',
            }}>
              {showThread && t && <span style={{ fontWeight: 700 }}>{t.title}</span>}
              {t ? (
                <Link
                  href={`/thread/${encodeURIComponent(t.name)}/${row.uuid}`}
                  style={{ color: 'inherit', textDecoration: 'none', fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatWhen(timestamp)} ↗
                </Link>
              ) : (
                <span>{formatWhen(timestamp)}</span>
              )}
            </div>
            <div dangerouslySetInnerHTML={{ __html: buildRowHTML(row, RENDER_PREFS) }} />
          </li>
        )
      })}
    </ul>
  )
}
