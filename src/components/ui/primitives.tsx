import { useState, type ReactNode } from 'react'
import { AlertTriangle, Check, Copy, ExternalLink, Info } from 'lucide-react'
import { clsx } from 'clsx'
import { buildAddressExplorerUrl, buildTxExplorerUrl } from '@/onchain-facts'
import { ARC_TESTNET_ID } from '@/config'
import { shortAddr } from '@/lib/format'

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('skeleton', className)} aria-hidden />
}

type NoticeTone = 'info' | 'warn' | 'error'

const toneStyles: Record<NoticeTone, string> = {
  info: 'border-arc-500/20 bg-arc-500/[0.07] text-mist-300',
  warn: 'border-warn/25 bg-warn/[0.07] text-mist-100',
  error: 'border-loss/25 bg-loss/[0.07] text-mist-100',
}

export function Notice({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: NoticeTone
  title?: string
  children?: ReactNode
  action?: ReactNode
}) {
  const Icon = tone === 'info' ? Info : AlertTriangle
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={clsx('flex items-start gap-3 rounded-xl border p-3.5 text-sm', toneStyles[tone])}>
      <Icon className={clsx('mt-0.5 h-4 w-4 shrink-0', tone === 'info' ? 'text-arc-400' : tone === 'warn' ? 'text-warn' : 'text-loss')} />
      <div className="min-w-0 flex-1 text-pretty">
        {title && <p className="font-medium text-mist-100">{title}</p>}
        {children && <div className={clsx(title && 'mt-0.5 text-mist-300')}>{children}</div>}
      </div>
      {action}
    </div>
  )
}

/** Shown wherever a figure cannot be supplied. Distinct from a real zero. */
export function Unavailable({ reason }: { reason?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-mist-500" title={reason}>
      <span className="h-1.5 w-1.5 rounded-full bg-mist-700" aria-hidden />
      Data unavailable
    </span>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'gain' | 'loss' | 'warn' | 'arc' }) {
  const tones = {
    neutral: 'bg-white/[0.06] text-mist-300',
    gain: 'bg-gain/10 text-gain',
    loss: 'bg-loss/10 text-loss',
    warn: 'bg-warn/10 text-warn',
    arc: 'bg-arc-500/10 text-arc-400',
  }
  return <span className={clsx('inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium', tones[tone])}>{children}</span>
}

export function SectionTitle({ title, hint, right }: { title: string; hint?: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 className="font-display text-lg font-semibold tracking-tight text-mist-100">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-mist-500">{hint}</p>}
      </div>
      {right}
    </div>
  )
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="surface-inner p-4">
      <p className="label">{label}</p>
      <div className="mt-1.5 font-display text-xl font-semibold tabular-nums text-mist-100">{value}</div>
      {sub && <div className="mt-1 text-xs text-mist-500">{sub}</div>}
    </div>
  )
}

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      aria-label={`${label}: ${value}`}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-mist-500 transition hover:bg-white/5 hover:text-mist-100"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        })
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-gain" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  )
}

export function ExplorerLink({ address, hash, children }: { address?: string; hash?: string; children?: ReactNode }) {
  const href = hash ? buildTxExplorerUrl(ARC_TESTNET_ID, hash) : address ? buildAddressExplorerUrl(ARC_TESTNET_ID, address) : '#'
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-arc-400 hover:underline">
      {children}
      <ExternalLink className="h-3 w-3" aria-hidden />
    </a>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-10 text-center">
      <p className="font-medium text-mist-100">{title}</p>
      {children && <p className="max-w-sm text-sm text-mist-500 text-pretty">{children}</p>}
    </div>
  )
}

export const AddressText = ({ address, label }: { address: string; label?: string | null }) => (
  <span className="font-mono text-[13px]" title={address}>
    {label ?? shortAddr(address)}
  </span>
)
