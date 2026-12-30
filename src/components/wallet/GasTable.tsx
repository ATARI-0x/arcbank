import { useMemo } from 'react'
import { clsx } from 'clsx'
import { describeError } from '@/lib/api'
import { useGasRows } from '@/hooks/useArcData'
import { Badge, Empty, ExplorerLink, Notice, Skeleton } from '../ui/primitives'
import { fmtDate, fmtInt, fmtUnits, fmtUsdc } from '@/lib/format'

const COLS = 'md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.1fr)] md:gap-4'

export function GasTable({ address, live }: { address: string; live: boolean }) {
  const q = useGasRows(address, live)
  const rows = useMemo(() => q.data?.pages.flatMap((p) => p.data.items) ?? [], [q.data])

  if (q.isPending) {
    return (
      <div className="space-y-2" aria-busy>
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    )
  }
  if (q.isError) {
    return (
      <Notice tone="error" title="Fee breakdown unavailable" action={<button className="btn-ghost h-9 min-h-[36px]" onClick={() => void q.refetch()}>Retry</button>}>
        {describeError(q.error)}
      </Notice>
    )
  }
  if (rows.length === 0) {
    return <Empty title={live ? 'No sent transactions found yet' : 'No sent transactions'}>{live ? 'The scan is still running.' : 'This wallet has never sent a transaction on Arc Testnet, so it has paid no gas.'}</Empty>
  }

  return (
    <div>
      <div className={clsx('label hidden border-b border-white/[0.06] pb-2', COLS)} role="row">
        <span>Transaction</span>
        <span>Date and time (UTC)</span>
        <span>Status</span>
        <span className="text-right">Gas used</span>
        <span className="text-right">Effective price</span>
        <span className="text-right">Fee paid</span>
      </div>
      <ul className="divide-y divide-white/[0.05]">
        {rows.map((r) => (
          <li key={r.hash} className={clsx('grid grid-cols-2 gap-x-4 gap-y-1 py-3 text-sm', COLS, 'md:items-center md:py-2.5')}>
            <span className="font-mono text-[13px]">
              <ExplorerLink hash={r.hash}>{`${r.hash.slice(0, 10)}…${r.hash.slice(-6)}`}</ExplorerLink>
            </span>
            <span className="text-right text-xs text-mist-300 md:text-left md:text-sm" title={r.timestamp ?? undefined}>
              {fmtDate(r.timestamp, true)}
            </span>
            <span>
              {r.status === 'success' ? <Badge tone="gain">Success</Badge> : r.status === 'failed' ? <Badge tone="loss">Failed</Badge> : <Badge tone="warn">Receipt unavailable</Badge>}
            </span>
            <span className="text-right tabular-nums text-mist-300">
              <span className="mr-2 text-[11px] text-mist-500 md:hidden">Gas used</span>
              {r.gasUsed === null ? '—' : fmtInt(Number(r.gasUsed))}
            </span>
            <span className="text-right tabular-nums text-mist-300">
              <span className="mr-2 text-[11px] text-mist-500 md:hidden">Price</span>
              {r.effectiveGasPrice === null ? '—' : `${fmtUnits(r.effectiveGasPrice, 9, 2, 2)} Gwei`}
            </span>
            <span className="text-right font-medium tabular-nums text-mist-100" title={r.feeExact ? `${r.feeExact} USDC (exact)` : undefined}>
              {r.feeUsdc === null ? <span className="font-normal text-mist-500">Not counted</span> : `${fmtUsdc(r.feeUsdc, 6)} USDC`}
            </span>
          </li>
        ))}
      </ul>
      {q.hasNextPage ? (
        <button type="button" className="btn-ghost mt-4 w-full" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>
          {q.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      ) : (
        <p className="pt-4 text-center text-xs text-mist-500">
          {live ? 'Showing everything found so far. Older transactions appear as the scan continues.' : 'End of sent transactions.'}
        </p>
      )}
    </div>
  )
}
