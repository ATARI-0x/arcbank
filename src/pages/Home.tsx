import { Link } from 'react-router-dom'
import { ConnectKitButton } from 'connectkit'
import { BarChart3, Fuel, Layers, Search, ShieldCheck, Wallet } from 'lucide-react'
import { SearchBar } from '@/components/SearchBar'
import { NetworkStatus } from '@/components/NetworkStatus'
import { Badge } from '@/components/ui/primitives'

const FEATURES = [
  { icon: Search, title: 'Search any wallet', body: 'Look up any Arc Testnet address without connecting. Balances, transfers and history load straight from the chain explorer.' },
  { icon: Wallet, title: 'Portfolio view', body: 'One honest USDC balance, token holdings and a daily balance history. Unpriced tokens are listed, not guessed.' },
  { icon: Fuel, title: 'Gas, separated', body: 'Network gas fees are tracked on their own, never mixed with protocol or trading fees.' },
  { icon: BarChart3, title: 'Activity analytics', body: 'Sent and received counts, token volume and contract usage, with the analysed window always stated.' },
  { icon: ShieldCheck, title: 'Read-only by design', body: 'Connecting a wallet never sends a transaction or asks for a signature. Nothing is written onchain.' },
  { icon: Layers, title: 'Identity registry (planned)', body: 'A shared onchain profile and badge registry arrives in Phase 3, after the contract design is reviewed with you.' },
]

const PHASES = [
  { n: 1, name: 'Core platform', state: 'Live', body: 'Search, wallet connection, balances, history, dashboard.' },
  { n: 2, name: 'Advanced analytics', state: 'Next', body: 'DeFi, NFTs and trading analytics once reliable Arc sources exist.' },
  { n: 3, name: 'Onchain identity', state: 'Planned', body: 'Shared registry, badges and reputation. No deployment without approval.' },
]

export default function Home() {
  return (
    <div className="space-y-16 sm:space-y-20">
      <section className="mx-auto max-w-3xl pt-6 text-center sm:pt-12">
        <Badge tone="arc">Arc Testnet · real onchain data</Badge>
        <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-[-0.035em] text-balance text-mist-100 sm:text-6xl">
          See everything a wallet does on Arc.
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-base text-mist-300 text-pretty sm:text-lg">
          ArcBank is wallet analytics for Arc. Search any address, or connect yours, to see balances, transactions and gas, with unavailable data labelled instead of invented.
        </p>
        <div className="mx-auto mt-8 max-w-xl">
          <SearchBar />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-sm text-mist-500">
          <span>or</span>
          <ConnectKitButton.Custom>
            {({ isConnected, show }) =>
              isConnected ? (
                <Link to="/dashboard" className="btn-ghost">
                  Open your dashboard
                </Link>
              ) : (
                <button type="button" onClick={show} className="btn-ghost">
                  Connect Wallet
                </button>
              )
            }
          </ConnectKitButton.Custom>
        </div>
      </section>

      <NetworkStatus />

      <section aria-labelledby="features-title">
        <h2 id="features-title" className="font-display text-2xl font-semibold tracking-tight text-mist-100">
          What you get
        </h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <div key={title} className="surface p-5">
              <Icon className="h-5 w-5 text-arc-400" aria-hidden />
              <h3 className="mt-3 font-display text-base font-semibold text-mist-100">{title}</h3>
              <p className="mt-1.5 text-sm text-mist-300 text-pretty">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="roadmap-title">
        <h2 id="roadmap-title" className="font-display text-2xl font-semibold tracking-tight text-mist-100">
          Roadmap
        </h2>
        <ol className="mt-5 grid gap-3 sm:grid-cols-3">
          {PHASES.map((p) => (
            <li key={p.n} className="surface p-5">
              <div className="flex items-center justify-between">
                <span className="label">Phase {p.n}</span>
                <Badge tone={p.state === 'Live' ? 'gain' : 'neutral'}>{p.state}</Badge>
              </div>
              <h3 className="mt-2 font-display text-base font-semibold text-mist-100">{p.name}</h3>
              <p className="mt-1 text-sm text-mist-300 text-pretty">{p.body}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
