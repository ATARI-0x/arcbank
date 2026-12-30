/**
 * ArcBank backend (Bun). Read-only: it never signs or sends transactions.
 * Vite proxies /api/* to this server and strips the /api prefix, so routes here start at "/".
 */
import { getAddress, isAddress } from 'viem'
import type { ApiErrorBody } from '../shared/types'
import { config } from './config'
import { UpstreamError } from './lib/http'
import { provider, type Answer } from './providers'
import { computeAnalytics } from './services/analytics'
import { getGasRows, getGasSummary } from './services/gasLedger'

const SECURITY_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...extra } })
}

function fail(code: ApiErrorBody['error']['code'], message: string, status: number, retryAfterSec?: number): Response {
  const body: ApiErrorBody = { error: { code, message, ...(retryAfterSec ? { retryAfterSec } : {}) } }
  return json(body, status, retryAfterSec ? { 'retry-after': String(retryAfterSec) } : {})
}

function errorResponse(err: unknown): Response {
  if (err instanceof UpstreamError) {
    if (err.status === 400) return fail('bad_request', err.message, 400)
    if (err.status === 404) return fail('not_found', 'Not found on Arc Testnet', 404)
    if (err.status === 429) return fail('rate_limited', 'The data provider is rate limiting requests. Try again shortly.', 429, err.retryAfterSec ?? 5)
  }
  console.error('[arcbank] upstream failure:', err instanceof Error ? err.message : 'unknown')
  return fail('upstream_unavailable', 'Arc Testnet data providers are not responding right now.', 503)
}

// Per-client throttle protecting the shared upstream quota.
const hits = new Map<string, { count: number; reset: number }>()
const LIMIT = 150
function throttled(req: Request, server: { requestIP(r: Request): { address: string } | null }): number | null {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? server.requestIP(req)?.address ?? 'local'
  const now = Date.now()
  const entry = hits.get(ip)
  if (!entry || entry.reset < now) {
    hits.set(ip, { count: 1, reset: now + 60_000 })
    if (hits.size > 5000) hits.clear()
    return null
  }
  entry.count++
  return entry.count > LIMIT ? Math.ceil((entry.reset - now) / 1000) : null
}

/** Gas data is computed from chain receipts (RPC) plus the explorer's sender listing; there is no fallback. */
const chainAnswer = <T>(data: T): Answer<T> => ({
  data,
  meta: { source: 'rpc', fetchedAt: Date.now(), degraded: false, unavailable: [] },
})

const respond = <T>(answer: Answer<T>) => json({ data: answer.data, meta: answer.meta })

const server = Bun.serve({
  port: config.port,
  async fetch(req, srv) {
    if (req.method !== 'GET') return fail('bad_request', 'Read-only API', 405)
    const wait = throttled(req, srv)
    if (wait !== null) return fail('rate_limited', 'Too many requests. Slow down.', 429, wait)

    const url = new URL(req.url)
    const parts = url.pathname.split('/').filter(Boolean)

    try {
      if (parts.length === 1 && parts[0] === 'health') {
        return json({ ok: true, chainId: config.chainId, network: config.chainName })
      }
      if (parts.length === 1 && parts[0] === 'network') return respond(await provider.network())

      if (parts[0] === 'wallet' && parts[1]) {
        const raw = parts[1]
        // Lowercase passes; mixed case must carry a valid EIP-55 checksum.
        if (!isAddress(raw)) {
          return fail('invalid_address', 'Enter a valid 0x wallet address.', 400)
        }
        const address = getAddress(raw.toLowerCase())
        const cursor = url.searchParams.get('cursor')

        if (parts.length === 2) return respond(await provider.wallet(address))
        if (parts.length === 3 && parts[2] === 'transactions') return respond(await provider.transactions(address, cursor))
        if (parts.length === 3 && parts[2] === 'transfers') return respond(await provider.transfers(address, cursor))
        if (parts.length === 3 && parts[2] === 'analytics') return respond(await computeAnalytics(address))
        if (parts.length === 3 && parts[2] === 'gas') return respond(chainAnswer(await getGasSummary(address)))
        if (parts.length === 4 && parts[2] === 'gas' && parts[3] === 'transactions') {
          return respond(chainAnswer(await getGasRows(address, cursor)))
        }
      }
      return fail('not_found', 'Unknown route', 404)
    } catch (err) {
      return errorResponse(err)
    }
  },
})

console.log(`[arcbank] API listening on :${server.port} (${config.chainName}, chain ${config.chainId})`)
