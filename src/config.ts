/**
 * wagmi configuration. ArcBank targets Arc Testnet only.
 * Built with Arc Studio — https://studio.arc.io
 */

import { http, createConfig, type CreateConnectorFn } from 'wagmi'
import { arcTestnet } from 'viem/chains'
import { injected, walletConnect } from 'wagmi/connectors'
import { requireChain } from '@/onchain-facts'
import { registerChain } from './tracing'

const chain = requireChain(arcTestnet.id)
const rpcUrl = chain.rpcUrls[0] ?? arcTestnet.rpcUrls.default.http[0]

// Pre-register chain RPC URLs so trace events show correct chain names immediately
registerChain(arcTestnet.id, rpcUrl)

// MetaMask and other browser wallets work with no setup. WalletConnect appears only when a real
// project ID is provided (VITE_WALLETCONNECT_PROJECT_ID); a placeholder ID would not work.
const walletConnectProjectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID as string | undefined

const connectors: CreateConnectorFn[] = [injected()]
if (walletConnectProjectId) {
  connectors.push(walletConnect({ projectId: walletConnectProjectId, showQrModal: false }))
}

export const hasWalletConnect = Boolean(walletConnectProjectId)

export const config = createConfig({
  chains: [arcTestnet],
  connectors,
  transports: {
    [arcTestnet.id]: http(rpcUrl),
  },
})

export const ARC_TESTNET_ID = arcTestnet.id
