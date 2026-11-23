const PIXEL_RATIO = 2
const PADDING = 20
const BLANK_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='
const URL_LIFETIME_MS = 60_000

export async function chartPng(node: HTMLElement): Promise<Blob> {
  const { toBlob } = await import('html-to-image')
  const background = getComputedStyle(document.body).backgroundColor
  const blob = await toBlob(node, {
    pixelRatio: PIXEL_RATIO,
    backgroundColor: background,
    imagePlaceholder: BLANK_PIXEL,
    cacheBust: false,
    style: { padding: `${PADDING}px`, margin: '0', boxSizing: 'content-box' },
    width: node.offsetWidth + PADDING * 2,
    height: node.offsetHeight + PADDING * 2,
  })
  if (!blob) throw new Error('image')
  return blob
}

export const canCopyImage = () =>
  typeof window !== 'undefined' && window.isSecureContext && !!navigator.clipboard?.write && typeof ClipboardItem !== 'undefined'

export function copyChartPng(node: HTMLElement): Promise<void> {
  return navigator.clipboard.write([new ClipboardItem({ 'image/png': chartPng(node) })])
}

export async function openChartPng(node: HTMLElement): Promise<void> {
  const tab = window.open('', '_blank')
  const blob = await chartPng(node)
  const url = URL.createObjectURL(blob)
  if (tab) tab.location.href = url
  else window.location.href = url
  setTimeout(() => URL.revokeObjectURL(url), URL_LIFETIME_MS)
}
