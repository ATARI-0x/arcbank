export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect width="32" height="32" rx="9" fill="#0F172A" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" stroke="rgba(143,180,255,0.35)" />
      <path d="M8 23 L16 7 L24 23" stroke="#8FB4FF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11.5 18h9" stroke="#8FB4FF" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark />
      <span className="font-display text-lg font-semibold tracking-tight text-mist-100">ArcBank</span>
    </span>
  )
}
