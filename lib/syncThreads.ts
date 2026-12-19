import { useSyncExternalStore } from 'react'

export type SyncRule = { rotation: number; wait: number }
export type GhostCount = 1 | 2

const ODDS_EVENS: SyncRule = { rotation: 2, wait: 0 }
const BY_3: SyncRule = { rotation: 3, wait: 0 }

export const CHAT_THREAD = 'chat'
export const NO_COUNTING_THREAD = 'no_counting'

export function ghostsAllowed(validationType?: string | null, double?: boolean | null, name?: string | null): boolean {
  return name === NO_COUNTING_THREAD || ((validationType === 'parity' || validationType === 'by3') && !!double)
}

const GHOST_COUNT_KEY = 'no_counting_ghosts'
const ghostCountListeners = new Set<() => void>()

function readGhostCount(): GhostCount {
  try {
    return localStorage.getItem(GHOST_COUNT_KEY) === '2' ? 2 : 1
  } catch {
    return 1
  }
}

export function setNoCountingGhosts(count: GhostCount): void {
  try {
    localStorage.setItem(GHOST_COUNT_KEY, String(count))
  } catch {}
  for (const listener of ghostCountListeners) listener()
}

export function useNoCountingGhosts(): GhostCount {
  return useSyncExternalStore(
    listener => {
      ghostCountListeners.add(listener)
      return () => { ghostCountListeners.delete(listener) }
    },
    readGhostCount,
    () => 1,
  )
}

export function syncRule(validationType?: string | null, double?: boolean | null, name?: string | null, noCountingGhosts: GhostCount = 1): SyncRule | null {
  if (name === NO_COUNTING_THREAD) return noCountingGhosts === 2 ? BY_3 : ODDS_EVENS
  if (validationType === 'parity' && double) return ODDS_EVENS
  if (validationType === 'by3' && double) return BY_3
  return null
}
