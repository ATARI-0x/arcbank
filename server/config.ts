/**
 * Server configuration. Reads environment variables only; no secrets are ever sent to the browser.
 *
 *   BLOCKSCOUT_API_KEY     optional, raises explorer rate limits
 *   BLOCKSCOUT_BASE_URL    optional override of the explorer API base (defaults to the Arc Testnet explorer)
 *   RPC_URL_Arc_Testnet    optional dedicated RPC endpoint
 *   PORT                   backend port (default 3001)
 */
import { requireChain } from '../src/onchain-facts'

export const ARC_TESTNET_CHAIN_ID = 5042002

const chain = requireChain(ARC_TESTNET_CHAIN_ID)

if (!chain.isTestnet) {
  throw new Error('ArcBank is configured for Arc Testnet only')
}

const proxyChains = (process.env.RPC_PROXY_CHAINS ?? '').split(',')

function resolveRpcUrl(): string {
  const explicit = process.env.RPC_URL_Arc_Testnet
  if (explicit) return explicit
  if (process.env.RPC_PROXY_BASE_URL && process.env.RPC_PROXY_TOKEN && proxyChains.includes('Arc_Testnet')) {
    return `${process.env.RPC_PROXY_BASE_URL}/api/rpc/Arc_Testnet?_rpc_token=${process.env.RPC_PROXY_TOKEN}`
  }
  const fallback = chain.rpcUrls[0]
  if (!fallback) throw new Error('No Arc Testnet RPC URL known')
  return fallback
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  chainId: chain.chainId,
  chainName: chain.name,
  explorerBase: chain.explorerBase,
  blockscoutBase: process.env.BLOCKSCOUT_BASE_URL ?? `${chain.explorerBase}/api/v2`,
  blockscoutApiKey: process.env.BLOCKSCOUT_API_KEY ?? '',
  rpcUrl: resolveRpcUrl(),
  usdcAddress: chain.usdc?.address ?? '0x3600000000000000000000000000000000000000',
  /** Max pages of history walked when computing analytics. */
  analyticsMaxPages: 4,
} as const
