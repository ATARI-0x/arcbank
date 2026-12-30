import { useMemo, useState } from 'react'
import { clsx } from 'clsx'
import { CheckCircle2, LoaderCircle } from 'lucide-react'
import type { GasBucket, GasRange, GasSummary, GasWindowTotal } from '../../../shared/types'
import { describeError } from '@/lib/api'
import { useGasSummary } from '@/hooks/useArcData'
import { BarChart } from '../ui/charts'
import { Badge, Notice, SectionTitle, Skeleton, Unavailable } from '../ui/primitives'
import { GasTable } from './GasTable'
import { fmtDate, fmtInt, fmtUsdc } from '@/lib/format'
import { Amount } from '@/onchain-money'
import { USDC_DECIMALS } from '@/onchain-facts'

const RANGES: { id: GasRange; label: string; caption: string }[] = [
  { id: '24h', label: '24H', caption: 'Gas fees per hour, last 24 hours' },
  { id: '7d', label: '7D', caption: 'Gas fees per day, last 7 days' },
  { id: '30d', label: '30D', caption: 'Gas fees per day, last 30 days' },
  { id: 'all', label: 'All time', caption: 'Gas fees over the wallet lifetime' },
]

const usdc = (raw: string) => `${fmtUsdc(raw, 6)} USDC`

