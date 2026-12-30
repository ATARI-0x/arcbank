/**
 * Data contract between the ArcBank backend (server/) and the frontend (src/).
 *
 * Money rules:
 * - Every `*Usdc` field is a raw integer string in the ERC-20 USDC view (6 decimals).
 * - Token `raw` fields use the token's own `decimals`.
 * - A `null` means "the provider could not supply this", never "zero".
 */

export type ProviderId = 'blockscout' | 'rpc'

export interface ApiMeta {
  /** Provider that produced the data. */
  source: ProviderId
  /** Unix ms when the backend fetched it. */
  fetchedAt: number
  /** True when the primary provider failed and a reduced fallback answered. */
  degraded: boolean
  /** Human-readable list of fields this response could not supply. */
  unavailable: string[]
}

export interface ApiResult<T> {
  data: T
  meta: ApiMeta
}

export interface ApiErrorBody {
  error: { code: 'invalid_address' | 'rate_limited' | 'upstream_unavailable' | 'not_found' | 'bad_request'; message: string; retryAfterSec?: number }
}

export interface NetworkStats {
  totalAddresses: number | null
  totalBlocks: number | null
  totalTransactions: number | null
  transactionsToday: number | null
  avgBlockTimeMs: number | null
  gasUsedToday: string | null
  utilizationPct: number | null
  gasPricesGwei: { slow: number; average: number; fast: number } | null
}

export interface LatestBlock {
  height: number
  timestamp: string
  txCount: number
  gasUsedPct: number | null
}

export interface NetworkInfo {
  chainId: number
  name: string
  explorerBase: string
  blockNumber: number | null
  stats: NetworkStats | null
  latestBlocks: LatestBlock[] | null
}

export type PriceSource = 'explorer' | 'peg' | 'none'

export interface TokenBalance {
  address: string
  symbol: string
  name: string
  decimals: number
  type: string
  /** Raw balance in the token's own decimals. */
  raw: string
  iconUrl: string | null
  /** USD price per whole token, when a source supplies one. */
  usdPrice: number | null
  /** 'explorer' = reported by the explorer, 'peg' = USDC assumed at $1.00, 'none' = no price available. */
  priceSource: PriceSource
  usdValue: number | null
}

export interface WalletCounters {
  transactions: number | null
  tokenTransfers: number | null
  gasUsed: string | null
}

export interface BalanceHistoryPoint {
  date: string
  /** USDC balance at end of day, ERC-20 view (6 decimals). */
  usdc: string
}

export interface WalletSummary {
  address: string
  isContract: boolean
  label: string | null
  isVerifiedContract: boolean
  /** True when the explorer has never seen this address (no activity, zero balance). */
  neverSeen: boolean
  /** Single USDC balance, ERC-20 view (6 decimals). The native gas balance is the same pool. */
  usdcBalance: string
  tokens: TokenBalance[]
  portfolio: {
    /** Sum of tokens that have a price. Tokens without a price are excluded, not zeroed. */
    pricedUsd: number
    pricedTokens: number
    unpricedTokens: number
  }
  counters: WalletCounters
  balanceHistory: BalanceHistoryPoint[] | null
}

export type TxDirection = 'in' | 'out' | 'self'
export type TxKind = 'transfer' | 'contract_call' | 'contract_creation'
export type TxStatus = 'success' | 'failed' | 'pending'

export interface PartyRef {
  address: string
  label: string | null
  isContract: boolean
}

export interface TxItem {
  hash: string
  timestamp: string | null
  blockNumber: number | null
  from: PartyRef
  to: PartyRef | null
  /** Native value sent with the transaction, as USDC (6 decimals). */
  valueUsdc: string
  /** Network gas fee paid by the sender, as USDC (6 decimals, truncated). */
  feeUsdc: string | null
  status: TxStatus
  method: string | null
  direction: TxDirection
  kind: TxKind
  createdContract: string | null
}

export interface TransferItem {
  txHash: string
  logIndex: number
  timestamp: string | null
  blockNumber: number | null
  from: PartyRef
  to: PartyRef
  direction: TxDirection
  token: { address: string; symbol: string; name: string; decimals: number; type: string }
  /** Raw amount in token decimals. Null for NFTs where no fungible amount exists. */
  amount: string | null
  tokenId: string | null
}

