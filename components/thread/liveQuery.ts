import { queryFromSearch, invalid, requestBody } from '@/app/stats/request'
import { GONE, loadPreset, type BotShows, type SavedPreset } from '@/app/stats/presets'
import { MEASURES, addsUp, dimLabel, formatKey, formatValue, isDuration, isEntity, isPerson, nounFor, type Dim, type QueryResult } from '@/app/stats/shape'
import { OTHER, buildFrame, donutSlices, foldSeries, viewFromSearch, type Frame, type View } from '@/app/stats/view'
import { API } from '@/lib/apiBase'
import { SYSTEM_UUID, displayName, type CounterInfo } from '@/lib/counterUtils'
import { escapeHtml } from '@/lib/emotes'
import { fillOutline, pageBackground, textHalo } from '@/lib/readableColor'
import { safeColor } from '@/lib/safeColor'

const REFRESH_MS = 60_000
const MUTED = 'color:var(--thread-muted)'
const CHARTS: BotShows[] = ['lines', 'area', 'donut']
const CHART_SERIES = 6
const CHART_SERIES_FETCHED = 5
const SERIES = (i: number) => `var(--series-${(i % 8) + 1})`
const OTHER_COLOUR = 'rgb(var(--ink-rgb) / 0.28)'
const COMPACT_ITEMS = 3
const LINK_RE = /\]\((?:https?:\/\/[^\s/)]+)?\/q\/(?:[a-z0-9-]*-)?(\d+)(?:\?for=([A-Za-z0-9-]+))?\)\s*$/

interface ThreadInfo {
  id: number
  uuid: string
  name: string
  title: string
}

interface Board {
  preset: SavedPreset
  result: QueryResult
  view: View
  at: number
}

const boards = new Map<string, Promise<Board | typeof GONE | null>>()
const openState = new Map<string, boolean>()
let threadsPromise: Promise<ThreadInfo[]> | null = null

export interface LiveQueryRef {
  id: number
  asker: string | null
}

export function liveQueryRef(post: { authorUUID: string; comment?: string }): LiveQueryRef | null {
  if (post.authorUUID !== SYSTEM_UUID || !post.comment) return null
  const m = post.comment.match(LINK_RE)
  return m ? { id: Number(m[1]), asker: m[2] ?? null } : null
}

export function startsOpen(mode: string | undefined, ref: LiveQueryRef, viewer: string): boolean {
  if (mode === 'Expanded') return true
  if (mode === 'Compact') return false
  return !!viewer && ref.asker === viewer
}

export function liveQueryPlaceholder(ref: LiveQueryRef, uuid: string, threadName: string, open: boolean): string {
  return `<span class="live-query" data-live-query="${ref.id}" data-post="${escapeHtml(uuid)}" data-thread="${escapeHtml(threadName)}" data-open="${open ? '1' : '0'}" style="display:contents"></span>`
}

function threads(): Promise<ThreadInfo[]> {
  threadsPromise ??= fetch(`${API}/api/thread/all`)
    .then(r => (r.ok ? (r.json() as Promise<ThreadInfo[]>) : []))
    .catch(() => [])
  return threadsPromise
}

