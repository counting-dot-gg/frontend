'use client'

import Link from 'next/link'
import { RANK_COLORS, RANK_LABELS, type RankName } from '@/lib/rankUtils'

type Category = 'solo' | 'coop' | 'versus'

export interface BingoStatsData {
  played: number
  won: number
  lines: number
  claims: number
  steals: number
  saves: number
  playedWith: number
  records: Array<{ rank: string; category: Category; ms: number; gameId: number; format: string }>
}

const CATEGORIES: Array<{ key: Category; label: string }> = [
  { key: 'solo', label: 'Solo' },
  { key: 'coop', label: 'Co-op' },
  { key: 'versus', label: 'Versus' },
]

export function lineTime(ms: number): string {
  const m = Math.floor(ms / 60000)
  const s = (ms % 60000) / 1000
  return `${m}:${s.toFixed(3).padStart(6, '0')}`
}

export function BingoRecords({ stats }: { stats: BingoStatsData }) {
  const ranks = [...new Set(stats.records.map(r => r.rank))]
  const cats = CATEGORIES.filter(c => stats.records.some(r => r.category === c.key))
  const cell = (rank: string, cat: Category) => stats.records.find(r => r.rank === rank && r.category === cat)
  if (ranks.length === 0) return null
  return (
    <div style={{
      display: 'grid', gridTemplateColumns: `minmax(90px, auto) repeat(${cats.length}, minmax(0, 1fr))`,
      gap: '6px 16px', alignItems: 'baseline', fontSize: 13,
    }}>
      <span />
      {cats.map(c => (
        <span key={c.key} style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'rgb(var(--ink-rgb) / 0.52)' }}>
          {c.label}
        </span>
      ))}
      {ranks.map(rank => (
        <RankRow key={rank} rank={rank}>
          {cats.map(c => {
            const r = cell(rank, c.key)
            return r ? (
              <Link key={c.key} href={`/bingo/${r.gameId}`} prefetch={false} style={{ color: 'var(--ink-1)', textDecoration: 'none', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {lineTime(r.ms)}
                {c.key === 'versus' && (
                  <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.52)' }}>{r.format}</span>
                )}
              </Link>
            ) : <span key={c.key} style={{ color: 'rgb(var(--ink-rgb) / 0.3)' }}>–</span>
          })}
        </RankRow>
      ))}
    </div>
  )
}

function RankRow({ rank, children }: { rank: string; children: React.ReactNode }) {
  const r = rank as RankName
  return (
    <>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
        <span style={{ width: 8, height: 8, borderRadius: 999, background: RANK_COLORS[r] ?? 'var(--muted-foreground)', flexShrink: 0 }} />
        {RANK_LABELS[r] ?? rank}
      </span>
      {children}
    </>
  )
}
