import { fieldBox } from '@/components/filters/fields'

export const selectStyle: React.CSSProperties = { ...fieldBox, height: 38, padding: '0 10px', cursor: 'pointer', width: '100%', boxSizing: 'border-box' }
export const inputStyle: React.CSSProperties = { ...fieldBox, height: 38, padding: '0 10px', boxSizing: 'border-box', width: '100%', outline: 'none' }

const CARD: React.CSSProperties = {
  background: 'rgb(var(--ink-rgb) / 0.03)', border: '1px solid rgb(var(--ink-rgb) / 0.08)', borderRadius: 12,
}
const HEADING: React.CSSProperties = {
  margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--muted-foreground)',
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ ...CARD, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h3 style={HEADING}>{title}</h3>
      {children}
    </section>
  )
}

const FIELD: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }
const FIELD_LABEL: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: 'var(--muted-foreground)' }

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={FIELD}>
      <span style={FIELD_LABEL}>{label}</span>
      {children}
    </label>
  )
}

export function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} style={FIELD}>
      <span style={FIELD_LABEL}>{label}</span>
      {children}
    </div>
  )
}

export const iconButton = (on: boolean): React.CSSProperties => ({
  display: 'inline-grid', placeItems: 'center', flex: 'none', width: 30, height: 30, borderRadius: 7, cursor: 'pointer', padding: 0,
  border: `1px solid ${on ? 'var(--primary)' : 'transparent'}`,
  background: on ? 'color-mix(in oklch, var(--primary) 16%, transparent)' : 'transparent',
  color: on ? 'var(--primary)' : 'var(--muted-foreground)',
})

export function Prefixed({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ ...fieldBox, display: 'flex', alignItems: 'center', height: 38, boxSizing: 'border-box', paddingLeft: 10, minWidth: 0 }}>
      <span style={{ flex: 'none', width: 58, fontSize: 12, fontWeight: 700, color: 'var(--muted-foreground)' }}>{label}</span>
      {children}
    </label>
  )
}

export const bareSelect: React.CSSProperties = {
  flex: 1, minWidth: 0, height: '100%', padding: '0 8px 0 0', border: 'none', outline: 'none', cursor: 'pointer',
  background: 'transparent', color: 'var(--foreground)', fontSize: fieldBox.fontSize,
}
