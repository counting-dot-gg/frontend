import type { GhostPostInfo } from './ghosts'
import { TIMING_KEYS } from './ghostConfig'

const escape = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const ms = (v: number | null) => (v === null ? '' : `${v}ms`)

function line(pairs: [string, string][], muted = false): string {
  const items = pairs
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `<span style="white-space:nowrap;"><span style="color:var(--thread-muted);">${escape(k)}</span> ${escape(v)}</span>`)
    .join('')
  return `<div style="display:flex;flex-wrap:wrap;column-gap:14px;row-gap:2px;${muted ? 'opacity:0.75;' : ''}">${items}</div>`
}

export function ghostInfoHtml(info: GhostPostInfo): string {
  const post: [string, string][] = [
    ['kind', info.kind],
    ['number', info.number === info.expectedNumber ? String(info.number) : `${info.number} (next ${info.expectedNumber})`],
    ['self', ms(info.selfMs)],
    ['cycle', ms(info.cycleMs)],
    ['beat vs you', ms(info.beatVsYouMs)],
    ['jitter', ms(info.jitterMs)],
    ['carry', info.carryMs ? ms(info.carryMs) : ''],
    ['recovery', info.recoveryMs ? ms(info.recoveryMs) : ''],
    ['transition', info.bumpMs ? ms(Math.round(info.bumpMs)) : ''],
    ['strikes', info.strikes ? String(info.strikes) : ''],
  ]
  const settings: [string, string][] = [
    ['mode', info.settings.mode],
    ...TIMING_KEYS.map(k => [k, String(info.settings[k])] as [string, string]),
  ]
  return (
    `<div style="font-family:var(--font-mono);font-size:11px;color:var(--thread-ink);padding:4px 10px 6px 40px;display:flex;flex-direction:column;gap:3px;">` +
    line(post) +
    `<div style="display:flex;flex-direction:column;color:var(--thread-muted);">${info.trace.map(t => `<span>${escape(t)}</span>`).join('')}</div>` +
    line(settings, true) +
    `</div>`
  )
}
