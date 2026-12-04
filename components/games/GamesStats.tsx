'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import MetaRow from '@/components/MetaRow'
import { BingoRecords, type BingoStatsData } from '@/components/bingo/BingoStats'
import { fillOutline, useThemeBackground } from '@/lib/readableColor'

interface GameStats {
  lrwoed: { played: number; won: number; maxGuesses: number; guesses: [number, number][] }
  shuffle: { played: number; won: number; daily: number; sizes: { size: number; played: number; won: number; best: number }[] }
}

const LABEL: React.CSSProperties = {
  fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'rgb(var(--ink-rgb) / 0.55)',
}
const MUTED: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.55)' }
const fmt = (n: number) => n.toLocaleString()

function useJson<T>(url: string): T | null {
  const [state, setState] = useState<{ url: string; data: T | null }>({ url: '', data: null })
  useEffect(() => {
    let live = true
    fetch(url)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (live) setState({ url, data: d }) })
      .catch(() => {})
    return () => { live = false }
  }, [url])
  return state.url === url ? state.data : null
}

function Bar({ share, color, height = 10 }: { share: number; color: string; height?: number }) {
  const bg = useThemeBackground()
  return (
    <div style={{ height, borderRadius: 3, background: 'rgb(var(--ink-rgb) / 0.08)', overflow: 'hidden' }}>
      <div style={{ width: `${Math.max(share > 0 ? 2 : 0, share * 100)}%`, height: '100%', borderRadius: 3, background: color, boxShadow: fillOutline(color, bg) }} />
    </div>
  )
}

function Record({ won, played, color }: { won: number; played: number; color: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 14, fontWeight: 600, color: 'rgb(var(--ink-rgb) / 0.6)', fontVariantNumeric: 'tabular-nums' }}>
        <strong style={{ fontSize: 22, fontWeight: 900, color: 'var(--ink-1)' }}>{fmt(won)}</strong> won of {fmt(played)}
      </span>
      <Bar share={played ? won / played : 0} color={color} />
    </div>
  )
}

function Game({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      <Link href={href} prefetch={false} style={{ ...LABEL, textDecoration: 'none' }}>{title}</Link>
      {children}
    </div>
  )
}

function Rows({ rows }: { rows: { label: string; share: number; value: string; color: string }[] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', alignItems: 'center', gap: '5px 10px', fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>
      {rows.map(r => (
        <div key={r.label} style={{ display: 'contents' }}>
          <span style={{ fontWeight: 800, color: 'rgb(var(--ink-rgb) / 0.6)', textAlign: 'right' }}>{r.label}</span>
          <Bar share={r.share} color={r.color} height={12} />
          <span style={{ fontWeight: 700 }}>{r.value}</span>
        </div>
      ))}
    </div>
  )
}

function Lrwoed({ s, color }: { s: GameStats['lrwoed']; color: string }) {
  const counts = new Map(s.guesses)
  const lost = s.played - s.won
  const top = Math.max(1, lost, ...s.guesses.map(([, c]) => c))
  const rows = Array.from({ length: s.maxGuesses }, (_, i) => i + 1)
    .map(n => ({ label: String(n), share: (counts.get(n) ?? 0) / top, value: fmt(counts.get(n) ?? 0), color }))
  if (lost > 0) rows.push({ label: 'X', share: lost / top, value: fmt(lost), color: 'var(--danger)' })
  return (
    <Game title="Lrwoed" href="/lrwoed">
      <Record won={s.won} played={s.played} color={color} />
      <Rows rows={rows} />
    </Game>
  )
}

function Shuffle({ s, color }: { s: GameStats['shuffle']; color: string }) {
  return (
    <Game title="Number shuffle" href="/shuffle">
      <Record won={s.won} played={s.played} color={color} />
      {s.daily > 0 && <MetaRow style={MUTED} items={[`${fmt(s.daily)} daily`, `${fmt(s.played - s.daily)} free play`]} />}
      <Rows rows={s.sizes.map(z => ({
        label: String(z.size),
        share: z.best / z.size,
        value: `${z.best}/${z.size}`,
        color: z.best === z.size ? color : `color-mix(in srgb, ${color} 45%, rgb(var(--ink-rgb) / 0.3))`,
      }))} />
    </Game>
  )
}

function Bingo({ s, color }: { s: BingoStatsData; color: string }) {
  const squares = s.claims + s.steals + s.saves
  return (
    <Game title="Bingo" href="/bingo">
      <Record won={s.won} played={s.played} color={color} />
      <MetaRow style={MUTED} items={[`${fmt(squares)} ${squares === 1 ? 'square' : 'squares'}`, s.playedWith > 0 && `played with ${fmt(s.playedWith)}`]} />
      <BingoRecords stats={s} />
    </Game>
  )
}

export default function GamesStats({ uuid, color }: { uuid: string; color: string }) {
  const bingo = useJson<BingoStatsData>(`/api/bingo/stats/${uuid}`)
  const games = useJson<GameStats>(`/api/games/stats/${uuid}`)
  const shown = [
    bingo && bingo.played > 0 && <Bingo key="bingo" s={bingo} color={color} />,
    games && games.lrwoed.played > 0 && <Lrwoed key="lrwoed" s={games.lrwoed} color={color} />,
    games && games.shuffle.played > 0 && <Shuffle key="shuffle" s={games.shuffle} color={color} />,
  ].filter(Boolean)
  if (shown.length === 0) return null
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 28 }}>
      <h3 style={{ ...LABEL, margin: 0 }}>Games</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '24px 36px', alignItems: 'start' }}>
        {shown}
      </div>
    </section>
  )
}
