import type { CSSProperties, ReactNode } from 'react'

export default function MetaRow({ items, style, className }: {
  items: ReactNode[]
  style?: CSSProperties
  className?: string
}) {
  const shown = items.filter(item => item !== null && item !== undefined && item !== false && item !== '')
  return (
    <span className={className} style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: '0.8em', rowGap: 2, ...style }}>
      {shown.map((item, i) => <span key={i}>{item}</span>)}
    </span>
  )
}
