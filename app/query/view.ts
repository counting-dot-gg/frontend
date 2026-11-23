import { axisKeys, isDuration, isEntity, isTimeline, type Dim, type QueryResult } from './shape'

export type Kind = 'auto' | 'bar' | 'line' | 'area' | 'heatmap' | 'donut' | 'table'
export type DrawnKind = Exclude<Kind, 'auto'> | 'number'

export const KINDS: { value: Kind; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'bar', label: 'Bars' },
  { value: 'line', label: 'Lines' },
  { value: 'area', label: 'Area' },
  { value: 'heatmap', label: 'Heatmap' },
  { value: 'donut', label: 'Donut' },
  { value: 'table', label: 'Table' },
]

export interface View {
  kind: Kind
  stack: boolean
  pct: boolean
  cum: boolean
  log: boolean
  swap: boolean
  title: string
}

export const DEFAULT_VIEW: View = { kind: 'auto', stack: false, pct: false, cum: false, log: false, swap: false, title: '' }

const TITLE_MAX = 120
const KIND_VALUES = KINDS.map(k => k.value)
export const MAX_COLOURS = 8
export const OTHER = '__other'
const HEATMAP_MAX_SIDE = 100
const HEATMAP_MAX_CELLS = 2400
const DONUT_SLICES = 8

export function viewFromSearch(p: URLSearchParams): View {
  const kind = p.get('v') ?? 'auto'
  return {
    kind: (KIND_VALUES as string[]).includes(kind) ? (kind as Kind) : 'auto',
    stack: p.get('stack') === '1',
    pct: p.get('pct') === '1',
    cum: p.get('cum') === '1',
    log: p.get('log') === '1',
    swap: p.get('swap') === '1',
    title: (p.get('title') ?? '').slice(0, TITLE_MAX),
  }
}

export function viewToSearch(v: View, p: URLSearchParams) {
  if (v.kind !== 'auto') p.set('v', v.kind)
  if (v.stack) p.set('stack', '1')
  if (v.pct) p.set('pct', '1')
  if (v.cum) p.set('cum', '1')
  if (v.log) p.set('log', '1')
  if (v.swap) p.set('swap', '1')
  if (v.title.trim()) p.set('title', v.title.trim().slice(0, TITLE_MAX))
}

export const canAccumulate = (d: Dim | null | undefined) => !!d && (isTimeline(d) || d === 'range')

export interface Frame {
  xDim: Dim
  sDim: Dim | null
  xKeys: string[]
  series: string[]
  value: (x: string, s: string) => number
  total: number
}

function orderKeys(d: Dim, keys: string[], totals: Map<string, number>): string[] {
  if (isEntity(d)) return [...new Set(keys)].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0))
  return axisKeys(d, keys)
}

function xIndex(result: QueryResult, swap: boolean): number {
  const [a, b] = result.groupBy
  if (!b) return 0
  let i = 0
  if (isEntity(a) && !isEntity(b)) i = 1
  if (!isEntity(a) && !isEntity(b)) {
    const count = (j: number) => axisKeys(result.groupBy[j], result.rows.map(r => String(r[j]))).length
    i = count(1) > count(0) ? 1 : 0
  }
  return swap ? 1 - i : i
}

export function buildFrame(result: QueryResult, view: View): Frame | null {
  const dims = result.groupBy
  if (dims.length === 0) return null
  const xi = xIndex(result, view.swap)
  const si = dims.length === 2 ? 1 - xi : -1
  const xDim = dims[xi]
  const sDim = si >= 0 ? dims[si] : null
  const valueAt = dims.length
  const raw = new Map<string, Map<string, number>>()
  const xTotals = new Map<string, number>()
  const sTotals = new Map<string, number>()
  for (const r of result.rows) {
    const x = String(r[xi])
    const s = si >= 0 ? String(r[si]) : ''
    const v = Number(r[valueAt])
    if (!raw.has(x)) raw.set(x, new Map())
    raw.get(x)!.set(s, (raw.get(x)!.get(s) ?? 0) + v)
    xTotals.set(x, (xTotals.get(x) ?? 0) + v)
    sTotals.set(s, (sTotals.get(s) ?? 0) + v)
  }
  const axisTotals = new Map((result.axisTotals ?? []).map(([k, v]) => [String(k), Number(v)]))
  if (sDim && axisTotals.size > 0) {
    for (const [x, all] of axisTotals) {
      const rest = all - (xTotals.get(x) ?? 0)
      if (rest <= 0) continue
      if (!raw.has(x)) raw.set(x, new Map())
      raw.get(x)!.set(OTHER, rest)
      xTotals.set(x, all)
      sTotals.set(OTHER, (sTotals.get(OTHER) ?? 0) + rest)
    }
  }
  const xKeys = orderKeys(xDim, [...raw.keys()], xTotals)
  const named = [...sTotals.keys()].filter(s => s !== OTHER)
  const series = sDim ? [...orderKeys(sDim, named, sTotals), ...(sTotals.has(OTHER) ? [OTHER] : [])] : ['']
  const cum = view.cum && canAccumulate(xDim)
  const matrix = new Map<string, Map<string, number>>()
  const running = new Map<string, number>()
  for (const x of xKeys) {
    const row = new Map<string, number>()
    for (const s of series) {
      const v = (raw.get(x)?.get(s) ?? 0) + (cum ? running.get(s) ?? 0 : 0)
      running.set(s, v)
      row.set(s, v)
    }
    matrix.set(x, row)
  }
  const shown = [...sTotals.values()].reduce((a, b) => a + b, 0)
  const total = !sDim && typeof result.total === 'number' ? Math.max(result.total, shown) : shown
  if (view.pct) {
    const grand = total
    for (const row of matrix.values()) {
      const sum = sDim ? [...row.values()].reduce((a, b) => a + b, 0) : cum ? Math.max(...[...matrix.values()].map(r => r.get('') ?? 0)) : grand
      for (const [s, v] of row) row.set(s, sum > 0 ? v / sum : 0)
    }
  }
  return { xDim, sDim, xKeys, series, value: (x, s) => matrix.get(x)?.get(s) ?? 0, total }
}

