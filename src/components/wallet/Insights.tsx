import { Link } from 'react-router-dom'
import type { WalletAnalytics, WalletSummary } from '../../../shared/types'
import { describeError } from '@/lib/api'
import { useAnalytics } from '@/hooks/useArcData'
import { BarChart } from '../ui/charts'
import { Empty, Notice, SectionTitle, Skeleton, Stat, Unavailable } from '../ui/primitives'
import { fmtDate, fmtDay, fmtInt, fmtUnits, fmtUsdc, shortAddr } from '@/lib/format'

function windowNote(a: WalletAnalytics): string {
  const { window: w } = a
  if (w.transactionsComplete) return `Based on all ${w.transactionsAnalyzed} transactions.`
  return `Based on the most recent ${w.transactionsAnalyzed} transactions${w.oldestTransaction ? ` (back to ${fmtDate(w.oldestTransaction)})` : ''}. Older history is not included.`
}

export function Insights({ address, summary }: { address: string; summary: WalletSummary }) {
  const q = useAnalytics(address)

  return (
    <section className="surface p-5 sm:p-6" aria-labelledby="insights-title">
      <SectionTitle title="Transaction analytics" hint="Network gas is reported separately from protocol and trading fees." />
      <h2 id="insights-title" className="sr-only">
        Transaction analytics
      </h2>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total transactions" value={fmtInt(summary.counters.transactions)} sub="All time, from the explorer" />
        <Stat
          label="Token transfers"
          value={fmtInt(summary.counters.tokenTransfers)}
          sub="All time, from the explorer"
        />
        {q.isPending ? (
          <>
            <Skeleton className="h-[92px]" />
            <Skeleton className="h-[92px]" />
          </>
        ) : q.data ? (
          <>
            <Stat
              label="Gas fees paid"
              value={`${fmtUsdc(q.data.data.gas.totalFeesUsdc, 6)} USDC`}
              sub={`Last ${q.data.data.gas.paidTransactions} sent transactions only. Lifetime total: Gas fees tab.`}
            />
            <Stat
              label="Avg. transaction cost"
              value={q.data.data.gas.averageFeeUsdc === null ? <Unavailable reason="No sent transactions" /> : `${fmtUsdc(q.data.data.gas.averageFeeUsdc, 6)} USDC`}
              sub="Network gas per sent transaction"
            />
          </>
        ) : (
          <div className="col-span-2">
            <Notice tone="error" title="Gas analytics unavailable" action={<button className="btn-ghost h-9 min-h-[36px]" onClick={() => void q.refetch()}>Retry</button>}>
              {describeError(q.error)}
            </Notice>
          </div>
        )}
      </div>

      {q.data && (
        <div className="mt-5 space-y-5">
          <Notice>{windowNote(q.data.data)}</Notice>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="surface-inner p-4">
              {q.data.data.daily.length > 0 ? (
                <BarChart points={q.data.data.daily.map((d) => ({ label: fmtDay(d.date), value: d.count }))} />
              ) : (
                <Empty title="No dated activity">Activity frequency needs transaction timestamps.</Empty>
              )}
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                <div>
                  <dt className="text-mist-500">Sent</dt>
                  <dd className="mt-0.5 text-sm font-medium tabular-nums text-mist-100">{q.data.data.transactions.sent}</dd>
                </div>
                <div>
                  <dt className="text-mist-500">Received</dt>
                  <dd className="mt-0.5 text-sm font-medium tabular-nums text-mist-100">{q.data.data.transactions.received}</dd>
                </div>
                <div>
                  <dt className="text-mist-500">Failed</dt>
                  <dd className="mt-0.5 text-sm font-medium tabular-nums text-mist-100">{q.data.data.transactions.failed}</dd>
                </div>
              </dl>
            </div>

            <div className="surface-inner p-4">
              <p className="label mb-3">Token volume (analysed window)</p>
              {q.data.data.flows.length === 0 ? (
                <p className="text-sm text-mist-500">No fungible token transfers in the analysed window.</p>
              ) : (
                <ul className="divide-y divide-white/[0.05]">
                  {q.data.data.flows.slice(0, 5).map((f) => (
                    <li key={f.address} className="py-2.5 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-mist-100">{f.symbol}</span>
                        <span className="text-xs text-mist-500">{f.transfers} transfers</span>
                      </div>
                      <div className="mt-1 flex justify-between text-xs tabular-nums text-mist-300">
                        <span>In {fmtUnits(f.inRaw, f.decimals, 4, 2)}</span>
                        <span>Out {fmtUnits(f.outRaw, f.decimals, 4, 2)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="surface-inner p-4">
            <p className="label mb-3">Most-used contracts</p>
            {q.data.data.topContracts.length === 0 ? (
              <p className="text-sm text-mist-500">No outgoing contract calls in the analysed window.</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {q.data.data.topContracts.map((c) => (
                  <li key={c.address} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <Link to={`/wallet/${c.address}`} className="font-mono text-[13px] text-mist-100 hover:text-arc-400 hover:underline">
                      {c.label ?? shortAddr(c.address)}
                    </Link>
                    <span className="text-xs text-mist-500">
                      {c.topMethod ? `${c.topMethod} · ` : ''}
                      {c.calls} calls
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-mist-500">Protocols are not labelled: ArcBank only names contracts the explorer has verified.</p>
          </div>

          <div className="surface-inner p-4">
            <p className="label mb-2">Trading analytics</p>
            <div className="grid gap-3 text-sm sm:grid-cols-3">
              {['Realized PnL', 'Unrealized PnL', 'Buy and sell history'].map((name) => (
                <div key={name}>
                  <p className="text-mist-300">{name}</p>
                  <Unavailable reason="Needs trusted prices and decoded swap history, which Arc Testnet does not provide yet" />
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-mist-500">
              PnL needs reliable prices and decoded trades. Arc Testnet tokens have no market price source, so ArcBank shows nothing rather than estimating.
            </p>
          </div>
        </div>
      )}
    </section>
  )
}
