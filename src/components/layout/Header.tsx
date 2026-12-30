import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { ConnectKitButton } from 'connectkit'
import { useAccount } from 'wagmi'
import { Menu, X } from 'lucide-react'
import { clsx } from 'clsx'
import { Wordmark } from './Brand'
import { ARC_TESTNET_ID } from '@/config'
import { shortAddr } from '@/lib/format'

const NAV: { to: string; label: string; soon?: boolean }[] = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/explorer', label: 'Wallet Explorer' },
  { to: '/defi', label: 'DeFi', soon: true },
  { to: '/nfts', label: 'NFTs', soon: true },
  { to: '/profile', label: 'Profile', soon: true },
]

const linkClass = ({ isActive }: { isActive: boolean }) =>
  clsx(
    'flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition md:min-h-[36px]',
    isActive ? 'bg-white/[0.07] text-mist-100' : 'text-mist-300 hover:bg-white/[0.04] hover:text-mist-100',
  )

function ConnectControl() {
  const { chainId, isConnected } = useAccount()
  const wrongNetwork = isConnected && chainId !== ARC_TESTNET_ID
  return (
    <ConnectKitButton.Custom>
      {({ isConnected: connected, isConnecting, show, address }) => (
        <button
          type="button"
          onClick={show}
          className={clsx(connected ? 'btn-ghost' : 'btn-primary', 'h-10 min-h-[40px] px-4')}
          aria-label={connected ? 'Wallet menu' : 'Connect wallet'}
        >
          {connected && (
            <span
              className={clsx('h-2 w-2 rounded-full', wrongNetwork ? 'bg-warn' : 'bg-gain')}
              title={wrongNetwork ? 'Wrong network' : 'Arc Testnet'}
              aria-hidden
            />
          )}
          {connected && address ? <span className="font-mono text-[13px]">{shortAddr(address)}</span> : isConnecting ? 'Connecting…' : 'Connect Wallet'}
        </button>
      )}
    </ConnectKitButton.Custom>
  )
}

export function Header() {
  const [open, setOpen] = useState(false)
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink-950/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link to="/" aria-label="ArcBank home" onClick={() => setOpen(false)}>
          <Wordmark />
        </Link>
        <span className="hidden rounded-md border border-warn/30 bg-warn/10 px-1.5 py-0.5 text-[11px] font-medium text-warn sm:inline">Testnet</span>

        <nav className="ml-4 hidden items-center gap-0.5 md:flex" aria-label="Primary">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} className={linkClass}>
              {item.label}
              {item.soon && <span className="rounded bg-white/[0.06] px-1 text-[10px] text-mist-500">Soon</span>}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <ConnectControl />
          <button
            type="button"
            className="btn-ghost h-10 min-h-[40px] w-10 px-0 md:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-white/[0.06] bg-ink-950 px-4 py-2 md:hidden" aria-label="Mobile">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} className={linkClass} onClick={() => setOpen(false)}>
              {item.label}
              {item.soon && <span className="rounded bg-white/[0.06] px-1 text-[10px] text-mist-500">Soon</span>}
            </NavLink>
          ))}
        </nav>
      )}
    </header>
  )
}
