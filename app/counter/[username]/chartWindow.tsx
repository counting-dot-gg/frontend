'use client'

import { useEffect, useRef, useState } from 'react'
import { formatKey, type Dim } from '@/app/stats/shape'

const SPAN: Partial<Record<Dim, number>> = { month: 72, week: 78, day: 92 }
const MAX_POINTS = 260
const MIN_WINDOW = 6
const STRIP_HEIGHT = 30

export type ChartWindow = { start: number; end: number; set: (start: number, end: number) => void; active: boolean }

function centered(len: number, width: number, focus: number) {
  const start = Math.max(0, Math.min(len - width, focus - Math.floor(width / 2)))
  return { start, end: start + width - 1 }
}

export function useChartWindow(len: number, grain: Dim, focus = -1): ChartWindow {
  const span = Math.min(len, SPAN[grain] ?? len)
  const key = `${grain}|${len}`
  const [state, setState] = useState<{ key: string; focus: number; start: number; end: number } | null>(null)
  let { start, end } = state?.key === key ? state : { start: len - span, end: len - 1 }
  const refocus = focus >= 0 && (state?.key !== key || state.focus !== focus) && (focus < start || focus > end)
  if (refocus) ({ start, end } = centered(len, end - start + 1, focus))
  return {
    start,
    end,
    active: len > span,
    set: (s, e) => setState({ key, focus, start: s, end: e }),
  }
}

export type Pick = 'max' | 'last'

export function thin<T>(points: T[], value: (p: T) => number, how: Pick = 'max', keep = -1, max = MAX_POINTS): T[] {
  if (points.length <= max) return points
  const size = Math.ceil(points.length / max)
  const out: T[] = []
  for (let i = 0; i < points.length; i += size) {
    const end = Math.min(points.length, i + size)
    if (keep >= i && keep < end) {
      out.push(points[keep])
      continue
    }
    let best = how === 'last' ? end - 1 : i
    if (how === 'max') for (let j = i + 1; j < end; j++) if (value(points[j]) > value(points[best])) best = j
    out.push(points[best])
  }
  return out
}

export function visible<T>(data: T[], start: number, end: number, value: (p: T) => number, how: Pick = 'max', keep = -1): T[] {
  return thin(data.slice(start, end + 1), value, how, keep - start)
}

function drawOverview(canvas: HTMLCanvasElement, values: number[], color: string) {
  const ratio = window.devicePixelRatio || 1
  const width = canvas.clientWidth
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(STRIP_HEIGHT * ratio)
  const ctx = canvas.getContext('2d')
  if (!ctx || width === 0) return
  ctx.scale(ratio, ratio)
  ctx.clearRect(0, 0, width, STRIP_HEIGHT)
  ctx.fillStyle = color
  ctx.globalAlpha = 0.55
  let top = 1
  for (const v of values) if (v > top) top = v
  const columns = Math.max(1, Math.floor(width))
  for (let x = 0; x < columns; x++) {
    const from = Math.floor((x / columns) * values.length)
    const to = Math.max(from + 1, Math.floor(((x + 1) / columns) * values.length))
    let peak = 0
    for (let i = from; i < to && i < values.length; i++) peak = Math.max(peak, values[i])
    const h = (peak / top) * (STRIP_HEIGHT - 4)
    if (h > 0) ctx.fillRect(x, STRIP_HEIGHT - h, 1, h)
  }
}

type Drag = { mode: 'move' | 'start' | 'end'; x: number; start: number; end: number; width: number }