async function fetchBoard(id: number, threadName: string): Promise<Board | typeof GONE | null> {
  const preset = await loadPreset(id)
  if (preset === GONE || !preset) return preset
  if (preset.hidden) return GONE
  const q = queryFromSearch(preset.search)
  if (preset.bot.here && threadName) {
    const here = (await threads()).find(t => t.name === threadName)
    if (here) q.threads = [here.uuid]
  }
  if (CHARTS.includes(preset.bot.shows)) q.series = q.series > CHART_SERIES_FETCHED ? CHART_SERIES_FETCHED : q.series
  else q.limit = preset.bot.rows <= 10 ? 10 : 25
  if (invalid(q)) return null
  const res = await fetch(`${API}/api/stats/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(requestBody(q)),
  })
  if (!res.ok) return null
  return { preset, result: await res.json(), view: viewFromSearch(new URLSearchParams(preset.search)), at: Date.now() }
}

function board(id: number, threadName: string, fresh: boolean): Promise<Board | typeof GONE | null> {
  const key = `${id}|${threadName}`
  const hit = boards.get(key)
  if (hit && !fresh) return hit
  const next = fetchBoard(id, threadName).catch(() => null)
  boards.set(key, hit ? next.then(b => b ?? hit) : next)
  return boards.get(key)!
}

interface Line {
  key: string
  cells: string[]
  value: number
  color?: string
}

function personHtml(key: string, counters: Map<string, CounterInfo>): string {
  const c = counters.get(key)
  if (!c) return escapeHtml(key.slice(0, 8))
  const halo = textHalo(c.color, pageBackground())
  return `<a href="/counter/${encodeURIComponent(c.username)}" style="color:${escapeHtml(safeColor(c.color))};font-weight:600;text-decoration:none${halo ? `;text-shadow:${halo}` : ''}">${escapeHtml(displayName(c))}</a>`
}

function nameHtml(dim: Dim, key: string, counters: Map<string, CounterInfo>, threadList: ThreadInfo[]): string {
  if (key === OTHER) return `<span style="${MUTED}">Other</span>`
  if (dim === 'pair') {
    return key.split('|').map(k => personHtml(k, counters)).join(' <span style="color:var(--thread-muted)">&amp;</span> ')
  }
  if (isPerson(dim)) return personHtml(key, counters)
  if (dim === 'thread') {
    const t = threadList.find(x => String(x.id) === key)
    return t ? `<a href="/thread/${encodeURIComponent(t.name)}" style="color:var(--thread-ink);font-weight:600;text-decoration:none">${escapeHtml(t.title)}</a>` : `#${escapeHtml(key)}`
  }
  return escapeHtml(formatKey(dim, key))
}

function keyHtml(result: QueryResult, i: number, key: string, counters: Map<string, CounterInfo>, threadList: ThreadInfo[]): string {
  return nameHtml(result.groupBy[i], key, counters, threadList)
}

function lines(b: Board, threadList: ThreadInfo[]): Line[] {
  const { result } = b
  const counters = new Map(result.counters.map(c => [c.uuid, c]))
  const n = result.groupBy.length
  const rows = [...result.rows]
  if (n > 0 && !isEntity(result.groupBy[0])) rows.sort((a, z) => String(z[0]).localeCompare(String(a[0]), undefined, { numeric: true }))
  return rows.slice(0, b.preset.bot.rows).map(r => ({
    key: r.slice(0, n).join('|'),
    cells: r.slice(0, n).map((k, i) => keyHtml(result, i, String(k), counters, threadList)),
    value: Number(r[n]),
    color: isPerson(result.groupBy[0]) ? counters.get(String(r[0]))?.color : undefined,
  }))
}


function compactLine(items: Line[], ranked: boolean, measure: QueryResult['measure']): string {
  return items
    .slice(0, COMPACT_ITEMS)
    .map((l, i) => `<span style="white-space:nowrap">${ranked ? `<span style="${MUTED}">${i + 1}.</span> ` : ''}${l.cells.join(', ')} <span style="font-weight:800;font-variant-numeric:tabular-nums">${formatValue(measure, l.value)}</span></span>`)
    .join('<span style="display:inline-block;width:0.8em"></span>')
}

const HEAD = `${MUTED};font-size:10.5px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase`

function measureLabel(measure: QueryResult['measure']) {
  const m = MEASURES.find(x => x.value === measure)
  if (!m) return ''
  return isDuration(measure) ? m.label : m.noun[1]
}

function headerRow(result: QueryResult, ranked: boolean, bars: boolean): string {
  const cell = (text: string, align = 'left') => `<span style="${HEAD};text-align:${align};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(text)}</span>`
  return [
    ranked ? cell('#', 'right') : '',
    ...result.groupBy.map(d => cell(dimLabel(d))),
    bars ? '<span></span>' : '',
    cell(measureLabel(result.measure), 'right'),
  ].join('')
}

