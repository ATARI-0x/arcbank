import { useNetwork } from '@/hooks/useArcData'
import { describeError } from '@/lib/api'
import { Notice, SectionTitle, Skeleton, Stat, Unavailable } from './ui/primitives'
import { fmtCompact, fmtInt, timeAgo } from '@/lib/format'

export function NetworkStatus() {
  const q = useNetwork()

  return (
    <section aria-labelledby="eco-title">
      <SectionTitle
        title="Arc Testnet activity"
        hint={q.data ? `Live from the Arc Testnet explorer. Updated ${timeAgo(new Date(q.data.meta.fetchedAt).toISOString())}.` : 'Live from the Arc Testnet explorer.'}
      />
      <h2 id="eco-title" className="sr-only">
        Arc Testnet activity
      </h2>
      {q.isPending ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-busy>
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : q.isError ? (
        <Notice tone="error" title="Network activity unavailable" action={<button className="btn-ghost h-9 min-h-[36px]" onClick={() => void q.refetch()}>Retry</button>}>
          {describeError(q.error)}
        </Notice>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Latest block" value={q.data.data.blockNumber === null ? <Unavailable /> : fmtInt(q.data.data.blockNumber)} sub={q.data.data.stats?.avgBlockTimeMs ? `${q.data.data.stats.avgBlockTimeMs} ms avg block time` : undefined} />
            <Stat label="Transactions today" value={fmtCompact(q.data.data.stats?.transactionsToday)} sub={`${fmtCompact(q.data.data.stats?.totalTransactions)} all time`} />
            <Stat label="Addresses" value={fmtCompact(q.data.data.stats?.totalAddresses)} sub="Total seen on testnet" />
            <Stat
              label="Gas price"
              value={q.data.data.stats?.gasPricesGwei ? `${q.data.data.stats.gasPricesGwei.average.toFixed(1)} Gwei` : <Unavailable />}
              sub={q.data.data.stats?.utilizationPct != null ? `${q.data.data.stats.utilizationPct.toFixed(2)}% network utilization` : undefined}
            />
          </div>

          {q.data.data.latestBlocks && (
            <div className="surface-inner p-4">
              <p className="label mb-2">Latest blocks</p>
              <ul className="divide-y divide-white/[0.05] text-sm">
                {q.data.data.latestBlocks.map((b) => (
                  <li key={b.height} className="flex items-center justify-between py-2">
                    <span className="font-mono text-[13px] tabular-nums text-mist-100">#{fmtInt(b.height)}</span>
                    <span className="text-xs text-mist-500">
                      {b.txCount} {b.txCount === 1 ? 'transaction' : 'transactions'} · {timeAgo(b.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