export function foldSeries(frame: Frame): { keys: string[]; value: (x: string, s: string) => number } {
  if (frame.series.length <= MAX_COLOURS) return { keys: frame.series, value: frame.value }
  const kept = frame.series.slice(0, MAX_COLOURS - 1)
  const rest = frame.series.slice(MAX_COLOURS - 1)
  return {
    keys: [...kept, OTHER],
    value: (x, s) => (s === OTHER ? rest.reduce((t, r) => t + frame.value(x, r), 0) : frame.value(x, s)),
  }
}

export function donutSlices(frame: Frame): { key: string; value: number }[] {
  const all = frame.xKeys
    .map(x => ({ key: x, value: frame.series.reduce((t, s) => t + frame.value(x, s), 0) }))
    .sort((a, b) => b.value - a.value)
  const unshown = Math.max(0, frame.total - all.reduce((t, s) => t + s.value, 0))
  const kept = all.length + (unshown > 0 ? 1 : 0) <= DONUT_SLICES ? all : all.slice(0, DONUT_SLICES - 1)
  const rest = all.slice(kept.length).reduce((t, s) => t + s.value, 0) + unshown
  return rest > 0 ? [...kept, { key: OTHER, value: rest }] : kept
}

export function heatmapFits(frame: Frame): boolean {
  const rows = frame.series.length
  const cols = frame.xKeys.length
  return !!frame.sDim && rows <= HEATMAP_MAX_SIDE && cols <= HEATMAP_MAX_SIDE && rows * cols <= HEATMAP_MAX_CELLS
}

export function allowedKinds(result: QueryResult, frame: Frame | null): Set<Kind> {
  const out = new Set<Kind>(['auto'])
  if (!frame) return out
  out.add('table')
  out.add('bar')
  if (!isEntity(frame.xDim)) {
    out.add('line')
    out.add('area')
  }
  if (heatmapFits(frame)) out.add('heatmap')
  if (result.groupBy.length === 1 && !isDuration(result.measure)) out.add('donut')
  return out
}

function autoKind(frame: Frame): DrawnKind {
  if (!frame.sDim) {
    if (isEntity(frame.xDim)) return 'bar'
    return canAccumulate(frame.xDim) ? 'area' : 'bar'
  }
  if (!isEntity(frame.xDim) && !isEntity(frame.sDim) && heatmapFits(frame)) return 'heatmap'
  if (!isEntity(frame.xDim)) return 'line'
  return 'bar'
}

export function drawnKind(result: QueryResult, frame: Frame | null, view: View): DrawnKind {
  if (!frame) return 'number'
  if (view.kind !== 'auto' && allowedKinds(result, frame).has(view.kind)) return view.kind
  return autoKind(frame)
}

export interface Options {
  stack: boolean
  pct: boolean
  cum: boolean
  log: boolean
  swap: boolean
}

export function availableOptions(result: QueryResult, frame: Frame | null, kind: DrawnKind): Options {
  const multi = !!frame && frame.series.length > 1
  const plotted = kind === 'bar' || kind === 'line' || kind === 'area'
  const summable = !isDuration(result.measure)
  return {
    stack: summable && multi && (kind === 'bar' || kind === 'area'),
    pct: summable && !!frame && kind !== 'donut' && kind !== 'table',
    cum: summable && !!frame && kind !== 'table' && kind !== 'donut' && canAccumulate(frame.xDim),
    log: plotted || kind === 'heatmap',
    swap: result.groupBy.length === 2 && kind !== 'table',
  }
}
