import { useSyncExternalStore } from 'react'

type Rgb = [number, number, number]

const TEXT_CONTRAST = 1.25
const FILL_CONTRAST = 1.25
const LINE_CONTRAST = 1.25

export function parseColor(input: string | null | undefined): Rgb | null {
  if (!input) return null
  const s = input.trim()
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1]
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as Rgb
  }
  const rgb = s.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i)
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null
}

function channel(v: number): number {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const isDark = (bg: Rgb) => luminance(bg) < 0.5

function low(color: string | null | undefined, bg: Rgb, min: number): boolean {
  const c = parseColor(color)
  return !!c && contrast(c, bg) < min
}

export function textHalo(color: string | null | undefined, bg: Rgb): string | undefined {
  if (!low(color, bg, TEXT_CONTRAST)) return undefined
  return outline(isDark(bg) ? 'rgb(255 255 255 / 0.6)' : 'rgb(0 0 0 / 0.42)')
}

const OUTLINE_STEPS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]

function outline(c: string): string {
  return OUTLINE_STEPS.map(([x, y]) => `${x * 0.75}px ${y * 0.75}px 1.5px ${c}`).join(', ')
}

export function fillOutline(color: string | null | undefined, bg: Rgb): string | undefined {
  if (!low(color, bg, FILL_CONTRAST)) return undefined
  return `inset 0 0 0 1px ${isDark(bg) ? 'rgb(255 255 255 / 0.5)' : 'rgb(0 0 0 / 0.4)'}`
}

export function lineCasing(color: string | null | undefined, bg: Rgb): string | undefined {
  if (!low(color, bg, LINE_CONTRAST)) return undefined
  return isDark(bg) ? 'rgb(255 255 255 / 0.3)' : 'rgb(0 0 0 / 0.16)'
}

export function subscribeTheme(onChange: () => void): () => void {
  if (typeof document === 'undefined') return () => {}
  const mo = new MutationObserver(onChange)
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
  return () => mo.disconnect()
}

export function themeKey(): string {
  return typeof document === 'undefined' ? 'dark' : document.documentElement.getAttribute('data-theme') ?? 'dark'
}

const LIGHT_PAGE: Rgb = [252, 252, 253]
const DARK_PAGE: Rgb = [14, 18, 24]

export function pageBackground(): Rgb {
  return themeKey() === 'light' ? LIGHT_PAGE : DARK_PAGE
}

export function useThemeBackground(): Rgb {
  const theme = useSyncExternalStore(subscribeTheme, themeKey, () => 'dark')
  return theme === 'light' ? LIGHT_PAGE : DARK_PAGE
}
