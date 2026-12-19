const WINDOW = 20
const STAMP_WINDOW = 50

const pings: { rtt: number; offset: number }[] = []
const stamps: number[] = []

export function noteServerClock(rtt: number, offset: number): void {
  pings.push({ rtt, offset })
  if (pings.length > WINDOW) pings.shift()
}

export function notePostStamp(serverMs: number, receivedLocalMs: number): void {
  if (!Number.isFinite(serverMs) || serverMs <= 0) return
  stamps.push(serverMs - receivedLocalMs)
  if (stamps.length > STAMP_WINDOW) stamps.shift()
}

function bestPing(): { rtt: number; offset: number } | null {
  let pick: { rtt: number; offset: number } | null = null
  for (const s of pings) if (!pick || s.rtt < pick.rtt) pick = s
  return pick
}

function postClockOffset(): number | null {
  if (stamps.length > 0) return Math.max(...stamps)
  return bestPing()?.offset ?? null
}

export function serverToLocal(serverMs: number): number | null {
  const offset = postClockOffset()
  return offset === null ? null : serverMs - offset
}

export function localToServer(localMs: number): number {
  return localMs + (postClockOffset() ?? 0)
}

export function oneWayMs(): number {
  return (bestPing()?.rtt ?? 0) / 2
}
