import { useSearchParams } from 'react-router-dom'
import { clsx } from 'clsx'
import { describeError, ApiError } from '@/lib/api'
import { useWalletSummary } from '@/hooks/useArcData'
import { Notice, Skeleton } from '../ui/primitives'
import { WalletHeader } from './WalletHeader'
import { PortfolioCard } from './PortfolioCard'
import { TokenTable } from './TokenTable'
import { Insights } from './Insights'
import { TransactionList, TransferList } from './ActivityList'
import { GasFees } from './GasFees'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Transactions' },
  { id: 'transfers', label: 'Transfers' },
  { id: 'gas', label: 'Gas fees' },
] as const

type TabId = (typeof TABS)[number]['id']

function LoadingState() {
  return (
    <div className="space-y-6" aria-busy aria-label="Loading wallet">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <Skeleton className="h-72 w-full rounded-2xl" />
      <Skeleton className="h-56 w-full rounded-2xl" />
    </div>
  )
}

export function WalletView({ address, title, badge }: { address: string; title?: string; badge?: string }) {
  const [params, setParams] = useSearchParams()
  const tab: TabId = TABS.find((t) => t.id === params.get('tab'))?.id ?? 'overview'
  const q = useWalletSummary(address)

  if (q.isPending) return <LoadingState />

  if (q.isError) {
    const invalid = q.error instanceof ApiError && q.error.code === 'invalid_address'
    return (
      <Notice
        tone="error"
        title={invalid ? 'Invalid address' : 'Could not load this wallet'}
        action={
          invalid ? undefined : (
            <button type="button" className="btn-ghost h-9 min-h-[36px]" onClick={() => void q.refetch()}>
              Retry
            </button>
          )
        }
      >
        {describeError(q.error)}
      </Notice>
    )
  }

  const { data: summary, meta } = q.data

  return (
    <div className="space-y-6">
      <WalletHeader summary={summary} meta={meta} title={title} badge={badge} />

      {summary.neverSeen && (
        <Notice title="No activity found">
          The explorer has no transactions, tokens or balance for this address on Arc Testnet. That is a real zero, not missing data.
        </Notice>
      )}

      <div className="flex gap-1 rounded-xl bg-ink-900/80 p-1 sm:w-fit" role="tablist" aria-label="Wallet sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams(t.id === 'overview' ? {} : { tab: t.id }, { replace: true })}
            className={clsx(
              'min-h-[40px] flex-1 rounded-lg px-4 text-sm font-medium transition sm:flex-none',
              tab === t.id ? 'bg-white/10 text-mist-100' : 'text-mist-500 hover:text-mist-300',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <PortfolioCard summary={summary} />
          <TokenTable summary={summary} />
          <Insights address={summary.address} summary={summary} />
          <Notice title="DeFi positions and NFTs">
            DeFi and NFT analytics arrive in Phase 2. ArcBank only shows protocols once they are verified to work on Arc Testnet, so nothing is listed
            yet.
          </Notice>
        </div>
      )}
      {tab === 'activity' && <TransactionList address={summary.address} />}
      {tab === 'transfers' && <TransferList address={summary.address} />}
      {tab === 'gas' && <GasFees address={summary.address} />}
    </div>
  )
}
