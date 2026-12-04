const OLD_TABS: Record<string, Record<string, string>> = {
  leaderboard: {},
  graphs: { by: 'day', split: 'counter', cum: '1' },
  accolades: { pat: 'get' },
  daily_counts: { m: 'bestDay' },
  speed: { m: 'getSpeed' },
  accuracy: { m: 'accuracy' },
  time: { m: 'seconds' },
  robs: { m: 'robs' },
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

export function legacySearch(params: Record<string, string | string[] | undefined>): string | null {
  const one = (k: string) => (typeof params[k] === 'string' ? params[k] : '')
  const tab = one('tab')
  const thread = one('thread')
  const isOld = (tab in OLD_TABS || !!thread) && !one('m') && !one('t') && !one('by')
  if (!isOld) return null
  const next = new URLSearchParams(OLD_TABS[tab] ?? {})
  if (thread && thread !== 'all') next.set('t', thread)
  const start = one('start')
  const end = one('end')
  if (DATE.test(start)) next.set('from', start)
  if (DATE.test(end)) next.set('to', end)
  return next.toString()
}
