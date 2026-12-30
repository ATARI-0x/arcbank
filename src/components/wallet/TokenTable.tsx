import { useMemo, useState } from 'react'
import type { TokenBalance, WalletSummary } from '../../../shared/types'
import { Badge, Empty, ExplorerLink, SectionTitle } from '../ui/primitives'
import { fmtUnits, fmtUsd } from '@/lib/format'

const PAGE = 12

function TokenIcon({ token }: { token: TokenBalance }) {
  const [failed, setFailed] = useState(false)
  if (token.iconUrl && !failed) {
    return <img src={token.iconUrl} alt="" width={32} height={32} loading="lazy" onError={() => setFailed(true)} className="h-8 w-8 rounded-full bg-ink-700" />
  }
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink-600 text-xs font-semibold text-mist-300" aria-hidden>
      {token.symbol.slice(0, 2).toUpperCase()}
    </span>
  )
}

export function TokenTable({ summary }: { summary: WalletSummary }) {
  const [shown, setShown] = useState(PAGE)
  const tokens = useMemo(
    () =>
      [...summary.tokens].sort((a, b) => {
        if ((a.usdValue ?? -1) !== (b.usdValue ?? -1)) return (b.usdValue ?? -1) - (a.usdValue ?? -1)
        return a.symbol.localeCompare(b.symbol)
      }),
    [summary.tokens],
  )
  const visible = tokens.slice(0, shown)

  return (
    <section className="surface p-5 sm:p-6">
      <SectionTitle title="Token balances" hint={`${tokens.length} ERC-20 ${tokens.length === 1 ? 'token' : 'tokens'}. NFTs are not shown here.`} />
      {tokens.length === 0 ? (
        <Empty title="No tokens">This address holds no ERC-20 tokens.</Empty>
      ) : (
        <>
          <ul className="divide-y divide-white/[0.05]">
            {visible.map((t) => (
              <li key={t.address} className="flex items-center gap-3 py-3">
                <TokenIcon token={t} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate text-sm font-medium text-mist-100">
                    {t.symbol}
                    <span className="truncate text-xs font-normal text-mist-500">{t.name}</span>
                  </p>
                  <p className="text-xs text-mist-500">
                    <ExplorerLink address={t.address}>
                      <span className="font-mono">{t.address.slice(0, 8)}…</span>
                    </ExplorerLink>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium tabular-nums text-mist-100">{fmtUnits(t.raw, t.decimals, 4, 2)}</p>
                  {t.usdValue !== null ? (
                    <p className="text-xs tabular-nums text-mist-500">
                      {fmtUsd(t.usdValue)} {t.priceSource === 'peg' && <Badge>$1 peg</Badge>}
                    </p>
                  ) : (
                    <p className="text-xs text-mist-500">No price source</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {tokens.length > shown && (
            <button type="button" className="btn-ghost mt-3 w-full" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({tokens.length - shown} remaining)
            </button>
          )}
        </>
      )}
    </section>
  )
}
