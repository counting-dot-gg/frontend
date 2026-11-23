'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { dropdown, useOutsideClose } from '@/components/filters/fields'
import { canCopyImage, copyChartPng, openChartPng } from './chartImage'
import { exportFileName, exportText, type ExportFormat } from './exports'
import type { QueryResult, QueryThread } from './shape'

const DONE_MS = 1200

type Action = ExportFormat | 'pngOpen' | 'pngCopy'
type Item = { format: Action; label: string; kind: 'image' | 'file' | 'copy'; ext?: string; mime?: string }

const ITEMS: Item[] = [
  { format: 'pngOpen', label: 'Open image', kind: 'image' },
  { format: 'pngCopy', label: 'Copy image', kind: 'image' },
  { format: 'csv', label: 'Download CSV', kind: 'file', ext: 'csv', mime: 'text/csv' },
  { format: 'json', label: 'Download JSON', kind: 'file', ext: 'json', mime: 'application/json' },
  { format: 'tsv', label: 'Copy for spreadsheet', kind: 'copy' },
  { format: 'reddit', label: 'Copy Reddit table', kind: 'copy' },
  { format: 'discord', label: 'Copy for Discord', kind: 'copy' },
  { format: 'link', label: 'Copy link', kind: 'copy' },
]

function saveFile(text: string, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {}
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand('copy')
  area.remove()
  return ok
}

const noSubscribe = () => () => {}


export default function ExportMenu({ result, threads, chart }: {
  result: QueryResult
  threads: Map<string, QueryThread>
  chart: React.RefObject<HTMLElement | null>
}) {
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState<Action | null>(null)
  const [failed, setFailed] = useState(false)
  const imageCopy = useSyncExternalStore(noSubscribe, canCopyImage, () => false)
  const items = ITEMS.filter(i => i.format !== 'pngCopy' || imageCopy)
  const ref = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useOutsideClose(ref, open, close)

  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => { setDone(null); setOpen(false) }, DONE_MS)
    return () => clearTimeout(t)
  }, [done])

  const run = async (item: Item) => {
    setFailed(false)
    if (item.kind === 'image') {
      const node = chart.current
      if (!node) return
      try {
        if (item.format === 'pngCopy') {
          await copyChartPng(node)
          setDone(item.format)
        } else {
          await openChartPng(node)
          setOpen(false)
        }
      } catch {
        setFailed(true)
      }
      return
    }
    if (item.format === 'link') {
      if (await copyText(window.location.href)) setDone(item.format)
      return
    }
    if (item.format === 'pngOpen' || item.format === 'pngCopy') return
    const text = exportText(item.format, result, threads)
    if (item.kind === 'file') {
      saveFile(text, exportFileName(result, item.ext!), item.mime!)
      setOpen(false)
    } else if (await copyText(text)) {
      setDone(item.format)
    }
  }

  const button: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px 6px 12px', borderRadius: 7,
    cursor: 'pointer', fontSize: 12, fontWeight: 600, border: '1px solid rgb(var(--ink-rgb) / 0.12)',
    background: open ? 'rgb(var(--ink-rgb) / 0.05)' : 'transparent', color: 'var(--foreground)',
  }

  return (
    <div ref={ref} style={{ position: 'relative', alignSelf: 'flex-start' }}>
      <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} style={button}>
        Export
      </button>
      {open && (
        <div role="menu" style={{ ...dropdown, right: 'auto', minWidth: 180, maxHeight: 'none', padding: 4, top: 'auto', bottom: 'calc(100% + 4px)' }}>
          {items.map((item, i) => (
            <div key={item.format}>
              {i > 0 && items[i - 1].kind !== item.kind && (
                <div style={{ height: 1, margin: '4px 6px', background: 'rgb(var(--ink-rgb) / 0.08)' }} />
              )}
              <button
                role="menuitem"
                onClick={() => run(item)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '7px 10px', borderRadius: 6,
                  border: 'none', background: 'transparent', color: 'var(--foreground)', cursor: 'pointer',
                  fontSize: 13, fontWeight: 500, textAlign: 'left',
                }}
                onMouseEnter={e => { e.currentTarget.style.background = 'rgb(var(--ink-rgb) / 0.06)' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
              >
                {done === item.format ? 'Copied' : failed && item.kind === 'image' ? 'Failed' : item.label}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
