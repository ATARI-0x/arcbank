import { Link } from 'react-router-dom'
import { ConnectKitButton } from 'connectkit'
import { useAccount, useSwitchChain } from 'wagmi'
import { Wallet } from 'lucide-react'
import { WalletView } from '@/components/wallet/WalletView'
import { Notice } from '@/components/ui/primitives'
import { ARC_TESTNET_ID, hasWalletConnect } from '@/config'

function NetworkGuard() {
  const { chainId, isConnected } = useAccount()
  const { switchChain, isPending, error } = useSwitchChain()
  if (!isConnected || chainId === ARC_TESTNET_ID) return null

  return (
    <Notice
      tone="warn"
      title="Your wallet is on a different network"
      action={
        <button type="button" className="btn-ghost h-9 min-h-[36px] shrink-0" disabled={isPending} onClick={() => switchChain({ chainId: ARC_TESTNET_ID })}>
          {isPending ? 'Check your wallet…' : 'Switch to Arc Testnet'}
        </button>
      }
    >
      Analytics below always read Arc Testnet, so they are unaffected. Switching only changes your wallet&apos;s network and sends no transaction.
      {error && <span className="mt-1 block text-loss">Could not switch network. You can switch manually in your wallet.</span>}
    </Notice>
  )
}

export default function Dashboard() {
  const { address, isConnected, isConnecting, isReconnecting } = useAccount()

  if (isConnecting || isReconnecting) {
    return <p className="pt-16 text-center text-mist-500">Connecting to your wallet…</p>
  }

  if (!isConnected || !address) {
    return (
      <div className="mx-auto max-w-md pt-10 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-arc-500/10 text-arc-400">
          <Wallet className="h-6 w-6" aria-hidden />
        </span>
        <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight text-mist-100">Your dashboard</h1>
        <p className="mt-2 text-mist-300 text-pretty">
          Connect a wallet to see its portfolio, gas spend and activity on Arc Testnet. Connecting is read-only: ArcBank never sends a transaction or asks you to sign anything.
        </p>
        <ConnectKitButton.Custom>
          {({ show }) => (
            <button type="button" onClick={show} className="btn-primary mt-6 w-full sm:w-auto">
              Connect Wallet
            </button>
          )}
        </ConnectKitButton.Custom>
        <p className="mt-4 text-sm text-mist-500">
          {hasWalletConnect ? 'MetaMask, browser wallets and WalletConnect are supported.' : 'MetaMask and other browser wallets are supported.'} Prefer not to connect?{' '}
          <Link to="/explorer" className="text-arc-400 hover:underline">
            Search any address
          </Link>
          .
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <NetworkGuard />
      <WalletView key={address.toLowerCase()} address={address} title="Your dashboard" badge="Connected" />
    </div>
  )
}
