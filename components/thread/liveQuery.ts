import { queryFromSearch, invalid, requestBody } from '@/app/stats/request'
import { GONE, loadPreset, type SavedPreset } from '@/app/stats/presets'
import { formatKey, formatValue, isDuration, isEntity, isPerson, nounFor, type QueryResult } from '@/app/stats/shape'
import { API } from '@/lib/apiBase'
import { SYSTEM_UUID, displayName, type CounterInfo } from '@/lib/counterUtils'
import { escapeHtml } from '@/lib/emotes'
import { fillOutline, pageBackground, textHalo } from '@/lib/readableColor'
import { safeColor } from '@/lib/safeColor'

const REFRESH_MS = 60_000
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
  q.limit = preset.bot.rows <= 10 ? 10 : 25
  if (invalid(q)) return null
  const res = await fetch(`${API}/api/stats/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(requestBody(q)),
  })
  if (!res.ok) return null
  return { preset, result: await res.json(), at: Date.now() }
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
  html: string
  value: number
  color?: string
}

function personHtml(key: string, counters: Map<string, CounterInfo>): string {
  const c = counters.get(key)
  if (!c) return escapeHtml(key.slice(0, 8))
  const halo = textHalo(c.color, pageBackground())
  return `<a href="/counter/${encodeURIComponent(c.username)}" style="color:${escapeHtml(safeColor(c.color))};font-weight:600;text-decoration:none${halo ? `;text-shadow:${halo}` : ''}">${escapeHtml(displayName(c))}</a>`
}

function keyHtml(result: QueryResult, i: number, key: string, counters: Map<string, CounterInfo>, threadList: ThreadInfo[]): string {
  const dim = result.groupBy[i]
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

function lines(b: Board, threadList: ThreadInfo[]): Line[] {
  const { result } = b
  const counters = new Map(result.counters.map(c => [c.uuid, c]))
  const n = result.groupBy.length
  const rows = [...result.rows]
  if (n > 0 && !isEntity(result.groupBy[0])) rows.sort((a, z) => String(z[0]).localeCompare(String(a[0]), undefined, { numeric: true }))
  return rows.slice(0, b.preset.bot.rows).map(r => ({
    key: r.slice(0, n).join('|'),
    html: r.slice(0, n).map((k, i) => keyHtml(result, i, String(k), counters, threadList)).join(', '),
    value: Number(r[n]),
    color: isPerson(result.groupBy[0]) ? counters.get(String(r[0]))?.color : undefined,
  }))
}

const MUTED = 'color:var(--thread-muted)'

function compactLine(items: Line[], ranked: boolean, measure: QueryResult['measure']): string {
  return items
    .slice(0, COMPACT_ITEMS)
    .map((l, i) => `<span style="white-space:nowrap">${ranked ? `<span style="${MUTED}">${i + 1}.</span> ` : ''}${l.html} <span style="font-weight:800;font-variant-numeric:tabular-nums">${formatValue(measure, l.value)}</span></span>`)
    .join('<span style="display:inline-block;width:0.8em"></span>')
}

function fullList(items: Line[], ranked: boolean, measure: QueryResult['measure']): string {
  const max = Math.max(1, ...items.map(l => l.value))
  const background = pageBackground()
  return `<span style="flex-basis:100%;display:grid;grid-template-columns:${ranked ? '20px ' : ''}minmax(0,max-content) 120px auto;align-items:center;gap:3px 10px;margin:4px 0 6px;font-size:13px">${items
    .map((l, i) => {
      const bar = l.color || 'var(--thread-muted)'
      const outline = l.color ? fillOutline(l.color, background) : undefined
      return `${ranked ? `<span style="${MUTED};text-align:right;font-variant-numeric:tabular-nums">${i + 1}</span>` : ''}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${l.html}</span><span style="height:5px;border-radius:3px;background:rgb(var(--ink-rgb) / 0.08);overflow:hidden"><span style="display:block;height:100%;width:${((l.value / max) * 100).toFixed(1)}%;background:${escapeHtml(safeColor(bar))};border-radius:3px${outline ? `;box-shadow:${outline}` : ''}"></span></span><span style="font-weight:800;text-align:right;font-variant-numeric:tabular-nums">${formatValue(measure, l.value)}</span>`
    })
    .join('')}</span>`
}

function render(el: HTMLElement, b: Board, threadList: ThreadInfo[]) {
  const open = openState.get(el.dataset.post ?? '') ?? el.dataset.open === '1'
  const { result } = b
  if (result.groupBy.length === 0) {
    const v = Number(result.rows[0]?.[0] ?? 0)
    el.innerHTML = `<span style="font-size:14px;font-weight:800;font-variant-numeric:tabular-nums">${formatValue(result.measure, v)}</span>${isDuration(result.measure) ? '' : ` <span style="font-size:13px;${MUTED}">${escapeHtml(nounFor(result.measure, v))}</span>`}`
    return
  }
  const items = lines(b, threadList)
  const ranked = isEntity(result.groupBy[0])
  const more = items.length - COMPACT_ITEMS
  const button = (label: string, expanded: boolean) =>
    `<button data-live-toggle aria-expanded="${expanded}" style="height:22px;padding:0 7px;border-radius:6px;border:1px solid rgb(var(--ink-rgb) / 0.14);background:transparent;cursor:pointer;font-size:12px;font-weight:700;${MUTED}">${label}</button>`
  if (open) {
    el.innerHTML = fullList(items, ranked, result.measure) + (more > 0 ? button('Less', true) : '')
    return
  }
  el.innerHTML = `<span style="font-size:13px;display:inline-flex;flex-wrap:wrap;gap:2px 4px;align-items:baseline">${compactLine(items, ranked, result.measure)}</span>${more > 0 ? ' ' + button(`+${more}`, false) : ''}`
}

function hideTitle(el: HTMLElement) {
  const md = el.closest('.post-content')?.querySelector<HTMLElement>('.md')
  if (md) md.innerHTML = `<span style="${MUTED};font-style:italic">Hidden query</span>`
  el.innerHTML = ''
}

export function attachLiveQueries(list: HTMLElement): () => void {
  const mounted = new Set<HTMLElement>()
  const visible = new Set<HTMLElement>()
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      const el = e.target as HTMLElement
      if (e.isIntersecting) visible.add(el)
      else visible.delete(el)
    }
  })

  const paint = async (el: HTMLElement, fresh: boolean) => {
    const id = Number(el.dataset.liveQuery)
    const [b, threadList] = await Promise.all([board(id, el.dataset.thread ?? '', fresh), threads()])
    if (!el.isConnected) return
    if (b === GONE) hideTitle(el)
    else if (b) render(el, b, threadList)
  }

  const scan = () => {
    for (const el of list.querySelectorAll<HTMLElement>('.live-query:not([data-mounted])')) {
      el.dataset.mounted = '1'
      mounted.add(el)
      io.observe(el)
      paint(el, false)
    }
    for (const el of mounted) {
      if (!el.isConnected) {
        mounted.delete(el)
        visible.delete(el)
        io.unobserve(el)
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
  scan()

  return () => {
    mo.disconnect()
    io.disconnect()
    clearInterval(timer)
    list.removeEventListener('click', onClick, true)
  }
}
