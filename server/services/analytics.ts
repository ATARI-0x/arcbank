/**
 * Wallet analytics computed from a bounded window of recent history. Every figure states how much
 * history it covers; nothing is extrapolated and nothing is estimated.
 */
import type { ContractUsage, DailyActivity, TokenFlow, TransferItem, TxItem, WalletAnalytics } from '../../shared/types'
import { config } from '../config'
import { TtlCache } from '../lib/cache'
import { provider, type Answer } from '../providers'

const cache = new TtlCache(200)
const DAYS = 14

async function walk<T>(
  fetchPage: (cursor: string | null) => Promise<Answer<{ items: T[]; nextCursor: string | null }>>,
): Promise<{ items: T[]; complete: boolean }> {
  const items: T[] = []
  let cursor: string | null = null
  for (let page = 0; page < config.analyticsMaxPages; page++) {
    let res: Answer<{ items: T[]; nextCursor: string | null }>
    try {
      res = await fetchPage(cursor)
    } catch (err) {
      // Keep what we have if at least the first page worked; the window is reported as incomplete.
      if (page === 0) throw err
      return { items, complete: false }
    }
    items.push(...res.data.items)
    if (!res.data.nextCursor) return { items, complete: true }
    cursor = res.data.nextCursor
  }
  return { items, complete: false }
}

export function computeAnalytics(address: string): Promise<Answer<WalletAnalytics>> {
  return cache.wrap(`analytics:${address.toLowerCase()}`, 45_000, async () => {
    const [txs, transfers] = await Promise.all([
      walk<TxItem>((c) => provider.transactions(address, c)),
      walk<TransferItem>((c) => provider.transfers(address, c)),
    ])
    const data = analyse(address, txs, transfers)
    return {
      data,
      meta: {
        source: 'blockscout' as const,
        fetchedAt: Date.now(),
        degraded: false,
        unavailable: ['realized and unrealized PnL', 'trade history', 'USD price history'],
      },
    }
  })
}

function analyse(
  address: string,
  txs: { items: TxItem[]; complete: boolean },
  transfers: { items: TransferItem[]; complete: boolean },
): WalletAnalytics {
  const me = address.toLowerCase()
  let sent = 0
  let received = 0
  let failed = 0
  let contractCalls = 0
  let feeTotal = 0n
  let paid = 0
  const contracts = new Map<string, { label: string | null; calls: number; methods: Map<string, number> }>()
  const dayCounts = new Map<string, number>()
  const stamps: number[] = []

  for (const tx of txs.items) {
    const outgoing = tx.from.address.toLowerCase() === me
    if (outgoing) sent++
    else received++
    if (tx.status === 'failed') failed++
    if (tx.timestamp) {
      const t = Date.parse(tx.timestamp)
      if (Number.isFinite(t)) {
        stamps.push(t)
        const day = tx.timestamp.slice(0, 10)
        dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1)
      }
    }
    if (outgoing && tx.feeUsdc !== null && tx.status !== 'pending') {
      feeTotal += BigInt(tx.feeUsdc)
      paid++
    }
    if (outgoing && tx.kind === 'contract_call' && tx.to) {
      contractCalls++
      const key = tx.to.address.toLowerCase()
      const entry = contracts.get(key) ?? { label: tx.to.label, calls: 0, methods: new Map<string, number>() }
      entry.calls++
      if (tx.method) entry.methods.set(tx.method, (entry.methods.get(tx.method) ?? 0) + 1)
      contracts.set(key, entry)
    }
  }

  const flowMap = new Map<string, { flow: TokenFlow; inRaw: bigint; outRaw: bigint }>()
  for (const t of transfers.items) {
    if (t.amount === null || !/^\d+$/.test(t.amount)) continue
    const key = t.token.address.toLowerCase()
    const entry = flowMap.get(key) ?? {
      flow: { symbol: t.token.symbol, address: t.token.address, decimals: t.token.decimals, inRaw: '0', outRaw: '0', transfers: 0 },
      inRaw: 0n,
      outRaw: 0n,
    }
    entry.flow.transfers++
    if (t.direction === 'in') entry.inRaw += BigInt(t.amount)
    else if (t.direction === 'out') entry.outRaw += BigInt(t.amount)
    flowMap.set(key, entry)
  }
  const flows: TokenFlow[] = [...flowMap.values()]
    .map((e) => ({ ...e.flow, inRaw: e.inRaw.toString(), outRaw: e.outRaw.toString() }))
    .sort((a, b) => b.transfers - a.transfers)

  const topContracts: ContractUsage[] = [...contracts.entries()]
    .map(([addr, c]) => ({
      address: addr,
      label: c.label,
      calls: c.calls,
      topMethod: [...c.methods.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    }))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, 5)

  const oldest = stamps.length ? Math.min(...stamps) : null
  const newest = stamps.length ? Math.max(...stamps) : null

  const daily: DailyActivity[] = []
  const today = new Date()
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  for (let i = DAYS - 1; i >= 0; i--) {
    const dayStart = todayUtc - i * 86_400_000
    // If history was cut short, days older than the oldest analysed transaction are unknown, not zero.
    if (!txs.complete && oldest !== null && dayStart + 86_400_000 <= oldest) continue
    const date = new Date(dayStart).toISOString().slice(0, 10)
    daily.push({ date, count: dayCounts.get(date) ?? 0 })
  }

  return {
    window: {
      transactionsAnalyzed: txs.items.length,
      transfersAnalyzed: transfers.items.length,
      transactionsComplete: txs.complete,
      transfersComplete: transfers.complete,
      oldestTransaction: oldest === null ? null : new Date(oldest).toISOString(),
    },
    transactions: {
      sent,
      received,
      failed,
      contractCalls,
      firstSeen: oldest === null ? null : new Date(oldest).toISOString(),
      lastSeen: newest === null ? null : new Date(newest).toISOString(),
    },
    gas: {
      totalFeesUsdc: feeTotal.toString(),
      averageFeeUsdc: paid > 0 ? (feeTotal / BigInt(paid)).toString() : null,
      paidTransactions: paid,
    },
    flows,
    topContracts,
    daily,
  }
}