function fullList(items: Line[], ranked: boolean, result: QueryResult, bars: boolean): string {
  const { measure } = result
  const max = Math.max(1, ...items.map(l => l.value))
  const background = pageBackground()
  const keyColumns = result.groupBy.map(() => 'minmax(0,max-content)').join(' ')
  return `<span style="flex-basis:100%;max-width:480px;display:grid;grid-template-columns:${ranked ? '20px ' : ''}${keyColumns} ${bars ? 'minmax(24px,1fr) ' : ''}auto;align-items:center;gap:3px 10px;margin:4px 0 6px;font-size:13px">${headerRow(result, ranked, bars)}${items
    .map((l, i) => {
      const bar = l.color || 'var(--thread-muted)'
      const outline = l.color ? fillOutline(l.color, background) : undefined
      return `${ranked ? `<span style="${MUTED};text-align:right;font-variant-numeric:tabular-nums">${i + 1}</span>` : ''}${l.cells.map(c => `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${c}</span>`).join('')}${bars ? `<span style="height:5px;border-radius:3px;background:rgb(var(--ink-rgb) / 0.08);overflow:hidden"><span style="display:block;height:100%;width:${((l.value / max) * 100).toFixed(1)}%;background:${escapeHtml(safeColor(bar))};border-radius:3px${outline ? `;box-shadow:${outline}` : ''}"></span></span>` : ''}<span style="font-weight:800;text-align:right;font-variant-numeric:tabular-nums">${formatValue(measure, l.value)}</span>`
    })
    .join('')}</span>`
}

function drawn(b: Board, frame: Frame | null): BotShows {
  const want = b.preset.bot.shows ?? 'bars'
  if (!frame) return 'bars'
  if ((want === 'lines' || want === 'area') && !isEntity(frame.xDim)) return want
  if (want === 'donut' && b.result.groupBy.length === 1 && addsUp(b.result)) return want
  return want === 'table' ? 'table' : 'bars'
}

function shown(b: Board, v: number): string {
  return b.view.pct ? `${(v * 100).toFixed(1)}%` : formatValue(b.result.measure, v)
}

function seriesColor(dim: Dim | null, key: string, i: number, counters: Map<string, CounterInfo>): string {
  if (key === OTHER) return OTHER_COLOUR
  const own = dim && isPerson(dim) ? counters.get(key)?.color : undefined
  return escapeHtml(own ? safeColor(own) : SERIES(i))
}

function swatch(color: string): string {
  return `<span style="flex:none;width:9px;height:9px;border-radius:2px;background:${color}"></span>`
}

const W = 300
const H = 90

const MAX_POINTS = 160

interface Trend {
  labels: string[]
  names: string[]
  colors: string[]
  values: number[][]
  show: (v: number) => string
}

const trends = new WeakMap<Element, Trend>()

function bucketed(frame: Frame, keys: string[], value: (x: string, s: string) => number, stacked: boolean) {
  const xs = frame.xKeys
  const size = Math.max(1, Math.ceil(xs.length / MAX_POINTS))
  const labels: string[] = []
  const values: number[][] = keys.map(() => [])
  for (let from = 0; from < xs.length; from += size) {
    const slice = xs.slice(from, from + size)
    const first = formatKey(frame.xDim, slice[0])
    const last = formatKey(frame.xDim, slice[slice.length - 1])
    labels.push(slice.length > 1 ? `${first} – ${last}` : first)
    keys.forEach((k, si) => {
      values[si].push(stacked ? value(slice[slice.length - 1], k) : Math.max(...slice.map(x => value(x, k))))
    })
  }
  return { labels, values }
}