function bucketLabel(b: GasBucket, range: GasRange, span: number): string {
  const d = new Date(b.start)
  if (range === '24h' || (range === 'all' && span <= 3_600_000)) {
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
  }
  if (range === 'all' && span > 40 * 86_400_000) {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit', timeZone: 'UTC' })
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function WindowStat({ label, total, hero = false }: { label: string; total: GasWindowTotal; hero?: boolean }) {
  return (
    <div className={clsx('surface-inner p-4', hero && 'col-span-2 lg:col-span-1')}>
      <div className="flex items-center justify-between gap-2">
        <p className="label">{label}</p>
        {!total.complete && <Badge tone="warn">Partial</Badge>}
      </div>
      <p className={clsx('mt-1.5 font-display font-semibold tabular-nums text-mist-100', hero ? 'text-2xl' : 'text-xl')}>{usdc(total.usdc)}</p>
      <p className="mt-1 text-xs text-mist-500">
        {fmtInt(total.transactions)} {total.transactions === 1 ? 'transaction' : 'transactions'}
      </p>
    </div>
  )
}

function ScanBanner({ summary }: { summary: GasSummary }) {
  const { scan } = summary
  if (scan.complete) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-gain/20 bg-gain/[0.06] px-3.5 py-2.5 text-sm text-mist-300">
        <CheckCircle2 className="h-4 w-4 text-gain" aria-hidden />
        <span className="font-medium text-mist-100">Complete history</span>
        <span>
          {scan.transactionsFound === 0
            ? 'This wallet has sent no transactions.'
            : `All ${fmtInt(scan.transactionsFound)} sent transactions from ${fmtDate(scan.oldestFound, true)} to now, each with a receipt.`}
        </span>
      </div>
    )
  }
  if (scan.state === 'scanning' || scan.state === 'queued') {
    return (
      <Notice
        tone="warn"
        title={scan.state === 'queued' ? 'Waiting to scan this wallet' : 'Scanning transaction history'}
        action={<LoaderCircle className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-warn motion-reduce:animate-none" aria-hidden />}
      >
        Found {fmtInt(scan.transactionsFound)} sent transactions{scan.oldestFound ? `, back to ${fmtDate(scan.oldestFound, true)}` : ''}. Totals are{' '}
        <strong className="font-semibold text-mist-100">incomplete</strong> and grow as older history is read. They are exact for the transactions listed.
      </Notice>
    )
  }
  return (
    <Notice tone="warn" title="Incomplete history">
      {scan.note} Totals below are exact for the {fmtInt(scan.transactionsFound)} transactions counted, but are not the wallet&apos;s full lifetime spend.
    </Notice>
  )
}

export function GasFees({ address }: { address: string }) {
  const q = useGasSummary(address)
  const [range, setRange] = useState<GasRange>('7d')

  const summary = q.data?.data
  const buckets = summary?.series[range]
  const points = useMemo(() => {
    if (!buckets) return []
    const span = buckets[0] ? Date.parse(buckets[0].end) - Date.parse(buckets[0].start) : 0
    return buckets.map((b) => ({
      label: bucketLabel(b, range, span),
      value: Number(Amount.fromRaw(BigInt(b.usdc), USDC_DECIMALS).toString()),
      known: b.known,
      detail: b.known
        ? `${bucketLabel(b, range, span)}: ${usdc(b.usdc)} · ${b.transactions} ${b.transactions === 1 ? 'transaction' : 'transactions'}`
        : `${bucketLabel(b, range, span)}: not scanned yet`,
    }))
  }, [buckets, range])

  if (q.isPending) {
    return (
      <section className="surface space-y-4 p-5 sm:p-6" aria-busy aria-label="Loading gas fees">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-14 w-full" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-44 w-full" />
      </section>
    )
  }
  if (q.isError || !summary) {
    return (
      <Notice tone="error" title="Gas fee analytics unavailable" action={<button className="btn-ghost h-9 min-h-[36px]" onClick={() => void q.refetch()}>Retry</button>}>
        {describeError(q.error)}
      </Notice>
    )
  }

  const { totals, scan } = summary
  const live = scan.state === 'scanning' || scan.state === 'queued'
  const rangeTotal: GasWindowTotal = range === '24h' ? totals.last24h : range === '7d' ? totals.last7d : range === '30d' ? totals.last30d : totals.lifetime
  const checkedCount = totals.successful + totals.failed

  return (
    <div className="space-y-6">
      <section className="surface space-y-5 p-5 sm:p-6" aria-labelledby="gas-title">
        <div>
          <SectionTitle
            title="Total gas fees"
            hint="Network gas this wallet paid as the sender: gas used × effective gas price from each transaction receipt, shown in USDC. Transfer amounts, swap and protocol fees are never included."
          />
          <h2 id="gas-title" className="sr-only">
            Total gas fees
          </h2>
        </div>

        <ScanBanner summary={summary} />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <WindowStat label="Lifetime" total={totals.lifetime} hero />
          <WindowStat label="Last 24 hours" total={totals.last24h} />
          <WindowStat label="Last 7 days" total={totals.last7d} />
          <WindowStat label="Last 30 days" total={totals.last30d} />
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="surface-inner p-4">
            <p className="label">Average fee per transaction</p>
            <p className="mt-1.5 font-display text-xl font-semibold tabular-nums text-mist-100">
              {totals.averageUsdc === null ? <Unavailable reason="No sent transactions with a receipt" /> : usdc(totals.averageUsdc)}
            </p>
            <p className="mt-1 text-xs text-mist-500">Total fees ÷ {fmtInt(checkedCount)} counted</p>
          </div>
          <div className="surface-inner p-4">
            <p className="label">Successful</p>
            <p className="mt-1.5 font-display text-xl font-semibold tabular-nums text-gain">{fmtInt(totals.successful)}</p>
            <p className="mt-1 text-xs text-mist-500">Sent transactions</p>
          </div>
          <div className="surface-inner p-4">
            <p className="label">Failed</p>
            <p className="mt-1.5 font-display text-xl font-semibold tabular-nums text-loss">{fmtInt(totals.failed)}</p>
            <p className="mt-1 text-xs text-mist-500">Reverted, but gas was still paid and is counted</p>
          </div>
          <div className="surface-inner p-4">
            <p className="label">Receipts unavailable</p>
            <p className={clsx('mt-1.5 font-display text-xl font-semibold tabular-nums', totals.missingReceipts > 0 ? 'text-warn' : 'text-mist-100')}>
              {fmtInt(totals.missingReceipts)}
            </p>
            <p className="mt-1 text-xs text-mist-500">{totals.missingReceipts > 0 ? 'Excluded from every total' : 'Every found transaction has a receipt'}</p>
          </div>
        </div>
      </section>

      <section className="surface p-5 sm:p-6" aria-labelledby="gas-chart-title">
        <SectionTitle
          title="Gas fees over time"
          hint={`${RANGES.find((r) => r.id === range)?.caption}. Hollow bars are history not scanned yet, not zero.`}
          right={
            <div className="flex gap-1 rounded-xl bg-ink-900/80 p-1" role="tablist" aria-label="Chart range">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={range === r.id}
                  onClick={() => setRange(r.id)}
                  className={clsx(
                    'min-h-[36px] rounded-lg px-3 text-xs font-medium transition',
                    range === r.id ? 'bg-white/10 text-mist-100' : 'text-mist-500 hover:text-mist-300',
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>
          }
        />
        <h2 id="gas-chart-title" className="sr-only">
          Gas fees over time
        </h2>
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="font-display text-2xl font-semibold tabular-nums text-mist-100">{usdc(rangeTotal.usdc)}</p>
          <p className="text-xs text-mist-500">
            {fmtInt(rangeTotal.transactions)} {rangeTotal.transactions === 1 ? 'transaction' : 'transactions'}
            {!rangeTotal.complete && ' · partial'}
          </p>
        </div>
        {points.length === 0 ? (
          <p className="py-8 text-center text-sm text-mist-500">No sent transactions yet, so there is nothing to chart.</p>
        ) : (
          <div className="surface-inner p-4">
            <BarChart points={points} caption={RANGES.find((r) => r.id === range)?.caption ?? ''} />
          </div>
        )}
        {range === 'all' && !scan.complete && points.length > 0 && (
          <p className="mt-2 text-xs text-mist-500">The all-time chart starts at the oldest transaction found so far, {fmtDate(scan.oldestFound, true)}.</p>
        )}
      </section>

      <section className="surface p-5 sm:p-6" aria-labelledby="gas-table-title">
        <SectionTitle
          title="Fee breakdown"
          hint="One row per sent transaction, newest first. Incoming transactions are never counted."
        />
        <h2 id="gas-table-title" className="sr-only">
          Fee breakdown
        </h2>
        <GasTable address={address} live={live} />
      </section>

      <p className="px-1 text-xs leading-relaxed text-mist-500 text-pretty">
        Verified against {fmtInt(summary.verification.receiptsChecked)} transaction receipts read from the Arc Testnet RPC.
        {summary.verification.explorerMismatches > 0
          ? ` The explorer's own fee figure disagreed with the receipt on ${summary.verification.explorerMismatches} transactions; receipts are used.`
          : " The explorer's own fee figures matched the receipts."}{' '}
        Fees are native USDC (18 decimals) summed exactly, then shown in USDC (6 decimals).
      </p>
    </div>
  )
}