export function WindowStrip({ win, keys, values, grain, color }: {
  win: ChartWindow
  keys: string[]
  values: number[]
  grain: Dim
  color: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<Drag | null>(null)
  const frame = useRef(0)
  const pending = useRef<[number, number] | null>(null)
  const len = keys.length

  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const paint = () => drawOverview(el, values, getComputedStyle(el).color || color)
    paint()
    const ro = new ResizeObserver(paint)
    ro.observe(el)
    return () => ro.disconnect()
  }, [values, color])

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const commit = (s: number, e: number) => {
    pending.current = [s, e]
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      if (pending.current) win.set(...pending.current)
    })
  }

  const indexAt = (dx: number, width: number) => Math.round((dx / width) * len)

  const begin = (mode: Drag['mode'], e: React.PointerEvent) => {
    e.stopPropagation()
    const width = box.current?.clientWidth ?? 1
    drag.current = { mode, x: e.clientX, start: win.start, end: win.end, width }
    box.current?.setPointerCapture(e.pointerId)
  }

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const shift = indexAt(e.clientX - d.x, d.width)
    if (d.mode === 'move') {
      const span = d.end - d.start
      const s = Math.max(0, Math.min(len - 1 - span, d.start + shift))
      commit(s, s + span)
    } else if (d.mode === 'start') {
      commit(Math.max(0, Math.min(d.end - MIN_WINDOW, d.start + shift)), d.end)
    } else {
      commit(d.start, Math.min(len - 1, Math.max(d.start + MIN_WINDOW, d.end + shift)))
    }
  }

  const stop = () => { drag.current = null }

  const jump = (e: React.PointerEvent) => {
    if (drag.current || !box.current) return
    const rect = box.current.getBoundingClientRect()
    const at = indexAt(e.clientX - rect.left, rect.width)
    const span = win.end - win.start
    const s = Math.max(0, Math.min(len - 1 - span, at - Math.floor(span / 2)))
    win.set(s, s + span)
  }

  const step = (e: React.KeyboardEvent) => {
    const span = win.end - win.start
    const size = Math.max(1, Math.round(span / 4))
    const by = e.key === 'ArrowLeft' ? -size : e.key === 'ArrowRight' ? size : 0
    if (!by) return
    e.preventDefault()
    const s = Math.max(0, Math.min(len - 1 - span, win.start + by))
    win.set(s, s + span)
  }

  const left = (win.start / len) * 100
  const width = ((win.end - win.start + 1) / len) * 100
  const handle: React.CSSProperties = {
    position: 'absolute', top: 0, bottom: 0, width: 12, cursor: 'ew-resize', touchAction: 'none',
    display: 'grid', placeItems: 'center',
  }
  const grip = <span style={{ width: 3, height: 12, borderRadius: 2, background: 'rgb(var(--ink-rgb) / 0.55)' }} />
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
      <div
        ref={box}
        onPointerDown={jump}
        onPointerMove={onMove}
        onPointerUp={stop}
        onPointerCancel={stop}
        style={{ position: 'relative', height: STRIP_HEIGHT, borderRadius: 6, background: 'rgb(var(--ink-rgb) / 0.04)', touchAction: 'none', cursor: 'pointer', userSelect: 'none' }}
      >
        <canvas ref={canvas} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: STRIP_HEIGHT, color }} />
        <div
          role="slider"
          tabIndex={0}
          aria-valuemin={0}
          aria-valuemax={len - 1}
          aria-valuenow={win.start}
          aria-valuetext={`${formatKey(grain, keys[win.start] ?? '')} – ${formatKey(grain, keys[win.end] ?? '')}`}
          onKeyDown={step}
          onPointerDown={e => begin('move', e)}
          style={{
            position: 'absolute', top: 0, bottom: 0, left: `${left}%`, width: `${width}%`, minWidth: 20,
            borderRadius: 6, cursor: 'grab', touchAction: 'none',
            background: 'rgb(var(--ink-rgb) / 0.10)', boxShadow: 'inset 0 0 0 1.5px rgb(var(--ink-rgb) / 0.45)',
          }}
        >
          <span onPointerDown={e => begin('start', e)} style={{ ...handle, left: -6 }}>{grip}</span>
          <span onPointerDown={e => begin('end', e)} style={{ ...handle, right: -6 }}>{grip}</span>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: 'rgb(var(--ink-rgb) / 0.5)', fontVariantNumeric: 'tabular-nums' }}>
        <span>{formatKey(grain, keys[0] ?? '')}</span>
        <span>{formatKey(grain, keys[len - 1] ?? '')}</span>
      </div>
    </div>
  )
}