function trendChart(b: Board, frame: Frame, area: boolean, threadList: ThreadInfo[]): { html: string; trend: Trend } {
  const counters = new Map(b.result.counters.map(c => [c.uuid, c]))
  const { keys, value } = foldSeries(frame, CHART_SERIES)
  const stacked = area && keys.length > 1
  const { labels, values } = bucketed(frame, keys, value, stacked)
  const n = labels.length
  const heights = labels.map((_, i) => (stacked ? values.reduce((t, v) => t + v[i], 0) : Math.max(...values.map(v => v[i]))))
  const top = Math.max(1e-9, ...heights)
  const px = (i: number) => (n > 1 ? (i / (n - 1)) * W : W / 2)
  const py = (v: number) => H - (v / top) * H
  const points = (vals: number[]) => vals.map((v, i) => `${px(i).toFixed(1)},${py(v).toFixed(1)}`)
  const colors = keys.map((k, i) => seriesColor(frame.sDim, k, i, counters))
  const floor = labels.map(() => 0)
  const shapes = keys.map((_, si) => {
    const lower = stacked ? [...floor] : labels.map(() => 0)
    const upper = values[si].map((v, i) => lower[i] + v)
    if (stacked) upper.forEach((v, i) => { floor[i] = v })
    const line = points(upper).join(' ')
    const stroke = `<polyline points="${line}" fill="none" stroke="${colors[si]}" stroke-width="${area ? 1.5 : 1.75}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
    if (!area) return stroke
    return `<polygon points="${line} ${points(lower).reverse().join(' ')}" fill="${colors[si]}" fill-opacity="${stacked ? 0.6 : 0.25}"/>${stroke}`
  })
  const ends = n > 1 ? [frame.xKeys[0], frame.xKeys[frame.xKeys.length - 1]] : frame.xKeys
  const names = keys.map(k => (frame.sDim ? nameHtml(frame.sDim, k, counters, threadList) : ''))
  const key = frame.sDim
    ? `<span style="display:flex;flex-wrap:wrap;gap:2px 12px;font-size:12px">${keys
      .map((_, i) => `<span style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap">${swatch(colors[i])}${names[i]}</span>`)
      .join('')}</span>`
    : ''
  const html = `<span style="flex-basis:100%;max-width:480px;display:flex;flex-direction:column;gap:4px;margin:4px 0 6px">${key}`
    + `<span style="display:block;font-size:10.5px;font-weight:700;${MUTED};font-variant-numeric:tabular-nums">${shown(b, top)}</span>`
    + `<span data-live-chart style="position:relative;display:block;cursor:crosshair">`
    + `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="display:block;width:100%;height:${H}px;border-bottom:1px solid rgb(var(--ink-rgb) / 0.14)">${shapes.join('')}</svg>`
    + `<span data-guide style="position:absolute;top:0;bottom:0;width:1px;background:rgb(var(--ink-rgb) / 0.35);display:none;pointer-events:none"></span>`
    + `<span data-tip style="position:absolute;top:4px;display:none;pointer-events:none;z-index:2;background:var(--surface-raised);border:1px solid rgb(var(--ink-rgb) / 0.12);border-radius:6px;padding:5px 8px;font-size:11.5px;white-space:nowrap;box-shadow:0 6px 18px rgb(var(--shadow-rgb) / 0.35);color:var(--thread-ink)"></span>`
    + `</span>`
    + `<span style="display:flex;justify-content:space-between;font-size:11px;${MUTED}">${ends.map(x => `<span>${escapeHtml(formatKey(frame.xDim, x))}</span>`).join('')}</span></span>`
  return { html, trend: { labels, names, colors, values, show: v => shown(b, v) } }
}

function pointAt(box: HTMLElement, clientX: number) {
  const t = trends.get(box)
  const guide = box.querySelector<HTMLElement>('[data-guide]')
  const tip = box.querySelector<HTMLElement>('[data-tip]')
  if (!t || !guide || !tip) return
  const r = box.getBoundingClientRect()
  const n = t.labels.length
  const i = Math.max(0, Math.min(n - 1, Math.round(((clientX - r.left) / Math.max(1, r.width)) * (n - 1))))
  const x = n > 1 ? (i / (n - 1)) * r.width : r.width / 2
  const order = t.values.map((v, si) => si).sort((a, z) => t.values[z][i] - t.values[a][i])
  tip.innerHTML = `<span style="display:block;font-weight:700;margin-bottom:2px">${escapeHtml(t.labels[i])}</span>${order
    .map(si => `<span style="display:flex;align-items:center;gap:6px">${swatch(t.colors[si])}${t.names[si]}<span style="margin-left:auto;padding-left:10px;font-weight:800;font-variant-numeric:tabular-nums">${t.show(t.values[si][i])}</span></span>`)
    .join('')}`
  guide.style.left = `${x}px`
  guide.style.display = 'block'
  tip.style.display = 'block'
  tip.style.left = x > r.width / 2 ? `${Math.max(0, x - 10 - tip.offsetWidth)}px` : `${Math.min(r.width - tip.offsetWidth, x + 10)}px`
}

function clearPoint(box: HTMLElement | null) {
  if (!box) return
  for (const part of box.querySelectorAll<HTMLElement>('[data-guide],[data-tip]')) part.style.display = 'none'
}

function donutChart(b: Board, frame: Frame, threadList: ThreadInfo[]): string {
  const counters = new Map(b.result.counters.map(c => [c.uuid, c]))
  const slices = donutSlices(frame)
  const sum = Math.max(1e-9, slices.reduce((t, s) => t + s.value, 0))
  let at = 25
  const rings = slices.map((s, i) => {
    const share = (s.value / sum) * 100
    const ring = `<circle cx="21" cy="21" r="15.9155" fill="none" stroke="${seriesColor(frame.xDim, s.key, i, counters)}" stroke-width="7" stroke-dasharray="${share.toFixed(3)} ${(100 - share).toFixed(3)}" stroke-dashoffset="${at.toFixed(3)}"/>`
    at = (at - share + 100) % 100
    return ring
  })
  const items = slices
    .map((s, i) => `<span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;white-space:nowrap">${swatch(seriesColor(frame.xDim, s.key, i, counters))}${nameHtml(frame.xDim, s.key, counters, threadList)} <span style="font-weight:800;font-variant-numeric:tabular-nums">${((s.value / sum) * 100).toFixed(1)}%</span></span>`)
    .join('')
  return `<span style="flex-basis:100%;display:flex;align-items:center;gap:14px;margin:4px 0 6px"><svg viewBox="0 0 42 42" style="flex:none;width:92px;height:92px">${rings.join('')}</svg><span style="display:grid;gap:2px">${items}</span></span>`
}

function render(el: HTMLElement, b: Board, threadList: ThreadInfo[]) {
  const open = openState.get(el.dataset.post ?? '') ?? el.dataset.open === '1'
  const { result } = b
  if (result.groupBy.length === 0) {
    const v = Number(result.rows[0]?.[0] ?? 0)
    el.innerHTML = `<span style="font-size:14px;font-weight:800;font-variant-numeric:tabular-nums">${formatValue(result.measure, v)}</span>${isDuration(result.measure) ? '' : ` <span style="font-size:13px;${MUTED}">${escapeHtml(nounFor(result.measure, v))}</span>`}`
    return
  }
  const frame = buildFrame(result, b.view)
  const kind = drawn(b, frame)
  if (frame && (kind === 'lines' || kind === 'area')) {
    const { html, trend } = trendChart(b, frame, kind === 'area', threadList)
    el.innerHTML = html
    const box = el.querySelector('[data-live-chart]')
    if (box) trends.set(box, trend)
    return
  }
  if (frame && kind === 'donut') {
    el.innerHTML = donutChart(b, frame, threadList)
    return
  }
  const items = lines(b, threadList)
  const ranked = isEntity(result.groupBy[0])
  const more = items.length - COMPACT_ITEMS
  const button = (label: string, expanded: boolean) =>
    `<button data-live-toggle aria-expanded="${expanded}" style="height:22px;padding:0 7px;border-radius:6px;border:1px solid rgb(var(--ink-rgb) / 0.14);background:transparent;cursor:pointer;font-size:12px;font-weight:700;${MUTED}">${label}</button>`
  if (open) {
    el.innerHTML = fullList(items, ranked, result, kind === 'bars') + (more > 0 ? button('Less', true) : '')
    return
  }
  el.innerHTML = `<span style="font-size:13px;display:inline-flex;flex-wrap:wrap;gap:2px 4px;align-items:baseline">${compactLine(items, ranked, result.measure)}</span>${more > 0 ? ' ' + button(`+${more}`, false) : ''}`
}

function hideTitle(el: HTMLElement) {
  const md = el.closest('.post-content')?.querySelector<HTMLElement>('.md')
  if (md) md.innerHTML = `<span style="${MUTED};font-style:italic">Hidden query</span>`
  el.innerHTML = ''
}

const signatures = new WeakMap<Board, string>()

function signature(b: Board, open: boolean): string {
  let rows = signatures.get(b)
  if (rows == null) {
    rows = `${b.preset.updatedAt}|${b.preset.bot.shows}|${JSON.stringify(b.result.rows)}`
    signatures.set(b, rows)
  }
  return `${open ? 1 : 0}|${rows}`
}

export function attachLiveQueries(list: HTMLElement): () => void {
  const mounted = new Set<HTMLElement>()
  const visible = new Set<HTMLElement>()
  const drawnAs = new WeakMap<HTMLElement, string>()
  const watched = new Map<Element, HTMLElement[]>()
  const boxOf = (el: HTMLElement) => el.closest('.post-content') ?? el.parentElement ?? el

  const paint = async (el: HTMLElement, fresh: boolean) => {
    const id = Number(el.dataset.liveQuery)
    const [b, threadList] = await Promise.all([board(id, el.dataset.thread ?? '', fresh), threads()])
    if (!el.isConnected) return
    if (b === GONE) {
      hideTitle(el)
      return
    }
    if (!b) return
    const sig = signature(b, openState.get(el.dataset.post ?? '') ?? el.dataset.open === '1')
    if (drawnAs.get(el) === sig) return
    drawnAs.set(el, sig)
    render(el, b, threadList)
  }

  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      for (const el of watched.get(e.target) ?? []) {
        if (!e.isIntersecting) {
          visible.delete(el)
          continue
        }
        visible.add(el)
        if (!drawnAs.has(el)) paint(el, false)
      }
    }
  }, { rootMargin: '300px 0px' })

  const scan = () => {
    for (const el of list.querySelectorAll<HTMLElement>('.live-query:not([data-mounted])')) {
      el.dataset.mounted = '1'
      mounted.add(el)
      const box = boxOf(el)
      watched.set(box, [...(watched.get(box) ?? []), el])
      io.observe(box)
    }
    for (const el of mounted) {
      if (!el.isConnected) {
        mounted.delete(el)
        visible.delete(el)
      }
    }
    for (const [box, els] of watched) {
      if (!box.isConnected || els.every(el => !el.isConnected)) {
        watched.delete(box)
        io.unobserve(box)
      }
    }
  }

  const onClick = (e: MouseEvent) => {
    const btn = (e.target as Element).closest('[data-live-toggle]')
    const el = btn?.closest<HTMLElement>('.live-query')
    if (!btn || !el) return
    e.preventDefault()
    e.stopPropagation()
    const post = el.dataset.post ?? ''
    openState.set(post, btn.getAttribute('aria-expanded') !== 'true')
    paint(el, false)
  }

  let hovered: HTMLElement | null = null
  let pendingX = 0
  let frame = 0
  const onMove = (e: PointerEvent) => {
    const box = (e.target as Element | null)?.closest?.<HTMLElement>('[data-live-chart]') ?? null
    if (box !== hovered) clearPoint(hovered)
    hovered = box
    if (!box) return
    pendingX = e.clientX
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (hovered) pointAt(hovered, pendingX)
    })
  }
  const onLeave = () => {
    clearPoint(hovered)
    hovered = null
  }

  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible') return
    const refreshed = new Set<string>()
    for (const el of visible) {
      const key = `${el.dataset.liveQuery}|${el.dataset.thread}`
      paint(el, !refreshed.has(key))
      refreshed.add(key)
    }
  }, REFRESH_MS)

  const mo = new MutationObserver(scan)
  mo.observe(list, { childList: true, subtree: true })
  list.addEventListener('click', onClick, true)
  list.addEventListener('pointermove', onMove, { passive: true })
  list.addEventListener('pointerdown', onMove, { passive: true })
  list.addEventListener('pointerleave', onLeave)
  scan()

  return () => {
    mo.disconnect()
    io.disconnect()
    clearInterval(timer)
    if (frame) cancelAnimationFrame(frame)
    list.removeEventListener('click', onClick, true)
    list.removeEventListener('pointermove', onMove)
    list.removeEventListener('pointerdown', onMove)
    list.removeEventListener('pointerleave', onLeave)
  }
}
