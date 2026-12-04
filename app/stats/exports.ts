import { entityText } from './QueryCharts'
import { counterMap, dimLabel, formatKey, formatValue, isDuration, isEntity, isPerson, isTimeline, nounFor, type Dim, type QueryResult, type QueryThread } from './shape'
import type { CounterInfo } from '@/lib/counterUtils'

const DISCORD_LIMIT = 2000
const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export type ExportFormat = 'csv' | 'tsv' | 'json' | 'reddit' | 'discord' | 'link'

interface Table {
  head: string[]
  rows: string[][]
  values: number[]
  show: (v: number) => string
}

function machineKey(d: Dim, key: string): string {
  if (isTimeline(d) || d === 'range') return key
  if (d === 'weekday') return WEEKDAY_NAMES[Number(key) - 1] ?? key
  if (d === 'hourOfDay') return `${key.padStart(2, '0')}:00`
  return key
}

function exportName(d: Dim, key: string, counters: Map<string, CounterInfo>, threads: Map<string, QueryThread>): string {
  if (d === 'pair') return key.split('|').map(k => exportName('counter', k, counters, threads)).join(' & ')
  if (isPerson(d)) return counters.get(key)?.username ?? key.slice(0, 8)
  return entityText(d, key, counters, threads)
}

function table(result: QueryResult, threads: Map<string, QueryThread>, human: boolean): Table {
  const counters = counterMap(result)
  const dims = result.groupBy
  const text = (d: Dim, key: string) => {
    if (isEntity(d)) return exportName(d, key, counters, threads)
    return human ? formatKey(d, key, result.placeEndings) : machineKey(d, key)
  }
  return {
    head: [...dims.map(dimLabel), isDuration(result.measure) && !human ? 'Milliseconds' : capitalise(nounFor(result.measure, 2))],
    rows: result.rows.map(r => dims.map((d, j) => text(d, String(r[j])))),
    values: result.rows.map(r => Number(r[dims.length])),
    show: v => formatValue(result.measure, v),
  }
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function delimited(t: Table, sep: string, quote: (cell: string) => string): string {
  return [t.head, ...t.rows.map((r, i) => [...r, String(t.values[i])])].map(l => l.map(quote).join(sep)).join('\n')
}

const csvQuote = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)
const tsvQuote = (cell: string) => cell.replace(/[\t\n]/g, ' ')
const mdQuote = (cell: string) => cell.replace(/\|/g, '\|')

function reddit(t: Table): string {
  const line = (cells: string[]) => `| ${cells.map(mdQuote).join(' | ')} |`
  const align = [...t.head.slice(0, -1).map(() => ':--'), '--:']
  return [line(t.head), `|${align.join('|')}|`, ...t.rows.map((r, i) => line([...r, t.show(t.values[i])]))].join('\n')
}

function discord(t: Table): string {
  const lines = [t.head, ...t.rows.map((r, i) => [...r, t.show(t.values[i])])]
  const widths = t.head.map((_, c) => Math.max(...lines.map(l => l[c].length)))
  const pad = (l: string[]) => l.map((cell, c) => (c === l.length - 1 ? cell.padStart(widths[c]) : cell.padEnd(widths[c]))).join('  ')
  const out = [pad(lines[0]), widths.map(w => '─'.repeat(w)).join('  ')]
  let used = out.join('\n').length + 8
  for (const l of lines.slice(1)) {
    const row = pad(l)
    if (used + row.length + 1 > DISCORD_LIMIT) break
    out.push(row)
    used += row.length + 1
  }
  return `\`\`\`\n${out.join('\n')}\n\`\`\``
}

function json(result: QueryResult, t: Table): string {
  const keys = result.groupBy
  return JSON.stringify(
    result.rows.map((r, i) => {
      const o: Record<string, string | number> = {}
      keys.forEach((d, j) => {
        o[d] = t.rows[i][j]
        if (isEntity(d)) o[`${d}Id`] = String(r[j])
      })
      o[result.measure] = t.values[i]
      return o
    }),
    null,
    2,
  )
}

export function exportText(format: Exclude<ExportFormat, 'link'>, result: QueryResult, threads: Map<string, QueryThread>): string {
  if (format === 'reddit') return reddit(table(result, threads, true))
  if (format === 'discord') return discord(table(result, threads, true))
  const t = table(result, threads, false)
  if (format === 'csv') return delimited(t, ',', csvQuote)
  if (format === 'tsv') return delimited(t, '\t', tsvQuote)
  return json(result, t)
}

export function exportFileName(result: QueryResult, ext: string): string {
  return `counting-gg-${result.measure}-${result.groupBy.join('-') || 'total'}.${ext}`
}
