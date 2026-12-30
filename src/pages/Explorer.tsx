import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SearchBar } from '@/components/SearchBar'
import { clearRecent, getRecent } from '@/lib/recent'
import { shortAddr } from '@/lib/format'

export default function Explorer() {
  const [recent, setRecent] = useState(getRecent)

  return (
    <div className="mx-auto max-w-2xl space-y-8 pt-4 sm:pt-10">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-mist-100 sm:text-4xl">Wallet Explorer</h1>
        <p className="mt-2 text-mist-300 text-pretty">Paste any public Arc Testnet address. No wallet connection needed.</p>
      </div>
      <SearchBar autoFocus />
      {recent.length > 0 && (
        <section aria-labelledby="recent-title" className="surface p-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="recent-title" className="label">
              Recent on this device
            </h2>
            <button
              type="button"
              className="min-h-[36px] text-xs text-mist-500 hover:text-mist-100"
              onClick={() => {
                clearRecent()
                setRecent([])
              }}
            >
              Clear
            </button>
          </div>
          <ul className="divide-y divide-white/[0.05]">
            {recent.map((a) => (
              <li key={a}>
                <Link to={`/wallet/${a}`} className="flex min-h-[44px] items-center font-mono text-[13px] text-mist-300 hover:text-arc-400" title={a}>
                  {shortAddr(a, 10, 8)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
