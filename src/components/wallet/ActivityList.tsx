import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, Code2, Repeat2, XCircle } from 'lucide-react'
import { clsx } from 'clsx'
import type { PartyRef, TransferItem, TxItem } from '../../../shared/types'
import { describeError } from '@/lib/api'
import { useTransactions, useTransfers } from '@/hooks/useArcData'
import { Badge, Empty, ExplorerLink, Notice, SectionTitle, Skeleton } from '../ui/primitives'
import { fmtDate, fmtUnits, fmtUsdc, shortAddr, timeAgo } from '@/lib/format'

type Filter = 'all' | 'out' | 'in' | 'contract'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'out', label: 'Sent' },
  { id: 'in', label: 'Received' },
  { id: 'contract', label: 'Contracts' },
]

function Counterparty({ party }: { party: PartyRef | null }) {
  if (!party) return <span className="text-mist-500">Contract creation</span>
  return (
    <Link to={`/wallet/${party.address}`} className="font-mono text-[13px] text-mist-300 hover:text-arc-400 hover:underline" title={party.address}>
      {party.label ?? shortAddr(party.address)}
    </Link>
  )
}

function describeTx(tx: TxItem): { label: string; Icon: typeof ArrowUpRight; tone: string } {
  if (tx.status === 'failed') return { label: 'Failed', Icon: XCircle, tone: 'text-loss' }
  if (tx.kind === 'contract_creation') return { label: 'Deployed contract', Icon: Code2, tone: 'text-arc-400' }
  if (tx.kind === 'contract_call') {
    return { label: tx.direction === 'out' ? 'Contract call' : 'Called by', Icon: Code2, tone: 'text-arc-400' }
  }
  if (tx.direction === 'self') return { label: 'Self transfer', Icon: Repeat2, tone: 'text-mist-300' }
  return tx.direction === 'out'
    ? { label: 'Sent', Icon: ArrowUpRight, tone: 'text-mist-100' }
    : { label: 'Received', Icon: ArrowDownLeft, tone: 'text-gain' }
}

function dayKey(iso: string | null) {
  return iso ? iso.slice(0, 10) : 'pending'
}

function groupByDay<T>(items: T[], ts: (i: T) => string | null): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = dayKey(ts(item))
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups.entries()]
}

const dayLabel = (key: string) => (key === 'pending' ? 'Pending' : fmtDate(`${key}T12:00:00Z`).split(',').slice(0, 2).join(','))

function LoadMore({ hasNext, loading, onClick }: { hasNext: boolean; loading: boolean; onClick: () => void }) {
  if (!hasNext) return <p className="pt-4 text-center text-xs text-mist-500">End of available history.</p>
  return (
    <button type="button" className="btn-ghost mt-4 w-full" onClick={onClick} disabled={loading}>
      {loading ? 'Loading…' : 'Load more'}
    </button>
  )
}

function ListSkeleton() {
  return (
    <div className="space-y-3" aria-busy>
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-14 w-full" />
      ))}
    </div>
  )
}