export interface Page<T> {
  items: T[]
  /** Opaque cursor to pass back as ?cursor=; null when there is no further page. */
  nextCursor: string | null
}

export interface TokenFlow {
  symbol: string
  address: string
  decimals: number
  inRaw: string
  outRaw: string
  transfers: number
}

export interface ContractUsage {
  address: string
  label: string | null
  calls: number
  topMethod: string | null
}

export interface DailyActivity {
  date: string
  count: number
}

export interface WalletAnalytics {
  /** What the numbers cover. Analytics are computed over a bounded recent window. */
  window: {
    transactionsAnalyzed: number
    transfersAnalyzed: number
    transactionsComplete: boolean
    transfersComplete: boolean
    oldestTransaction: string | null
  }
  transactions: {
    sent: number
    received: number
    failed: number
    contractCalls: number
    firstSeen: string | null
    lastSeen: string | null
  }
  gas: {
    /** Network gas fees paid on transactions this wallet sent. Excludes protocol and trading fees. */
    totalFeesUsdc: string
    averageFeeUsdc: string | null
    paidTransactions: number
  }
  flows: TokenFlow[]
  topContracts: ContractUsage[]
  daily: DailyActivity[]
}

/* ------------------------------------------------------------------ */
/* Gas fee analytics                                                   */
/* ------------------------------------------------------------------ */

export type GasRange = '24h' | '7d' | '30d' | 'all'

export type GasScanState = 'queued' | 'scanning' | 'complete' | 'incomplete'

/** Why a scan stopped short of the wallet's first transaction. */
export type GasIncompleteReason = 'row_limit' | 'provider_error' | 'receipts_missing' | null

export interface GasScanStatus {
  state: GasScanState
  /** True only when every sent transaction back to the first one was found AND has a receipt. */
  complete: boolean
  reason: GasIncompleteReason
  /** Human-readable explanation when not complete. */
  note: string | null
  /** Sent transactions found so far (any receipt state). */
  transactionsFound: number
  /** Timestamp of the oldest sent transaction found so far. */
  oldestFound: string | null
  /** Timestamp of the newest sent transaction found so far. */
  newestFound: string | null
  /** Unix ms of the last time the newest end of history was re-checked. */
  lastRefreshedAt: number | null
}

export interface GasWindowTotal {
  /** Fees paid in the window, ERC-20 USDC view (6 decimals). */
  usdc: string
  /** Sent transactions with a receipt in the window. */
  transactions: number
  /** False when the scan has not yet reached back past the start of the window. */
  complete: boolean
}

export interface GasBucket {
  /** Bucket start, ISO timestamp. */
  start: string
  /** Bucket end (exclusive), ISO timestamp. */
  end: string
  usdc: string
  transactions: number
  /** False when this bucket lies in history that has not been scanned yet. Unknown is not zero. */
  known: boolean
}

export interface GasSummary {
  address: string
  scan: GasScanStatus
  totals: {
    lifetime: GasWindowTotal & {
      /** Exact lifetime fee in the 18-decimal gas-token view, as a decimal string. */
      exact: string
    }
    last24h: GasWindowTotal
    last7d: GasWindowTotal
    last30d: GasWindowTotal
    /** Total fees divided by transactions with receipts. Null when there are none. */
    averageUsdc: string | null
    successful: number
    failed: number
    /** Sent transactions whose receipt could not be fetched. Excluded from every total. */
    missingReceipts: number
  }
  verification: {
    receiptsChecked: number
    /** Receipts whose gasUsed x effectiveGasPrice disagreed with the explorer's reported fee. */
    explorerMismatches: number
  }
  series: Record<GasRange, GasBucket[]>
  asOf: number
}

export interface GasTxRow {
  hash: string
  timestamp: string | null
  blockNumber: number
  status: 'success' | 'failed' | 'unknown'
  /** Null when the receipt could not be fetched. */
  gasUsed: string | null
  /** Effective gas price from the receipt, in gas-token base units (18 decimals). Null when unavailable. */
  effectiveGasPrice: string | null
  /** gasUsed x effectiveGasPrice, expressed in USDC (6 decimals, truncated). Null when unavailable. */
  feeUsdc: string | null
  /** Exact fee in the 18-decimal gas-token view. */
  feeExact: string | null
  receipt: 'ok' | 'missing'
}
