export interface FinderThread {
  uuid: string
  name: string
  title: string
  validationType?: string
}

export interface FinderCounter {
  uuid: string
  username: string
  name: string
  discordId: string
  avatar: string
  color: string
  emoji?: string
}

export const PANEL = {
  background: 'rgb(var(--ink-rgb) / 0.025)',
  border: '1px solid rgb(var(--ink-rgb) / 0.08)',
  borderRadius: 10,
  padding: 16,
} as const