export function TransactionList({ address }: { address: string }) {
  const q = useTransactions(address)
  const [filter, setFilter] = useState<Filter>('all')
  const all = useMemo(() => q.data?.pages.flatMap((p) => p.data.items) ?? [], [q.data])
  const items = all.filter((tx) => (filter === 'all' ? true : filter === 'contract' ? tx.kind !== 'transfer' : tx.direction === filter))
  const groups = groupByDay(items, (t) => t.timestamp)

  return (
    <section className="surface p-5 sm:p-6">
      <SectionTitle
        title="Transaction history"
        hint="Newest first. Gas fees shown are network fees only, separate from protocol or trading fees."
        right={
          <div className="flex gap-1 rounded-xl bg-ink-900/80 p-1" role="tablist" aria-label="Filter transactions">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={clsx(
                  'min-h-[36px] rounded-lg px-3 text-xs font-medium transition',
                  filter === f.id ? 'bg-white/10 text-mist-100' : 'text-mist-500 hover:text-mist-300',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        }
      />
      {q.isPending ? (
        <ListSkeleton />
      ) : q.isError ? (
        <Notice tone="error" title="Transaction history unavailable" action={<button className="btn-ghost h-9 min-h-[36px]" onClick={() => void q.refetch()}>Retry</button>}>
          {describeError(q.error)}
        </Notice>
      ) : all.length === 0 ? (
        <Empty title="No transactions">This address has no transactions on Arc Testnet.</Empty>
      ) : (
        <>
          {items.length === 0 && (
            <Empty title="No matches in the loaded history">Load more to search older transactions.</Empty>
          )}
          {groups.map(([day, txs]) => (
            <div key={day} className="mb-2">
              <p className="label py-2">{dayLabel(day)}</p>
              <ul className="divide-y divide-white/[0.05]">
                {txs.map((tx) => {
                  const { label, Icon, tone } = describeTx(tx)
                  const other = tx.direction === 'out' ? tx.to : tx.from
                  const incoming = tx.direction === 'in'
                  const hasValue = tx.valueUsdc !== '0'
                  return (
                    <li key={tx.hash} className="flex items-center gap-3 py-3">
                      <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.05]', tone)}>
                        <Icon className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-mist-100">
                          {label}
                          {tx.method && <Badge>{tx.method.length > 18 ? `${tx.method.slice(0, 16)}…` : tx.method}</Badge>}
                          {tx.status === 'pending' && <Badge tone="warn">Pending</Badge>}
                        </p>
                        <p className="truncate text-xs text-mist-500">
                          {tx.direction === 'out' ? 'To ' : 'From '}
                          <Counterparty party={other} /> · <span title={fmtDate(tx.timestamp)}>{timeAgo(tx.timestamp)}</span>
                        </p>
                      </div>
                      <div className="text-right">
                        <p className={clsx('text-sm font-medium tabular-nums', !hasValue ? 'text-mist-500' : incoming ? 'text-gain' : 'text-mist-100')}>
                          {hasValue ? `${incoming ? '+' : tx.direction === 'out' ? '-' : ''}${fmtUsdc(tx.valueUsdc, 6)} USDC` : '0 USDC'}
                        </p>
                        <p className="text-xs text-mist-500">
                          {tx.feeUsdc !== null && tx.direction === 'out' ? `Gas ${fmtUsdc(tx.feeUsdc, 6)} · ` : ''}
                          <ExplorerLink hash={tx.hash}>{tx.hash.slice(0, 8)}</ExplorerLink>
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
          <LoadMore hasNext={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />
        </>
      )}
    </section>
  )
}

function transferTitle(t: TransferItem) {
  if (t.tokenId !== null) return `${t.token.symbol} #${t.tokenId.length > 10 ? `${t.tokenId.slice(0, 8)}…` : t.tokenId}`
  return t.amount === null ? t.token.symbol : `${fmtUnits(t.amount, t.token.decimals, 4, 2)} ${t.token.symbol}`
}

export function TransferList({ address }: { address: string }) {
  const q = useTransfers(address)
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.data.items) ?? [], [q.data])
  const groups = groupByDay(items, (t) => t.timestamp)

  return (
    <section className="surface p-5 sm:p-6">
      <SectionTitle title="Incoming and outgoing transfers" hint="Token movements involving this address, newest first." />
      {q.isPending ? (
        <ListSkeleton />
      ) : q.isError ? (
        <Notice tone="error" title="Transfers unavailable" action={<button className="btn-ghost h-9 min-h-[36px]" onClick={() => void q.refetch()}>Retry</button>}>
          {describeError(q.error)}
        </Notice>
      ) : items.length === 0 ? (
        <Empty title="No token transfers">No ERC-20 or NFT transfers were found for this address.</Empty>
      ) : (
        <>
          {groups.map(([day, rows]) => (
            <div key={day} className="mb-2">
              <p className="label py-2">{dayLabel(day)}</p>
              <ul className="divide-y divide-white/[0.05]">
                {rows.map((t) => {
                  const incoming = t.direction === 'in'
                  const other = incoming ? t.from : t.to
                  return (
                    <li key={`${t.txHash}-${t.logIndex}`} className="flex items-center gap-3 py-3">
                      <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.05]', incoming ? 'text-gain' : 'text-mist-100')}>
                        {incoming ? <ArrowDownLeft className="h-4 w-4" aria-hidden /> : <ArrowUpRight className="h-4 w-4" aria-hidden />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-mist-100">{incoming ? 'Received' : t.direction === 'self' ? 'Self transfer' : 'Sent'}</p>
                        <p className="truncate text-xs text-mist-500">
                          {incoming ? 'From ' : 'To '}
                          <Counterparty party={other} /> · {timeAgo(t.timestamp)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className={clsx('text-sm font-medium tabular-nums', incoming ? 'text-gain' : 'text-mist-100')}>
                          {incoming ? '+' : t.direction === 'out' ? '-' : ''}
                          {transferTitle(t)}
                        </p>
                        <p className="text-xs text-mist-500">
                          <ExplorerLink hash={t.txHash}>{t.txHash.slice(0, 8)}</ExplorerLink>
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
          <LoadMore hasNext={q.hasNextPage} loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />
        </>
      )}
    </section>
  )
}
