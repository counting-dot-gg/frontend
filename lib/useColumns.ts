'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { API } from '@/lib/apiBase'

export interface ColumnDef {
  key: string
  label: string
  on?: boolean
  locked?: boolean
}

export interface ColumnState {
  key: string
  label: string
  on: boolean
  locked: boolean
}

interface Saved { order: string[]; on: string[] }

const SAVE_DELAY_MS = 600

let accountTables: Promise<Record<string, Saved>> | null = null

function loadAccountTables(): Promise<Record<string, Saved>> {
  accountTables ??= fetch(`${API}/api/user/columns`, { credentials: 'include' })
    .then(r => (r.ok ? r.json() : { tables: {} }))
    .then(d => (d?.tables && typeof d.tables === 'object' ? d.tables : {}))
    .catch(() => ({}))
  return accountTables
}

function valid(v: unknown): v is Saved {
  const s = v as Saved | null
  return !!s && Array.isArray(s.order) && Array.isArray(s.on)
}

function readLocal(storageKey: string): Saved | null {
  try {
    const raw = localStorage.getItem(`columns:${storageKey}`)
    const v = raw ? JSON.parse(raw) : null
    return valid(v) ? v : null
  } catch {
    return null
  }
}

function writeLocal(storageKey: string, v: Saved) {
  try { localStorage.setItem(`columns:${storageKey}`, JSON.stringify(v)) } catch {}
}

function resolve(defs: ColumnDef[], saved: Saved | null): ColumnState[] {
  const byKey = new Map(defs.map(d => [d.key, d]))
  const known = saved ? saved.order.filter(k => byKey.has(k)) : []
  const order = [...known, ...defs.map(d => d.key).filter(k => !known.includes(k))]
  return order.map(k => {
    const d = byKey.get(k)!
    const on = d.locked || (saved && known.includes(k) ? saved.on.includes(k) : !!d.on)
    return { key: k, label: d.label, on: !!on, locked: !!d.locked }
  })
}

export function useColumns(storageKey: string, defs: ColumnDef[], signedIn = false) {
  const [saved, setSaved] = useState<Saved | null>(() => (typeof window === 'undefined' ? null : readLocal(storageKey)))
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!signedIn) return
    let live = true
    loadAccountTables().then(tables => {
      const mine = tables[storageKey]
      if (live && valid(mine) && mine.order.length) {
        setSaved(mine)
        writeLocal(storageKey, mine)
      }
    })
    return () => { live = false }
  }, [storageKey, signedIn])

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const all = useMemo(() => resolve(defs, saved), [defs, saved])

  const save = useCallback((next: ColumnState[]) => {
    const v = { order: next.map(c => c.key), on: next.filter(c => c.on).map(c => c.key) }
    setSaved(v)
    writeLocal(storageKey, v)
    if (!signedIn) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      accountTables = null
      fetch(`${API}/api/user/columns`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table: storageKey, ...v }),
      }).catch(() => {})
    }, SAVE_DELAY_MS)
  }, [storageKey, signedIn])

  const setOn = useCallback((key: string, on: boolean) => {
    save(all.map(c => (c.key === key && !c.locked ? { ...c, on } : c)))
  }, [all, save])

  const shift = useCallback((key: string, dir: -1 | 1) => {
    const visible = all.filter(c => c.on)
    const i = visible.findIndex(c => c.key === key)
    const other = visible[i + dir]
    if (i < 0 || !other) return
    const next = [...all]
    const a = next.findIndex(c => c.key === key)
    const b = next.findIndex(c => c.key === other.key)
    ;[next[a], next[b]] = [next[b], next[a]]
    save(next)
  }, [all, save])

  const shown = useMemo(() => all.filter(c => c.on).map(c => c.key), [all])

  return { all, shown, setOn, shift }
}
