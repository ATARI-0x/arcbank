/**
 * RPC provider: direct JSON-RPC against Arc Testnet. Reliable for live balances and block height,
 * but it cannot list history or transfers, so those throw UnsupportedError.
 */
import { createPublicClient, erc20Abi, getAddress, http, isAddress } from 'viem'
import type { NetworkInfo, Page, TransferItem, TxItem, WalletSummary } from '../../shared/types'
import { config } from '../config'
import { usdcDecimals, toNumber } from '../lib/money'
import { UpstreamError, fetchJson } from '../lib/http'
import { UnsupportedError, type ChainDataProvider, type GasReceipt, type ProviderResult, type SentTxRef } from './types'

const client = createPublicClient({ transport: http(config.rpcUrl, { timeout: 10_000, retryCount: 2 }) })

export class RpcProvider implements ChainDataProvider {
  readonly id = 'rpc' as const

  async getNetwork(): Promise<ProviderResult<NetworkInfo>> {
    const block = await client.getBlockNumber()
    return {
      data: {
        chainId: config.chainId,
        name: config.chainName,
        explorerBase: config.explorerBase,
        blockNumber: Number(block),
        stats: null,
        latestBlocks: null,
      },
      unavailable: ['network statistics', 'latest blocks'],
    }
  }

  async getWalletSummary(address: string): Promise<ProviderResult<WalletSummary>> {
    if (!isAddress(address)) throw new Error('Invalid address')
    const checksummed = getAddress(address)
    const [balance, code] = await Promise.all([
      client.readContract({ address: config.usdcAddress as `0x${string}`, abi: erc20Abi, functionName: 'balanceOf', args: [checksummed] }),
      client.getCode({ address: checksummed }),
    ])
    const decimals = usdcDecimals()
    return {
      data: {
        address: checksummed,
        isContract: code !== undefined && code !== '0x',
        label: null,
        isVerifiedContract: false,
        neverSeen: false,
        usdcBalance: balance.toString(),
        tokens: [
          {
            address: config.usdcAddress,
            symbol: 'USDC',
            name: 'USDC',
            decimals,
            type: 'ERC-20',
            raw: balance.toString(),
            iconUrl: null,
            usdPrice: 1,
            priceSource: 'peg',
            usdValue: toNumber(balance, decimals),
          },
        ],
        portfolio: { pricedUsd: toNumber(balance, decimals), pricedTokens: 1, unpricedTokens: 0 },
        counters: { transactions: null, tokenTransfers: null, gasUsed: null },
        balanceHistory: null,
      },
      unavailable: ['other token balances', 'activity counters', 'balance history'],
    }
  }

  getTransactions(): Promise<ProviderResult<Page<TxItem>>> {
    return Promise.reject(new UnsupportedError('Transaction history'))
  }

  getTransfers(): Promise<ProviderResult<Page<TransferItem>>> {
    return Promise.reject(new UnsupportedError('Token transfer history'))
  }

  getSentTransactions(): Promise<ProviderResult<Page<SentTxRef>>> {
    return Promise.reject(new UnsupportedError('Sent transaction listing'))
  }

  /**
   * Fetches real transaction receipts with JSON-RPC batches (one HTTP request per batch).
   * Hashes with no receipt, or whose batch entry errored, map to null: never to a guessed value.
   */
  async getReceipts(hashes: string[]): Promise<ProviderResult<Map<string, GasReceipt | null>>> {
    const out = new Map<string, GasReceipt | null>()
    const unique = [...new Set(hashes.map((h) => h.toLowerCase()))]
    let failed = 0

    for (let i = 0; i < unique.length; i += RECEIPT_BATCH) {
      const slice = unique.slice(i, i + RECEIPT_BATCH)
      const body = JSON.stringify(
        slice.map((hash, n) => ({ jsonrpc: '2.0', id: n, method: 'eth_getTransactionReceipt', params: [hash] })),
      )
      let entries: unknown
      try {
        entries = await fetchJson(config.rpcUrl, { init: { method: 'POST', headers: { 'content-type': 'application/json' }, body } })
      } catch (err) {
        if (err instanceof UpstreamError && err.status === 429) throw err
        for (const h of slice) out.set(h, null)
        failed += slice.length
        continue
      }
      const list = Array.isArray(entries) ? (entries as RpcEntry[]) : []
      const byId = new Map(list.map((e) => [e.id, e]))
      slice.forEach((hash, n) => {
        const receipt = parseReceipt(hash, byId.get(n))
        if (receipt === undefined) failed++
        out.set(hash, receipt ?? null)
      })
    }

    return { data: out, unavailable: failed > 0 ? [`${failed} receipts`] : [] }
  }
}

const RECEIPT_BATCH = 50

interface RpcEntry {
  id: number
  result?: { status?: string; gasUsed?: string; effectiveGasPrice?: string; blockNumber?: string } | null
  error?: unknown
}

/** Returns a receipt, null when the chain says there is none, or undefined when the entry was an error / malformed. */
function parseReceipt(hash: string, entry: RpcEntry | undefined): GasReceipt | null | undefined {
  if (!entry || entry.error) return undefined
  const r = entry.result
  if (r === null || r === undefined) return entry.result === null ? null : undefined
  if (!r.gasUsed || !r.effectiveGasPrice || !/^0x[0-9a-fA-F]+$/.test(r.gasUsed) || !/^0x[0-9a-fA-F]+$/.test(r.effectiveGasPrice)) {
    return undefined
  }
  return {
    hash,
    success: r.status === '0x1',
    gasUsed: BigInt(r.gasUsed),
    effectiveGasPrice: BigInt(r.effectiveGasPrice),
    blockNumber: r.blockNumber ? Number(BigInt(r.blockNumber)) : 0,
  }
}
