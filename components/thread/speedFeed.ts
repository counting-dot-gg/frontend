export interface SplitEntry {
  number: string
  split: number
  replay?: string
  validCountNumber?: number | null
  startValidCountNumber?: number | null
  counters?: string[]
  at?: number
}

export interface Run {
  number: string
  ms: number
  counts: number
  replay?: string
  end?: number | null
  counters: string[]
  at?: number
  prev: number | null
}

export interface GetGroup {
  head: Run | null
  splits: Run[]
}

const GET_SUFFIX = / \((K|Get)\)$/

export function isGet(e: SplitEntry) {
  return GET_SUFFIX.test(e.number)
}

export function bareNumber(e: SplitEntry) {
  return e.number.replace(GET_SUFFIX, '')
}

function toRun(e: SplitEntry, counts: number, prev: number | null): Run {
  return {
    number: bareNumber(e),
    ms: e.split,
    counts,
    replay: e.replay,
    end: e.validCountNumber,
    counters: e.counters ?? [],
    at: e.at,
    prev,
  }
}

export function groupByGet(entries: SplitEntry[], countsPerSplit: number, splitsPerGet: number): GetGroup[] {
  const splits = entries.filter(e => !isGet(e))
  const gets = entries.filter(isGet)
  const prevSplit = new Map(splits.map((e, i) => [e, splits[i + 1]?.split ?? null]))
  const prevGet = new Map(gets.map((e, i) => [e, gets[i + 1]?.split ?? null]))
  const groups: GetGroup[] = [{ head: null, splits: [] }]
  for (const e of entries) {
    if (isGet(e)) groups.push({ head: toRun(e, countsPerSplit * splitsPerGet, prevGet.get(e) ?? null), splits: [] })
    else groups[groups.length - 1].splits.push(toRun(e, countsPerSplit, prevSplit.get(e) ?? null))
  }
  return groups
}

export function lastFinished(entries: SplitEntry[]) {
  return entries.find(e => !isGet(e) && e.validCountNumber != null && e.at != null) ?? null
}
