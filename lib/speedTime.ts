export function secs(ms: number) {
  const s = ms / 1000
  if (s < 60) return s.toFixed(2)
  if (s < 3600) {
    const m = Math.floor(s / 60)
    return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`
  }
  const h = Math.floor(s / 3600)
  const m = Math.floor((s - h * 3600) / 60)
  return `${h}:${String(m).padStart(2, '0')}:${(s - h * 3600 - m * 60).toFixed(0).padStart(2, '0')}`
}
