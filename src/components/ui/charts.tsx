import { useId, useState } from 'react'

export interface ChartPoint {
  label: string
  value: number
  /** False when this slot lies in history that has not been scanned. Drawn hollow: unknown is not zero. */
  known?: boolean
  /** Tooltip text overriding the default. */
  detail?: string
}

const W = 640
const H = 180
const PAD = { t: 12, r: 8, b: 22, l: 8 }

/** Single-series area chart. Plots only the points it is given; no interpolation of missing days. */
export function AreaChart({ points, format }: { points: ChartPoint[]; format: (v: number) => string }) {
  const gid = useId()
  const [hover, setHover] = useState<number | null>(null)
  if (points.length < 2) return null

  const values = points.map((p) => p.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || Math.max(Math.abs(max), 1)
  const lo = min - span * 0.15
  const hi = max + span * 0.15
  const x = (i: number) => PAD.l + (i / (points.length - 1)) * (W - PAD.l - PAD.r)
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b)

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  const area = `${line} L${x(points.length - 1).toFixed(1)},${H - PAD.b} L${x(0).toFixed(1)},${H - PAD.b} Z`
  const active = hover === null ? points.length - 1 : hover

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-xs text-mist-500">
        <span>{points[active]?.label}</span>
        <span className="font-display text-sm font-semibold tabular-nums text-mist-100">{format(points[active]?.value ?? 0)}</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-44 w-full touch-pan-y"
        role="img"
        aria-label="Balance history chart"
        onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const ratio = (e.clientX - rect.left) / rect.width
          setHover(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))))
        }}
      >
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#8FB4FF" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#8FB4FF" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${gid})`} />
        <path d={line} fill="none" stroke="#8FB4FF" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="rgba(255,255,255,0.15)" />}
        <circle cx={x(active)} cy={y(points[active]?.value ?? 0)} r="4" fill="#070B14" stroke="#8FB4FF" strokeWidth="2" />
        <text x={PAD.l} y={H - 5} fontSize="11" fill="#7586A8">
          {points[0]?.label}
        </text>
        <text x={W - PAD.r} y={H - 5} fontSize="11" fill="#7586A8" textAnchor="end">
          {points[points.length - 1]?.label}
        </text>
      </svg>
    </div>
  )
}

/** Minimal bar chart. Slots with `known: false` are drawn as hollow placeholders rather than zeros. */
export function BarChart({ points, caption = 'Transactions per day (UTC)' }: { points: ChartPoint[]; caption?: string }) {
  const [hover, setHover] = useState<number | null>(null)
  if (points.length === 0) return null
  const max = Math.max(...points.filter((p) => p.known !== false).map((p) => p.value), 0) || 1
  const bw = W / points.length
  const active = hover === null ? null : points[hover]
  const text = (p: ChartPoint) => p.detail ?? (p.known === false ? `${p.label}: not scanned yet` : `${p.label}: ${p.value} transactions`)

  return (
    <div>
      <div className="mb-2 min-h-5 text-xs text-mist-500" aria-live="polite">
        {active ? <span className="text-mist-100">{text(active)}</span> : <span>{caption}</span>}
      </div>
      <svg viewBox={`0 0 ${W} 120`} className="h-32 w-full" role="img" aria-label={caption} onPointerLeave={() => setHover(null)}>
        {points.map((p, i) => {
          const unknown = p.known === false
          const h = unknown ? 92 : Math.max((p.value / max) * 92, p.value > 0 ? 3 : 1)
          const pad = Math.min(bw * 0.18, 6)
          return (
            <g key={`${p.label}-${i}`} onPointerEnter={() => setHover(i)}>
              <rect x={i * bw} y={0} width={bw} height={120} fill="transparent" />
              <rect
                x={i * bw + pad}
                y={100 - h}
                width={Math.max(bw - pad * 2, 1)}
                height={h}
                rx="3"
                fill={unknown ? 'transparent' : hover === i ? '#8FB4FF' : p.value > 0 ? '#4A7DF0' : 'rgba(255,255,255,0.08)'}
                stroke={unknown ? 'rgba(255,255,255,0.14)' : 'none'}
                strokeDasharray={unknown ? '3 3' : undefined}
              />
            </g>
          )
        })}
        <text x={0} y={116} fontSize="11" fill="#7586A8">
          {points[0]?.label}
        </text>
        <text x={W} y={116} fontSize="11" fill="#7586A8" textAnchor="end">
          {points[points.length - 1]?.label}
        </text>
      </svg>
    </div>
  )
}
