import { ExternalLink } from 'lucide-react'
import type { ApiMeta, WalletSummary } from '../../../shared/types'
import { Badge, CopyButton, Notice } from '../ui/primitives'
import { buildAddressExplorerUrl } from '@/onchain-facts'
import { ARC_TESTNET_ID } from '@/config'
import { timeAgo } from '@/lib/format'

export function WalletHeader({
  summary,
  meta,
  title,
  badge,
}: {
  summary: WalletSummary
  meta: ApiMeta
  title?: string
  badge?: string
}) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-mist-100 sm:text-3xl">
          {title ?? summary.label ?? (summary.isContract ? 'Contract' : 'Wallet')}
        </h1>
        {badge && <Badge tone="arc">{badge}</Badge>}
        <Badge>{summary.isContract ? (summary.isVerifiedContract ? 'Verified contract' : 'Contract') : 'Wallet'}</Badge>
        <Badge tone="warn">Arc Testnet</Badge>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1 text-sm text-mist-300">
        <span className="break-all font-mono text-[13px]">{summary.address}</span>
        <CopyButton value={summary.address} label="Copy address" />
        <a
          href={buildAddressExplorerUrl(ARC_TESTNET_ID, summary.address)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="View on Arc Testnet explorer"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-mist-500 transition hover:bg-white/5 hover:text-mist-100"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
        <span className="ml-1 text-xs text-mist-500">Updated {timeAgo(new Date(meta.fetchedAt).toISOString())}</span>
      </div>

      {meta.degraded && (
        <div className="mt-4">
          <Notice tone="warn" title="Showing a reduced view">
            The explorer is not responding, so ArcBank is reading directly from the Arc Testnet RPC. Unavailable right now:{' '}
            {meta.unavailable.join(', ')}.
          </Notice>
        </div>
      )}
      {!meta.degraded && meta.unavailable.length > 0 && (
        <div className="mt-4">
          <Notice tone="warn" title="Some data could not be loaded">
            {meta.unavailable.join(', ')}.
          </Notice>
        </div>
      )}
    </div>
  )
}
