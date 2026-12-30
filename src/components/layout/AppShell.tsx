import type { ReactNode } from 'react'
import { Header } from './Header'
import { Wordmark } from './Brand'
import { requireChain } from '@/onchain-facts'
import { ARC_TESTNET_ID } from '@/config'

export function AppShell({ children }: { children: ReactNode }) {
  const chain = requireChain(ARC_TESTNET_ID)
  return (
    <div className="relative min-h-dvh">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-[420px]"
        style={{ background: 'radial-gradient(60% 100% at 50% 0%, rgba(74,125,240,0.16), rgba(7,11,20,0) 70%)' }}
      />
      <Header />
      <main className="relative mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6">{children}</main>
      <footer className="relative border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-mist-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Wordmark />
          <p className="max-w-md text-pretty">
            Arc Testnet only (chain {chain.chainId}). Balances and history come from the public{' '}
            <a className="text-arc-400 hover:underline" href={chain.explorerBase} target="_blank" rel="noopener noreferrer">
              Arc Testnet explorer
            </a>{' '}
            and RPC. Testnet tokens have no market value.
          </p>
        </div>
      </footer>
    </div>
  )
}
