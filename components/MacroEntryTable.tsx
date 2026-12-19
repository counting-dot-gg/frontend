import { triggerLabel } from '@/lib/macroUtils'

export type MacroEntryRow = {
  id: number
  triggerKey: string
  macroType: string
  payloadJson: Record<string, unknown> | null
}

function describePayload(macroType: string, payload: Record<string, unknown> | null): string {
  if (!payload) return macroType
  const { action, repeat, text, value, char, comboId } = payload
  const parts: string[] = []
  if (typeof action === 'string') parts.push(action)
  if (typeof comboId === 'string') parts.push(comboId)
  if (typeof char === 'string') parts.push(JSON.stringify(char))
  if (typeof text === 'string') parts.push(JSON.stringify(text))
  if (typeof value === 'string' || typeof value === 'number') parts.push(String(value))
  if (parts.length === 0) return Object.keys(payload).length ? JSON.stringify(payload) : ''
  if (typeof repeat === 'number' && repeat > 1) parts.push(`×${repeat}`)
  return parts.join(' ')
}

export default function MacroEntryTable({ entries }: { entries: MacroEntryRow[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="px-3 py-2 font-semibold">Key</th>
            <th className="px-3 py-2 font-semibold">Type</th>
            <th className="px-3 py-2 font-semibold">Action</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(e => (
            <tr key={e.id} className="border-b border-border/60 last:border-b-0">
              <td className="px-3 py-2">
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
                  {e.triggerKey === ' ' ? 'Space' : triggerLabel(e.triggerKey)}
                </kbd>
              </td>
              <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{e.macroType}</td>
              <td className="px-3 py-2 font-mono text-xs">{describePayload(e.macroType, e.payloadJson)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
