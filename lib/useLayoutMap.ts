'use client'

import { useEffect, useState } from 'react'
import { readLayoutMap, type LayoutMap } from './keyboardMap'

export function useLayoutMap(): LayoutMap | null {
  const [layout, setLayout] = useState<LayoutMap | null>(null)
  useEffect(() => {
    let alive = true
    const refresh = () => { readLayoutMap().then(m => { if (alive) setLayout(m) }) }
    refresh()
    window.addEventListener('focus', refresh)
    return () => { alive = false; window.removeEventListener('focus', refresh) }
  }, [])
  return layout
}
