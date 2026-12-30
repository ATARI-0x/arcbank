import { TokenUSDC } from '@web3icons/react'
import type { WalletSummary } from '../../../shared/types'
import { AreaChart } from '../ui/charts'
import { Notice, Unavailable } from '../ui/primitives'
import { fmtDay, fmtUsd, fmtUsdc } from '@/lib/format'
import { Amount } from '@/onchain-money'
import { USDC_DECIMALS } from '@/onchain-facts'

export function PortfolioCard({ summary }: { summary: WalletSummary }) {
  const { portfolio } = summary
  const usdc = summary.tokens.find((t) => t.symbol === 'USDC' && t.address.toLowerCase() === '0x3600000000000000000000000000000000000000')
  const pricedTokens = summary.tokens.filter((t) => t.usdValue !== null && t.usdValue > 0)
  const total = portfolio.pricedUsd

  const history = summary.balanceHistory?.map((p) => ({
    label: fmtDay(p.date),
    value: Number(Amount.fromRaw(BigInt(p.usdc), USDC_DECIMALS).toString()),
  }))

  return (
    <section className="surface p-5 sm:p-6" aria-labelledby="portfolio-title">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div>
          <p id="portfolio-title" className="label">
            Total portfolio value
          </p>
          <p className="mt-2 font-display text-4xl font-semibold tracking-[-0.03em] tabular-nums text-mist-100 sm:text-5xl">{fmtUsd(total)}</p>
          <p className="mt-2 text-xs leading-relaxed text-mist-500 text-pretty">
            {portfolio.pricedTokens} priced {portfolio.pricedTokens === 1 ? 'token' : 'tokens'}. USDC is valued at its $1.00 peg, not an
            oracle price.
            {portfolio.unpricedTokens > 0 && ` ${portfolio.unpricedTokens} other ${portfolio.unpricedTokens === 1 ? 'token has' : 'tokens have'} no price source and ${portfolio.unpricedTokens === 1 ? 'is' : 'are'} not included.`}
          </p>

          <div className="surface-inner mt-5 flex items-center gap-3 p-4">
            <TokenUSDC variant="branded" size={36} />
            <div className="min-w-0">
              <p className="label">USDC balance</p>
              <p className="font-display text-xl font-semibold tabular-nums text-mist-100">{fmtUsdc(summary.usdcBalance, 6)} USDC</p>
              <p className="text-xs text-mist-500">One pool: the gas balance and ERC-20 balance are the same funds.</p>
            </div>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="label">24h value change</dt>
              <dd className="mt-1">
                <Unavailable reason="No reliable price history exists for Arc Testnet assets" />
              </dd>
            </div>
            <div>
              <dt className="label">Priced assets</dt>
              <dd className="mt-1 tabular-nums text-mist-100">{pricedTokens.length || (usdc ? 1 : 0)}</dd>
            </div>
          </dl>

          {total > 0 && pricedTokens.length > 0 && (
            <div className="mt-5">
              <p className="label mb-2">Allocation (priced tokens)</p>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-white/[0.06]" role="img" aria-label="Token allocation">
                {pricedTokens.map((t, i) => (
                  <div
                    key={t.address}
                    title={`${t.symbol} ${(((t.usdValue ?? 0) / total) * 100).toFixed(1)}%`}
                    style={{ width: `${((t.usdValue ?? 0) / total) * 100}%`, opacity: 1 - i * 0.22 }}
                    className="bg-arc-400"
                  />
                ))}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mist-300">
                {pricedTokens.map((t) => (
                  <li key={t.address} className="tabular-nums">
                    {t.symbol} {(((t.usdValue ?? 0) / total) * 100).toFixed(1)}%
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="min-w-0">
          <p className="label mb-3">USDC balance history</p>
          {history && history.length >= 2 ? (
            <>
              <AreaChart points={history} format={(v) => `${v.toLocaleString('en-US', { maximumFractionDigits: 4 })} USDC`} />
              <p className="mt-1 text-xs text-mist-500">End-of-day balance. The explorer provides the last {history.length} days with activity.</p>
            </>
          ) : history ? (
            <Notice>Not enough history yet: the explorer has fewer than two daily balance snapshots for this address.</Notice>
          ) : (
            <Notice tone="warn" title="Balance history unavailable">
              The explorer did not return balance snapshots for this address.
            </Notice>
          )}
        </div>
      </div>
    </section>
  )
}
