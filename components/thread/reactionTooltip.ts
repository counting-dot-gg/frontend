import { ensureCounters, learnAuthors, lookupCounter } from '@/lib/counterDirectory'
import { escapeHtml, getEmote } from '@/lib/emotes'
import { getNativeEmoji } from '@/lib/nativeEmoji'
import type { PostRow } from './ThreadView'

const SHOWN_REACTORS = 12
const HOVER_DELAY_MS = 250
const HIDE_DELAY_MS = 120
const LONG_PRESS_MS = 450
const LONG_PRESS_SLOP_PX = 10
const VIEWPORT_MARGIN_PX = 8
const GAP_PX = 6
const CHIP_SELECTOR = '[data-action="toggle-reaction"]'

interface Source {
  post: (uuid: string) => PostRow | undefined
  rows: () => Iterable<PostRow>
}

interface Target {
  postUuid: string
  reaction: string
}

function reactorsOf(source: Source, t: Target): string[] {
  return source.post(t.postUuid)?.reactions?.[t.reaction] ?? []
}

function emojiHTML(id: string): string {
  const emote = getEmote(id)
  return emote
    ? `<img src="${escapeHtml(emote.imgUrl)}" alt="" style="height:28px;width:auto;display:block;">`
    : `<span style="font-size:26px;line-height:1;">${escapeHtml(getNativeEmoji(id) ?? id)}</span>`
}

function reactorHTML(uuid: string): string {
  const c = lookupCounter(uuid)
  if (!c) {
    return (
      `<li style="display:flex;align-items:center;gap:7px;height:20px;">` +
      `<span style="width:16px;height:16px;border-radius:50%;background:rgb(var(--ink-rgb) / 0.12);flex-shrink:0;"></span>` +
      `<span style="width:72px;height:9px;border-radius:4px;background:rgb(var(--ink-rgb) / 0.1);"></span>` +
      `</li>`
    )
  }
  const avatar = c.avatarUrl
    ? `<img src="${escapeHtml(c.avatarUrl)}" alt="" width="16" height="16" style="border-radius:50%;flex-shrink:0;">`
    : `<span style="width:16px;height:16px;border-radius:50%;background:${escapeHtml(c.color)};flex-shrink:0;"></span>`
  return (
    `<li style="display:flex;align-items:center;gap:7px;height:20px;min-width:0;">${avatar}` +
    `<span style="color:${escapeHtml(c.color)};font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">` +
    `${escapeHtml(c.name)}</span></li>`
  )
}

function tooltipHTML(t: Target, reactors: string[]): string {
  const shown = reactors.slice(0, SHOWN_REACTORS)
  const more = reactors.length - shown.length
  return (
    `<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">${emojiHTML(t.reaction)}` +
    `<span style="font-family:var(--font-mono);font-size:11px;color:var(--muted-foreground);">:${escapeHtml(t.reaction)}:</span></div>` +
    `<ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px;">` +
    shown.map(reactorHTML).join('') +
    `</ul>` +
    (more > 0
      ? `<div style="margin-top:4px;font-size:11px;font-weight:700;color:var(--muted-foreground);">+${more.toLocaleString()}</div>`
      : '')
  )
}

function createTip(): HTMLDivElement {
  const tip = document.createElement('div')
  tip.setAttribute('role', 'tooltip')
  tip.style.cssText =
    'position:fixed;z-index:1000;pointer-events:none;display:none;max-width:220px;min-width:120px;' +
    'padding:8px 10px;border-radius:8px;font-size:12px;' +
    'background:var(--surface-raised);color:var(--foreground);' +
    'border:1px solid rgb(var(--ink-rgb) / 0.12);box-shadow:0 8px 24px rgb(var(--shadow-rgb) / 0.45);'
  document.body.appendChild(tip)
  return tip
}

function place(tip: HTMLElement, chip: Element) {
  const r = chip.getBoundingClientRect()
  const w = tip.offsetWidth
  const h = tip.offsetHeight
  const left = Math.min(
    Math.max(VIEWPORT_MARGIN_PX, r.left + r.width / 2 - w / 2),
    window.innerWidth - w - VIEWPORT_MARGIN_PX,
  )
  const above = r.top - GAP_PX - h
  const top = above >= VIEWPORT_MARGIN_PX ? above : r.bottom + GAP_PX
  tip.style.left = `${Math.round(left)}px`
  tip.style.top = `${Math.round(top)}px`
}

function chipFrom(e: Event): HTMLElement | null {
  return (e.target as Element | null)?.closest?.(CHIP_SELECTOR) as HTMLElement | null
}

function targetOf(chip: HTMLElement): Target | null {
  const postUuid = chip.dataset.uuid
  const reaction = chip.dataset.reaction
  return postUuid && reaction ? { postUuid, reaction } : null
}

