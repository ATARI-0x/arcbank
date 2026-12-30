import type { NetworkInfo, Page, ProviderId, TransferItem, TxItem, WalletSummary } from '../../shared/types'

/** A provider returns normalized DTOs plus a note about anything it could not supply. */
export interface ProviderResult<T> {
  data: T
  unavailable: string[]
}

/** A transaction a wallet SENT, as listed by an index. Fee data here is only a cross-check, never the source of truth. */
export interface SentTxRef {
  hash: string
  /** Lowercase sender address. */
  from: string
  blockNumber: number
  timestamp: string | null
  /** Explorer's own status view; receipts decide the real status. */
  pending: boolean
  /** Explorer-reported fee in gas-token base units, for cross-checking receipts only. */
  explorerFee: bigint | null
}

/** What a transaction receipt says about gas. */
export interface GasReceipt {
  hash: string
  success: boolean
  gasUsed: bigint
  effectiveGasPrice: bigint
  blockNumber: number
}

/**
 * Contract every chain-data provider implements. Swap providers by implementing this
 * interface and registering the new class in providers/index.ts; routes and the UI do not change.
 */
export interface ChainDataProvider {
  readonly id: ProviderId
  getNetwork(): Promise<ProviderResult<NetworkInfo>>
  getWalletSummary(address: string): Promise<ProviderResult<WalletSummary>>
  getTransactions(address: string, cursor: string | null): Promise<ProviderResult<Page<TxItem>>>
  getTransfers(address: string, cursor: string | null): Promise<ProviderResult<Page<TransferItem>>>
  /** Newest-first page of transactions where `address` is the sender. */
  getSentTransactions(address: string, cursor: string | null): Promise<ProviderResult<Page<SentTxRef>>>
  /** Receipts for the given hashes. A hash maps to null when no receipt exists (pending or unknown). */
  getReceipts(hashes: string[]): Promise<ProviderResult<Map<string, GasReceipt | null>>>
}

export class UnsupportedError extends Error {
  constructor(feature: string) {
    super(`${feature} is not supported by this provider`)
    this.name = 'UnsupportedError'
  }
}
