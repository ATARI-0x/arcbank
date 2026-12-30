/**
 * Provider registry. The primary provider answers everything it can; the fallback only fills in
 * what it is able to (live balance, block height) and marks the response as degraded.
 * To replace a provider, implement ChainDataProvider and change the two lines below.
 */
import type { ApiMeta, NetworkInfo, Page, TransferItem, TxItem, WalletSummary } from '../../shared/types'
import { UpstreamError } from '../lib/http'
import { BlockscoutProvider } from './blockscout'
import { RpcProvider } from './rpc'
import type { ChainDataProvider, GasReceipt, ProviderResult, SentTxRef } from './types'

const primary: ChainDataProvider = new BlockscoutProvider()
const fallback: ChainDataProvider = new RpcProvider()

export interface Answer<T> {
  data: T
  meta: ApiMeta
}

function wrap<T>(provider: ChainDataProvider, result: ProviderResult<T>, degraded: boolean): Answer<T> {
  return {
    data: result.data,
    meta: { source: provider.id, fetchedAt: Date.now(), degraded, unavailable: result.unavailable },
  }
}

async function withFallback<T>(
  primaryCall: () => Promise<ProviderResult<T>>,
  fallbackCall: (() => Promise<ProviderResult<T>>) | null,
): Promise<Answer<T>> {
  try {
    return wrap(primary, await primaryCall(), false)
  } catch (err) {
    // A client mistake or a genuine rate limit is not an outage: surface it as-is.
    if (err instanceof UpstreamError && (err.status === 400 || err.status === 429)) throw err
    if (!fallbackCall) throw err
    try {
      return wrap(fallback, await fallbackCall(), true)
    } catch {
      throw err
    }
  }
}

export const provider = {
  network: (): Promise<Answer<NetworkInfo>> => withFallback(() => primary.getNetwork(), () => fallback.getNetwork()),
  wallet: (address: string): Promise<Answer<WalletSummary>> =>
    withFallback(() => primary.getWalletSummary(address), () => fallback.getWalletSummary(address)),
  transactions: (address: string, cursor: string | null): Promise<Answer<Page<TxItem>>> =>
    withFallback(() => primary.getTransactions(address, cursor), null),
  transfers: (address: string, cursor: string | null): Promise<Answer<Page<TransferItem>>> =>
    withFallback(() => primary.getTransfers(address, cursor), null),
  /** Sender-only transaction listing comes from the index (explorer). */
  sentTransactions: (address: string, cursor: string | null): Promise<Answer<Page<SentTxRef>>> =>
    withFallback(() => primary.getSentTransactions(address, cursor), null),
  /** Receipts always come straight from the chain (RPC), never from the index. */
  receipts: async (hashes: string[]): Promise<Answer<Map<string, GasReceipt | null>>> =>
    wrap(fallback, await fallback.getReceipts(hashes), false),
}