export function attachReactionTooltips(list: HTMLElement, source: Source): () => void {
  const tip = createTip()
  let open: Target | null = null
  let openedByTouch = false
  let showTimer: ReturnType<typeof setTimeout> | null = null
  let hideTimer: ReturnType<typeof setTimeout> | null = null
  let press: { x: number; y: number } | null = null
  let pending: Target | null = null
  let swallowClick = false

  const clearTimers = () => {
    if (showTimer) clearTimeout(showTimer)
    if (hideTimer) clearTimeout(hideTimer)
    showTimer = null
    hideTimer = null
    pending = null
  }

  const same = (a: Target | null, b: Target | null) =>
    !!a && !!b && a.postUuid === b.postUuid && a.reaction === b.reaction

  const liveChip = (t: Target) =>
    list.querySelector(`${CHIP_SELECTOR}[data-uuid="${CSS.escape(t.postUuid)}"][data-reaction="${CSS.escape(t.reaction)}"]`)

  const render = () => {
    if (!open) return
    const chip = liveChip(open)
    const reactors = reactorsOf(source, open)
    if (!chip || reactors.length === 0) {
      hide()
      return
    }
    tip.innerHTML = tooltipHTML(open, reactors)
    place(tip, chip)
  }

  const observer = new MutationObserver(render)

  const show = (chip: HTMLElement, byTouch: boolean) => {
    const t = targetOf(chip)
    if (!t) return
    open = t
    openedByTouch = byTouch
    learnAuthors(source.rows())
    const reactors = reactorsOf(source, t)
    tip.style.display = 'block'
    render()
    observer.observe(list, { childList: true, subtree: true })
    ensureCounters(reactors.slice(0, SHOWN_REACTORS)).then(() => {
      if (open && open.postUuid === t.postUuid && open.reaction === t.reaction) render()
    })
  }

  function hide() {
    clearTimers()
    open = null
    openedByTouch = false
    tip.style.display = 'none'
    observer.disconnect()
  }

  const onPointerOver = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return
    const chip = chipFrom(e)
    if (!chip) return
    if (hideTimer) {
      clearTimeout(hideTimer)
      hideTimer = null
    }
    const t = targetOf(chip)
    if (same(open, t) || (showTimer && same(pending, t))) return
    if (showTimer) clearTimeout(showTimer)
    pending = t
    showTimer = setTimeout(() => {
      showTimer = null
      pending = null
      show(chip, false)
    }, open ? 0 : HOVER_DELAY_MS)
  }

  const onPointerOut = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || openedByTouch) return
    const chip = chipFrom(e)
    if (!chip || chip.contains(e.relatedTarget as Node | null)) return
    if (showTimer) {
      clearTimeout(showTimer)
      showTimer = null
      pending = null
    }
    if (open) hideTimer = setTimeout(hide, HIDE_DELAY_MS)
  }

  const cancelPress = () => {
    if (!press) return
    press = null
    if (showTimer) clearTimeout(showTimer)
    showTimer = null
  }

  const onPointerDown = (e: PointerEvent) => {
    swallowClick = false
    if (e.pointerType !== 'touch') return
    const chip = chipFrom(e)
    if (!chip) return
    press = { x: e.clientX, y: e.clientY }
    showTimer = setTimeout(() => {
      swallowClick = true
      show(chip, true)
    }, LONG_PRESS_MS)
  }

  const onPointerMove = (e: PointerEvent) => {
    if (!press) return
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > LONG_PRESS_SLOP_PX) cancelPress()
  }

  const onClickCapture = (e: MouseEvent) => {
    if (!swallowClick) return
    swallowClick = false
    if (!chipFrom(e)) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }

  const onContextMenu = (e: Event) => {
    if (chipFrom(e) && (press || openedByTouch)) e.preventDefault()
  }

  const onOutsideDown = (e: PointerEvent) => {
    if (openedByTouch && !chipFrom(e)) hide()
  }

  const onScroll = () => {
    if (open) render()
  }

  list.addEventListener('pointerover', onPointerOver)
  list.addEventListener('pointerout', onPointerOut)
  list.addEventListener('pointerdown', onPointerDown)
  list.addEventListener('pointermove', onPointerMove)
  list.addEventListener('pointerup', cancelPress)
  list.addEventListener('pointercancel', cancelPress)
  list.addEventListener('click', onClickCapture, true)
  list.addEventListener('contextmenu', onContextMenu)
  document.addEventListener('pointerdown', onOutsideDown, true)
  window.addEventListener('scroll', onScroll, true)

  return () => {
    hide()
    list.removeEventListener('pointerover', onPointerOver)
    list.removeEventListener('pointerout', onPointerOut)
    list.removeEventListener('pointerdown', onPointerDown)
    list.removeEventListener('pointermove', onPointerMove)
    list.removeEventListener('pointerup', cancelPress)
    list.removeEventListener('pointercancel', cancelPress)
    list.removeEventListener('click', onClickCapture, true)
    list.removeEventListener('contextmenu', onContextMenu)
    document.removeEventListener('pointerdown', onOutsideDown, true)
    window.removeEventListener('scroll', onScroll, true)
    tip.remove()
  }
}
