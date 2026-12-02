import { PageSkeleton, Bar, Circle } from '@/components/Skeleton'

const BLOCK: React.CSSProperties = { borderRadius: 10 }

export default function Loading() {
  return (
    <PageSkeleton maxWidth={900} padding="24px 16px">
      <div style={{ display: 'flex', alignItems: 'center', gap: 20, height: 133, boxSizing: 'border-box', padding: '0 24px', borderRadius: 14, border: '1px solid rgb(var(--ink-rgb) / 0.08)' }}>
        <Circle size={80} />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Bar w={180} h={26} />
          <Bar w={110} h={12} />
          <Bar w={240} h={12} />
        </div>
      </div>
      <div style={{ display: 'flex', gap: 24, height: 38, alignItems: 'center', margin: '20px 0 20px', borderBottom: '1px solid rgb(var(--ink-rgb) / 0.08)' }}>
        {[44, 50, 58, 34, 92, 40].map((w, i) => <Bar key={i} w={w} h={12} />)}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div style={{ display: 'flex', gap: 26, height: 86, alignItems: 'flex-start' }}>
          <Bar w={90} h={54} r={8} />
          <Bar w={240} h={54} r={8} />
        </div>
        <div style={{ height: 40, display: 'flex', alignItems: 'center' }}><Bar w="70%" h={28} r={8} /></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 28 }}>
          <Bar h={138} style={BLOCK} />
          <Bar h={138} style={BLOCK} />
        </div>
        <Bar h={189} style={BLOCK} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 6 }}>
          {[0, 1, 2, 3].map(i => <Bar key={i} h={172} style={BLOCK} />)}
        </div>
      </div>
    </PageSkeleton>
  )
}
