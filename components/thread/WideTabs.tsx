export default function WideTabs<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" style={{ display: 'flex', borderBottom: '1px solid var(--thread-line)' }}>
      {options.map(o => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            style={{
              flex: 1, padding: '5px 0', marginBottom: -1, background: 'none', border: 'none', cursor: 'pointer', font: 'inherit', fontSize: 13,
              fontWeight: on ? 700 : 500,
              color: on ? 'var(--thread-accent)' : 'var(--thread-ink)',
              borderBottom: `2px solid ${on ? 'var(--thread-accent)' : 'transparent'}`,
            }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
