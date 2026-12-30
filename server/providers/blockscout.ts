/**
 * Blockscout provider: the Arc Testnet explorer (explorer.testnet.arc.io) exposes the public
 * Blockscout REST API v2. It is the primary source for balances, history and network stats.
 */
import type {
  BalanceHistoryPoint,
  LatestBlock,
  NetworkInfo,
  NetworkStats,
  Page,
  PartyRef,
  TokenBalance,
  TransferItem,
  TxDirection,
  TxItem,
  WalletSummary,
} from '../../shared/types'
import { config } from '../config'
import { TtlCache } from '../lib/cache'
import { UpstreamError, fetchJson } from '../lib/http'
import { nativeToUsdcRaw, parseBig, toNumber, usdcDecimals } from '../lib/money'
import { UnsupportedError, type ChainDataProvider, type GasReceipt, type ProviderResult, type SentTxRef } from './types'

interface BsAddressRef {
  hash: string
  name?: string | null
  ens_domain_name?: string | null
  is_contract?: boolean
}

interface BsToken {
  address_hash: string
  name?: string | null
  symbol?: string | null
  decimals?: string | null
  type?: string | null
  exchange_rate?: string | number | null
  icon_url?: string | null
}

interface BsTx {
  hash: string
  timestamp?: string | null
  block_number?: number | null
  from: BsAddressRef
  to?: BsAddressRef | null
  value?: string | null
  fee?: { value?: string | null } | null
  status?: string | null
  result?: string | null
  method?: string | null
  created_contract?: BsAddressRef | null
}

interface BsTransfer {
  transaction_hash: string
  log_index: number
  timestamp?: string | null
  block_number?: number | null
  from: BsAddressRef
  to: BsAddressRef
  token: BsToken
  total?: { value?: string | null; decimals?: string | null; token_id?: string | null } | null
}

interface BsPaged<T> {
  items: T[]
  next_page_params: Record<string, unknown> | null
}

const SAFE_PARAM_KEY = /^[a-z_]+$/
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/

function encodeCursor(params: Record<string, unknown> | null): string | null {
  if (!params) return null
  return Buffer.from(JSON.stringify(params)).toString('base64url')
}

/** Decode and strictly validate a cursor so a client can never inject arbitrary query parameters. */
function decodeCursor(cursor: string | null): URLSearchParams {
  const out = new URLSearchParams()
  if (!cursor) return out
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
  } catch {
    throw new UpstreamError('Invalid cursor', 400)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new UpstreamError('Invalid cursor', 400)
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!SAFE_PARAM_KEY.test(key)) throw new UpstreamError('Invalid cursor', 400)
    if (typeof value === 'string' || typeof value === 'number') out.set(key, String(value))
    else throw new UpstreamError('Invalid cursor', 400)
  }
  return out
}

const party = (ref: BsAddressRef): PartyRef => ({
  address: ref.hash,
  label: ref.name ?? ref.ens_domain_name ?? null,
  isContract: ref.is_contract === true,
})

const directionOf = (address: string, from: string, to: string | null): TxDirection => {
  const a = address.toLowerCase()
  const f = from.toLowerCase()
  const t = to?.toLowerCase() ?? null
  if (f === a && t === a) return 'self'
  return f === a ? 'out' : 'in'
}

const numOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export class BlockscoutProvider implements ChainDataProvider {
  readonly id = 'blockscout' as const
  private readonly cache = new TtlCache()

  private async get<T>(path: string, params?: URLSearchParams, ttlMs = 20_000): Promise<T> {
    const url = new URL(config.blockscoutBase + path)
    params?.forEach((value, key) => url.searchParams.set(key, value))
    if (config.blockscoutApiKey) url.searchParams.set('apikey', config.blockscoutApiKey)
    const cacheKey = url.pathname + url.search.replace(/apikey=[^&]*&?/, '')
    return this.cache.wrap(cacheKey, ttlMs, async () => (await fetchJson(url.toString())) as T)
  }

  async getNetwork(): Promise<ProviderResult<NetworkInfo>> {
    const unavailable: string[] = []
    const [statsRaw, blocksRaw] = await Promise.all([
      this.get<Record<string, unknown>>('/stats', undefined, 15_000).catch(() => null),
      this.get<Record<string, unknown>[]>('/main-page/blocks', undefined, 5_000).catch(() => null),
    ])
    if (!statsRaw) unavailable.push('network statistics')
    if (!blocksRaw) unavailable.push('latest blocks')
    if (!statsRaw && !blocksRaw) throw new UpstreamError('Explorer unavailable', 503)

    let stats: NetworkStats | null = null
    if (statsRaw) {
      const gp = statsRaw.gas_prices as { slow?: number; average?: number; fast?: number } | null | undefined
      stats = {
        totalAddresses: numOrNull(statsRaw.total_addresses),
        totalBlocks: numOrNull(statsRaw.total_blocks),
        totalTransactions: numOrNull(statsRaw.total_transactions),
        transactionsToday: numOrNull(statsRaw.transactions_today),
        avgBlockTimeMs: numOrNull(statsRaw.average_block_time),
        gasUsedToday: typeof statsRaw.gas_used_today === 'string' ? statsRaw.gas_used_today : null,
        utilizationPct: numOrNull(statsRaw.network_utilization_percentage),
        gasPricesGwei:
          gp && typeof gp.slow === 'number' && typeof gp.average === 'number' && typeof gp.fast === 'number'
            ? { slow: gp.slow, average: gp.average, fast: gp.fast }
            : null,
      }
    }

    const latestBlocks: LatestBlock[] | null = Array.isArray(blocksRaw)
      ? blocksRaw.slice(0, 6).map((b) => ({
          height: Number(b.height),
          timestamp: String(b.timestamp),
          txCount: Number(b.transactions_count ?? 0),
          gasUsedPct: numOrNull(b.gas_used_percentage),
        }))
      : null

    return {
      data: {
        chainId: config.chainId,
        name: config.chainName,
        explorerBase: config.explorerBase,
        blockNumber: latestBlocks?.[0]?.height ?? null,
        stats,
        latestBlocks,
      },
      unavailable,
    }
  }

  async getWalletSummary(address: string): Promise<ProviderResult<WalletSummary>> {
    if (!ADDRESS_RE.test(address)) throw new UpstreamError('Invalid address', 400)
    const unavailable: string[] = []
    const base = `/addresses/${address}`

    const addr = await this.get<Record<string, unknown>>(base)
    const [countersRaw, balancesRaw, historyRaw] = await Promise.all([
      this.get<Record<string, unknown>>(`${base}/counters`).catch(() => null),
      this.get<unknown[]>(`${base}/token-balances`).catch(() => null),
      this.get<{ items?: { date: string; value: string }[] }>(`${base}/coin-balance-history-by-day`, undefined, 60_000).catch(
        () => null,
      ),
    ])
    if (!countersRaw) unavailable.push('activity counters')
    if (!balancesRaw) unavailable.push('token balances')
    if (!historyRaw) unavailable.push('balance history')

    const usdcAddress = config.usdcAddress.toLowerCase()
    const tokens: TokenBalance[] = []
    let usdcRaw: bigint | null = null

    for (const entry of (balancesRaw ?? []) as { token: BsToken; value: string; token_id?: string | null }[]) {
      const tok = entry.token
      if (tok.type !== 'ERC-20') continue
      const decimals = Number(tok.decimals ?? '')
      if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) continue
      const raw = parseBig(entry.value)
      const isUsdc = tok.address_hash.toLowerCase() === usdcAddress
      if (isUsdc) usdcRaw = raw
      tokens.push(this.toTokenBalance(tok, decimals, raw, isUsdc))
    }

    // USDC is one pool exposed twice. The ERC-20 balance wins; the native balance is only a fallback.
    if (usdcRaw === null) {
      usdcRaw = typeof addr.coin_balance === 'string' ? nativeToUsdcRaw(parseBig(addr.coin_balance)) : 0n
      tokens.unshift(
        this.toTokenBalance(
          { address_hash: config.usdcAddress, name: 'USDC', symbol: 'USDC', decimals: String(usdcDecimals()), type: 'ERC-20' },
          usdcDecimals(),
          usdcRaw,
          true,
        ),
      )
    }

    const priced = tokens.filter((t) => t.usdValue !== null)
    const counters = {
      transactions: countersRaw ? numOrNull(countersRaw.transactions_count) : null,
      tokenTransfers: countersRaw ? numOrNull(countersRaw.token_transfers_count) : null,
      gasUsed: countersRaw && typeof countersRaw.gas_usage_count === 'string' ? countersRaw.gas_usage_count : null,
    }

    const balanceHistory: BalanceHistoryPoint[] | null = historyRaw?.items
      ? historyRaw.items.map((p) => ({ date: p.date, usdc: nativeToUsdcRaw(parseBig(p.value)).toString() }))
      : null

    const nothingSeen =
      counters.transactions === 0 && counters.tokenTransfers === 0 && usdcRaw === 0n && tokens.every((t) => t.raw === '0')

    return {
      data: {
        address: typeof addr.hash === 'string' ? addr.hash : address,
        isContract: addr.is_contract === true,
        label: typeof addr.name === 'string' ? addr.name : typeof addr.ens_domain_name === 'string' ? addr.ens_domain_name : null,
        isVerifiedContract: addr.is_verified === true,
        neverSeen: nothingSeen,
        usdcBalance: usdcRaw.toString(),
        tokens,
        portfolio: {
          pricedUsd: priced.reduce((sum, t) => sum + (t.usdValue ?? 0), 0),
          pricedTokens: priced.length,
          unpricedTokens: tokens.length - priced.length,
        },
        counters,
        balanceHistory,
      },
      unavailable,
    }
  }

  private toTokenBalance(tok: BsToken, decimals: number, raw: bigint, isUsdc: boolean): TokenBalance {
    const explorerPrice = numOrNull(tok.exchange_rate)
    let usdPrice: number | null = explorerPrice
    let priceSource: TokenBalance['priceSource'] = explorerPrice === null ? 'none' : 'explorer'
    if (explorerPrice === null && isUsdc) {
      usdPrice = 1
      priceSource = 'peg'
    }
    return {
      address: tok.address_hash,
      symbol: tok.symbol ?? 'UNKNOWN',
      name: tok.name ?? tok.symbol ?? 'Unknown token',
      decimals,
      type: tok.type ?? 'ERC-20',
      raw: raw.toString(),
      iconUrl: tok.icon_url ?? null,
      usdPrice,
      priceSource,
      usdValue: usdPrice === null ? null : toNumber(raw, decimals) * usdPrice,
    }
  }

  async getTransactions(address: string, cursor: string | null): Promise<ProviderResult<Page<TxItem>>> {
    if (!ADDRESS_RE.test(address)) throw new UpstreamError('Invalid address', 400)
    const res = await this.get<BsPaged<BsTx>>(`/addresses/${address}/transactions`, decodeCursor(cursor))
    const items = res.items.map((tx): TxItem => {
      const toHash = tx.to?.hash ?? null
      const created = tx.created_contract?.hash ?? null
      const kind: TxItem['kind'] = created || !tx.to ? 'contract_creation' : tx.to.is_contract ? 'contract_call' : 'transfer'
      const status: TxItem['status'] = tx.status === 'ok' ? 'success' : tx.status === 'error' ? 'failed' : 'pending'
      return {
        hash: tx.hash,
        timestamp: tx.timestamp ?? null,
        blockNumber: tx.block_number ?? null,
        from: party(tx.from),
        to: tx.to ? party(tx.to) : null,
        valueUsdc: nativeToUsdcRaw(parseBig(tx.value)).toString(),
        feeUsdc: tx.fee?.value ? nativeToUsdcRaw(parseBig(tx.fee.value)).toString() : null,
        status,
        method: tx.method ?? null,
        direction: directionOf(address, tx.from.hash, toHash),
        kind,
        createdContract: created,
      }
    })
    return { data: { items, nextCursor: encodeCursor(res.next_page_params) }, unavailable: [] }
  }

  async getTransfers(address: string, cursor: string | null): Promise<ProviderResult<Page<TransferItem>>> {
    if (!ADDRESS_RE.test(address)) throw new UpstreamError('Invalid address', 400)
    const res = await this.get<BsPaged<BsTransfer>>(`/addresses/${address}/token-transfers`, decodeCursor(cursor))
    const items = res.items.map((t): TransferItem => {
      const decimals = Number(t.token.decimals ?? t.total?.decimals ?? 0)
      return {
        txHash: t.transaction_hash,
        logIndex: t.log_index,
        timestamp: t.timestamp ?? null,
        blockNumber: t.block_number ?? null,
        from: party(t.from),
        to: party(t.to),
        direction: directionOf(address, t.from.hash, t.to.hash),
        token: {
          address: t.token.address_hash,
          symbol: t.token.symbol ?? 'UNKNOWN',
          name: t.token.name ?? t.token.symbol ?? 'Unknown token',
          decimals: Number.isInteger(decimals) ? decimals : 0,
          type: t.token.type ?? 'ERC-20',
        },
        amount: t.total?.value ?? null,
        tokenId: t.total?.token_id ?? null,
      }
    })
    return { data: { items, nextCursor: encodeCursor(res.next_page_params) }, unavailable: [] }
  }

  async getSentTransactions(address: string, cursor: string | null): Promise<ProviderResult<Page<SentTxRef>>> {
    if (!ADDRESS_RE.test(address)) throw new UpstreamError('Invalid address', 400)
    const params = decodeCursor(cursor)
    params.set('filter', 'from')
    const res = await this.get<BsPaged<BsTx>>(`/addresses/${address}/transactions`, params, 60_000)
    const items = res.items.map(
      (tx): SentTxRef => ({
        hash: tx.hash,
        from: tx.from.hash.toLowerCase(),
        blockNumber: tx.block_number ?? 0,
        timestamp: tx.timestamp ?? null,
        pending: tx.status !== 'ok' && tx.status !== 'error',
        explorerFee: tx.fee?.value ? parseBig(tx.fee.value) : null,
      }),
    )
    return { data: { items, nextCursor: encodeCursor(res.next_page_params) }, unavailable: [] }
  }

  getReceipts(): Promise<ProviderResult<Map<string, GasReceipt | null>>> {
    return Promise.reject(new UnsupportedError('Transaction receipts'))
  }
}
