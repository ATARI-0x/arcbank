/**
 * Gas ledger: the exact network gas fees a wallet paid as a SENDER.
 *
 * Source of truth is the transaction receipt: fee = gasUsed x effectiveGasPrice, in the 18-decimal
 * gas-token view, summed natively and converted to USDC (6 decimals) once. The explorer is used only
 * to list which transactions the wallet sent, and its own fee figure is a cross-check, never a source.
 *
 * Large histories are walked newest to oldest by a background job that persists its progress, so a
 * wallet is never reported as complete until its first transaction has been reached.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { GasBucket, GasRange, GasScanStatus, GasSummary, GasTxRow, GasWindowTotal, Page } from '../../shared/types'
import { UpstreamError } from '../lib/http'
import { exactGasToken, nativeToUsdcRaw } from '../lib/money'
import { provider } from '../providers'
import type { GasReceipt, SentTxRef } from '../providers/types'

const MAX_ROWS = 30_000
// Every explorer page request, across all scans, is spaced this far apart to protect the shared quota.
const MIN_GAP_MS = 700
const MAX_CONCURRENT_SCANS = 4
const REFRESH_MS = 20_000
const COOLDOWN_MS = 20_000
const MAX_LEDGERS_IN_MEMORY = 20
const PERSIST_EVERY_PAGES = 10
const RETRY_MISSING_LIMIT = 1500
const FIRST_RESPONSE_WAIT_MS = 4_000
const TABLE_PAGE = 25
const CACHE_DIR = process.env.GAS_CACHE_DIR ?? fileURLToPath(new URL('../../.cache/gas/', import.meta.url))
const HOUR = 3_600_000
const DAY = 24 * HOUR

/** status: 1 success, 0 failed, 2 receipt unavailable. */
interface Row {
  h: string
  /** Block timestamp, unix ms (from the explorer; receipts carry none). Null if unknown. */
  t: number | null
  b: number
  s: 0 | 1 | 2
  gu: string | null
  gp: string | null
  /** gasUsed x effectiveGasPrice, 18-decimal gas-token base units. Null when no receipt. */
  fee: string | null
  /** Explorer's own fee disagreed with the receipt. */
  mm: boolean
  /** Insertion sequence, used for a stable sort inside a block. */
  q: number
}

interface Ledger {
  address: string
  rows: Map<string, Row>
  olderCursor: string | null
  initialized: boolean
  reachedEnd: boolean
  hitLimit: boolean
  lastError: string | null
  lastRefreshedAt: number | null
  nextSeq: number
  receiptsChecked: number
  running: Promise<void> | null
  waiting: boolean
  cooldownUntil: number
  sorted: Row[] | null
  touched: number
}

const ledgers = new Map<string, Ledger>()
const loading = new Map<string, Promise<Ledger>>()

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const keyOf = (address: string) => address.toLowerCase()

/* ----------------------------- persistence ----------------------------- */

type RowTuple = [string, number | null, number, 0 | 1 | 2, string | null, string | null, string | null, 0 | 1, number]

const filePath = (address: string) => `${CACHE_DIR.replace(/\/?$/, "/")}${keyOf(address)}.json`

async function persist(l: Ledger): Promise<void> {
  try {
    await mkdir(CACHE_DIR, { recursive: true })
    const body = JSON.stringify({
      version: 1,
      address: l.address,
      olderCursor: l.olderCursor,
      initialized: l.initialized,
      reachedEnd: l.reachedEnd,
      hitLimit: l.hitLimit,
      lastRefreshedAt: l.lastRefreshedAt,
      nextSeq: l.nextSeq,
      receiptsChecked: l.receiptsChecked,
      rows: [...l.rows.values()].map((r): RowTuple => [r.h, r.t, r.b, r.s, r.gu, r.gp, r.fee, r.mm ? 1 : 0, r.q]),
    })
    const tmp = `${filePath(l.address)}.tmp`
    await writeFile(tmp, body)
    await rename(tmp, filePath(l.address))
  } catch {
    // The cache is an optimisation. A write failure must never break the response.
  }
}

function blank(address: string): Ledger {
  return {
    address,
    rows: new Map(),
    olderCursor: null,
    initialized: false,
    reachedEnd: false,
    hitLimit: false,
    lastError: null,
    lastRefreshedAt: null,
    nextSeq: 0,
    receiptsChecked: 0,
    running: null,
    waiting: false,
    cooldownUntil: 0,
    sorted: null,
    touched: Date.now(),
  }
}

async function restore(address: string): Promise<Ledger> {
  const l = blank(address)
  try {
    const parsed: unknown = JSON.parse(await readFile(filePath(address), 'utf8'))
    const p = parsed as {
      version?: number
      olderCursor?: string | null
      initialized?: boolean
      reachedEnd?: boolean
      hitLimit?: boolean
      lastRefreshedAt?: number | null
      nextSeq?: number
      receiptsChecked?: number
      rows?: RowTuple[]
    }
    if (p.version !== 1 || !Array.isArray(p.rows)) return l
    for (const [h, t, b, s, gu, gp, fee, mm, q] of p.rows) {
      l.rows.set(h.toLowerCase(), { h, t, b, s, gu, gp, fee, mm: mm === 1, q })
    }
    l.olderCursor = p.olderCursor ?? null
    l.initialized = p.initialized === true
    l.reachedEnd = p.reachedEnd === true
    l.hitLimit = p.hitLimit === true
    l.lastRefreshedAt = p.lastRefreshedAt ?? null
    l.nextSeq = p.nextSeq ?? l.rows.size
    l.receiptsChecked = p.receiptsChecked ?? 0
  } catch {
    // No cache yet, or unreadable: start fresh. Nothing is lost, it is rebuilt from the chain.
  }
  return l
}

async function getLedger(address: string): Promise<Ledger> {
  const key = keyOf(address)
  const hit = ledgers.get(key)
  if (hit) {
    hit.touched = Date.now()
    return hit
  }
  const pending = loading.get(key)
  if (pending) return pending
  const promise = restore(address)
    .then((l) => {
      if (ledgers.size >= MAX_LEDGERS_IN_MEMORY) {
        const idle = [...ledgers.values()].filter((x) => !x.running && !x.waiting).sort((a, b) => a.touched - b.touched)[0]
        if (idle) ledgers.delete(keyOf(idle.address))
      }
      ledgers.set(key, l)
      return l
    })
    .finally(() => loading.delete(key))
  loading.set(key, promise)
  return promise
}

/* ------------------------------- crawling ------------------------------ */

// Several scans can run side by side, but one shared pacer spaces their explorer requests, so a huge
// wallet slows down rather than starving a small one.
let active = 0
const queue: (() => void)[] = []
async function acquire(l: Ledger): Promise<void> {
  if (active < MAX_CONCURRENT_SCANS) {
    active++
    return
  }
  l.waiting = true
  await new Promise<void>((resolve) => queue.push(resolve))
  l.waiting = false
}
function release(): void {
  const next = queue.shift()
  if (next) next()
  else active--
}

let nextSlot = 0
async function pace(): Promise<void> {
  const now = Date.now()
  const at = Math.max(now, nextSlot)
  nextSlot = at + MIN_GAP_MS
  if (at > now) await sleep(at - now)
}

const fetchSent = async (l: Ledger, cursor: string | null): Promise<Page<SentTxRef>> => {
  await pace()
  return (await withRetry(() => provider.sentTransactions(l.address, cursor))).data
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      if (err instanceof UpstreamError && err.status === 400) throw err
      const wait = err instanceof UpstreamError && err.status === 429 ? Math.min((err.retryAfterSec ?? 5) * 1000, 20_000) : 1_500 * attempt
      if (attempt < 3) await sleep(wait)
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Provider failure')
}

function buildRow(l: Ledger, ref: SentTxRef, receipt: GasReceipt | null): Row {
  const t = ref.timestamp ? Date.parse(ref.timestamp) : NaN
  const base = { h: ref.hash, t: Number.isFinite(t) ? t : null, b: ref.blockNumber, q: l.nextSeq++ }
  if (!receipt) return { ...base, s: 2, gu: null, gp: null, fee: null, mm: false }
  const fee = receipt.gasUsed * receipt.effectiveGasPrice
  return {
    ...base,
    s: receipt.success ? 1 : 0,
    gu: receipt.gasUsed.toString(),
    gp: receipt.effectiveGasPrice.toString(),
    fee: fee.toString(),
    mm: ref.explorerFee !== null && ref.explorerFee !== fee,
  }
}

/** Adds the sender-owned, mined, not-yet-seen transactions on a page. Returns whether the page overlapped known rows. */
async function ingest(l: Ledger, items: SentTxRef[]): Promise<{ overlapped: boolean }> {
  const me = keyOf(l.address)
  let overlapped = false
  const fresh = new Map<string, SentTxRef>()
  for (const item of items) {
    const key = item.hash.toLowerCase()
    if (l.rows.has(key)) {
      overlapped = true
      continue
    }
    // Sender only, and never a pending transaction (it has paid nothing yet). Also guards against double counting.
    if (item.from !== me || item.pending || fresh.has(key)) continue
    fresh.set(key, item)
  }
  if (fresh.size > 0) {
    const { data: receipts } = await withRetry(() => provider.receipts([...fresh.keys()]))
    // A just-mined transaction can briefly lack a receipt on a lagging RPC backend. Ask once more before giving up.
    const absent = [...fresh.keys()].filter((k) => !receipts.get(k))
    if (absent.length > 0) {
      await sleep(1_200)
      const again = await withRetry(() => provider.receipts(absent)).catch(() => null)
      for (const [k, v] of again?.data ?? []) if (v) receipts.set(k, v)
    }
    for (const [key, ref] of fresh) {
      const receipt = receipts.get(key) ?? null
      if (receipt) l.receiptsChecked++
      l.rows.set(key, buildRow(l, ref, receipt))
    }
    l.sorted = null
  }
  l.initialized = true
  return { overlapped }
}

async function retryMissing(l: Ledger): Promise<void> {
  const missing = [...l.rows.values()].filter((r) => r.s === 2).slice(0, RETRY_MISSING_LIMIT)
  if (missing.length === 0) return
  const { data: receipts } = await withRetry(() => provider.receipts(missing.map((r) => r.h)))
  for (const r of missing) {
    const receipt = receipts.get(r.h.toLowerCase())
    if (!receipt) continue
    const fee = receipt.gasUsed * receipt.effectiveGasPrice
    r.s = receipt.success ? 1 : 0
    r.gu = receipt.gasUsed.toString()
    r.gp = receipt.effectiveGasPrice.toString()
    r.fee = fee.toString()
    l.receiptsChecked++
  }
  l.sorted = null
}

async function crawl(l: Ledger): Promise<void> {
  await acquire(l)
  try {
    l.lastError = null

    // 1. Re-check the newest end for transactions sent since the last visit.
    if (l.initialized) {
      let cursor: string | null = null
      for (;;) {
        const page = await fetchSent(l, cursor)
        const { overlapped } = await ingest(l, page.items)
        if (overlapped || !page.nextCursor) {
          if (!page.nextCursor && !overlapped && !l.reachedEnd) l.reachedEnd = true
          break
        }
        cursor = page.nextCursor
      }
      l.lastRefreshedAt = Date.now()
      await retryMissing(l)
    }

    // 2. Walk older history until the first transaction (or the row limit) is reached.
    let pages = 0
    while (!l.reachedEnd && !l.hitLimit) {
      const page = await fetchSent(l, l.olderCursor)
      await ingest(l, page.items)
      l.olderCursor = page.nextCursor
      if (l.lastRefreshedAt === null) l.lastRefreshedAt = Date.now()
      if (!page.nextCursor) l.reachedEnd = true
      else if (l.rows.size >= MAX_ROWS) l.hitLimit = true
      if (++pages % PERSIST_EVERY_PAGES === 0) await persist(l)
    }
  } catch (err) {
    l.lastError = err instanceof UpstreamError && err.status === 429 ? 'rate_limited' : 'provider_error'
    l.cooldownUntil = Date.now() + COOLDOWN_MS
    console.error('[arcbank] gas scan paused:', err instanceof Error ? err.message : 'unknown')
  } finally {
    release()
    await persist(l)
  }
}

function ensureJob(l: Ledger): void {
  if (l.running) return
  const now = Date.now()
  if (now < l.cooldownUntil) return
  const needsBackfill = !l.reachedEnd && !l.hitLimit
  const stale = l.lastRefreshedAt === null || now - l.lastRefreshedAt > REFRESH_MS
  if (!needsBackfill && !stale) return
  l.running = crawl(l).finally(() => {
    l.running = null
  })
}

/* ------------------------------- summary ------------------------------- */

function sortedRows(l: Ledger): Row[] {
  l.sorted ??= [...l.rows.values()].sort((a, b) => b.b - a.b || a.q - b.q)
  return l.sorted
}

const usdc = (native: bigint) => nativeToUsdcRaw(native).toString()
const iso = (ms: number) => new Date(ms).toISOString()

function scanStatus(l: Ledger, oldest: number | null, newest: number | null, missing: number): GasScanStatus {
  const fullyScanned = l.reachedEnd && !l.hitLimit
  const complete = fullyScanned && missing === 0
  let state: GasScanStatus['state'] = complete ? 'complete' : 'incomplete'
  if (l.running && !fullyScanned && !l.hitLimit && !l.lastError) state = 'scanning'
  if (l.waiting) state = 'queued'
  if (l.running && fullyScanned && missing > 0 && !l.lastError) state = 'scanning'

  let reason: GasScanStatus['reason'] = null
  let note: string | null = null
  if (l.hitLimit) {
    reason = 'row_limit'
    note = `Scan limit reached. The most recent ${l.rows.size.toLocaleString('en-US')} sent transactions are included; older ones are not.`
  } else if (l.lastError && !fullyScanned) {
    reason = 'provider_error'
    note = 'The data provider stopped responding, so history older than the oldest transaction found is not included yet. Scanning resumes automatically.'
  } else if (!fullyScanned) {
    note = 'Still scanning older history. Totals below cover only the transactions found so far.'
  } else if (missing > 0) {
    reason = 'receipts_missing'
    note = `${missing} receipt${missing === 1 ? ' is' : 's are'} unavailable from the RPC node (older receipts may be pruned, or a new one has not propagated yet) and excluded from every total, so fees are understated.`
  }
  return {
    state,
    complete,
    reason,
    note,
    transactionsFound: l.rows.size,
    oldestFound: oldest === null ? null : iso(oldest),
    newestFound: newest === null ? null : iso(newest),
    lastRefreshedAt: l.lastRefreshedAt,
  }
}

type Spec = { start: number; end: number }

function allTimeSpecs(oldest: number, now: number): Spec[] {
  const span = now - oldest
  const specs: Spec[] = []
  if (span <= 3 * DAY) {
    for (let t = Math.floor(oldest / HOUR) * HOUR; t <= now; t += HOUR) specs.push({ start: t, end: t + HOUR })
  } else if (span <= 120 * DAY) {
    for (let t = Math.floor(oldest / DAY) * DAY; t <= now; t += DAY) specs.push({ start: t, end: t + DAY })
  } else if (span <= 1100 * DAY) {
    const weekMs = 7 * DAY
    // Weeks start Monday 00:00 UTC (the epoch, 1970-01-01, was a Thursday: offset 4 days).
    const first = Math.floor((oldest - 4 * DAY) / weekMs) * weekMs + 4 * DAY
    for (let t = first; t <= now; t += weekMs) specs.push({ start: t, end: t + weekMs })
  } else {
    const d = new Date(oldest)
    let y = d.getUTCFullYear()
    let m = d.getUTCMonth()
    for (;;) {
      const start = Date.UTC(y, m, 1)
      if (start > now) break
      m++
      if (m > 11) {
        m = 0
        y++
      }
      specs.push({ start, end: Date.UTC(y, m, 1) })
    }
  }
  return specs
}

function rollingSpecs(count: number, unit: number, now: number): Spec[] {
  return Array.from({ length: count }, (_, i) => ({ start: now - (count - i) * unit, end: now - (count - i - 1) * unit }))
}

function buildSeries(rows: Row[], specs: Spec[], opts: { fullyScanned: boolean; oldest: number | null }): GasBucket[] {
  const sums = specs.map(() => ({ fee: 0n, n: 0, missing: 0 }))
  const first = specs[0]?.start ?? 0
  const last = specs[specs.length - 1]?.end ?? 0
  // Buckets are contiguous and equal-width except calendar months, so locate by search when widths differ.
  const equal = specs.every((s) => s.end - s.start === (specs[0]?.end ?? 0) - first)
  const width = (specs[0]?.end ?? 0) - first
  for (const r of rows) {
    if (r.t === null || r.t < first || r.t >= last) continue
    const at = r.t
    const idx = equal && width > 0 ? Math.floor((at - first) / width) : specs.findIndex((s) => at >= s.start && at < s.end)
    const bucket = sums[idx]
    if (!bucket) continue
    if (r.fee === null) bucket.missing++
    else {
      bucket.fee += BigInt(r.fee)
      bucket.n++
    }
  }
  return specs.map((spec, i) => {
    const b = sums[i] ?? { fee: 0n, n: 0, missing: 0 }
    const reachedBack = opts.fullyScanned || (opts.oldest !== null && opts.oldest <= spec.start)
    return {
      start: iso(spec.start),
      end: iso(spec.end),
      usdc: usdc(b.fee),
      transactions: b.n,
      known: reachedBack && b.missing === 0,
    }
  })
}

function summarise(l: Ledger, now = Date.now()): GasSummary {
  const rows = sortedRows(l)
  const fullyScanned = l.reachedEnd && !l.hitLimit
  let lifetime = 0n
  let counted = 0
  let ok = 0
  let failed = 0
  let missing = 0
  let mismatches = 0
  let oldest: number | null = null
  let newest: number | null = null
  const windows = {
    last24h: { fee: 0n, n: 0, missing: 0, since: now - DAY },
    last7d: { fee: 0n, n: 0, missing: 0, since: now - 7 * DAY },
    last30d: { fee: 0n, n: 0, missing: 0, since: now - 30 * DAY },
  }

  for (const r of rows) {
    if (r.t !== null) {
      oldest = oldest === null ? r.t : Math.min(oldest, r.t)
      newest = newest === null ? r.t : Math.max(newest, r.t)
    }
    if (r.mm) mismatches++
    if (r.fee === null) {
      missing++
      for (const w of Object.values(windows)) if (r.t !== null && r.t >= w.since) w.missing++
      continue
    }
    const fee = BigInt(r.fee)
    lifetime += fee
    counted++
    if (r.s === 1) ok++
    else failed++
    for (const w of Object.values(windows)) {
      if (r.t !== null && r.t >= w.since) {
        w.fee += fee
        w.n++
      }
    }
  }

  const windowTotal = (w: { fee: bigint; n: number; missing: number; since: number }): GasWindowTotal => ({
    usdc: usdc(w.fee),
    transactions: w.n,
    complete: (fullyScanned || (oldest !== null && oldest <= w.since)) && w.missing === 0 && l.lastRefreshedAt !== null,
  })

  const opts = { fullyScanned, oldest }
  const series: Record<GasRange, GasBucket[]> = {
    '24h': buildSeries(rows, rollingSpecs(24, HOUR, now), opts),
    '7d': buildSeries(rows, rollingSpecs(7, DAY, now), opts),
    '30d': buildSeries(rows, rollingSpecs(30, DAY, now), opts),
    all: oldest === null ? [] : buildSeries(rows, allTimeSpecs(oldest, now), { fullyScanned: true, oldest }),
  }

  return {
    address: l.address,
    scan: scanStatus(l, oldest, newest, missing),
    totals: {
      lifetime: { usdc: usdc(lifetime), transactions: counted, complete: fullyScanned && missing === 0, exact: exactGasToken(lifetime) },
      last24h: windowTotal(windows.last24h),
      last7d: windowTotal(windows.last7d),
      last30d: windowTotal(windows.last30d),
      averageUsdc: counted > 0 ? usdc(lifetime / BigInt(counted)) : null,
      successful: ok,
      failed,
      missingReceipts: missing,
    },
    verification: { receiptsChecked: l.receiptsChecked, explorerMismatches: mismatches },
    series,
    asOf: now,
  }
}

export async function getGasSummary(address: string): Promise<GasSummary> {
  const l = await getLedger(address)
  ensureJob(l)
  // First visit: give small wallets a chance to finish inside this request.
  if (!l.initialized && l.running) await Promise.race([l.running, sleep(FIRST_RESPONSE_WAIT_MS)])
  return summarise(l)
}

function toRow(r: Row): GasTxRow {
  return {
    hash: r.h,
    timestamp: r.t === null ? null : iso(r.t),
    blockNumber: r.b,
    status: r.s === 1 ? 'success' : r.s === 0 ? 'failed' : 'unknown',
    gasUsed: r.gu,
    effectiveGasPrice: r.gp,
    feeUsdc: r.fee === null ? null : usdc(BigInt(r.fee)),
    feeExact: r.fee === null ? null : exactGasToken(BigInt(r.fee)),
    receipt: r.fee === null ? 'missing' : 'ok',
  }
}

/** Newest-first page of the ledger. The cursor is "<block>:<seq>" of the last row returned. */
export async function getGasRows(address: string, cursor: string | null): Promise<Page<GasTxRow>> {
  const l = await getLedger(address)
  const rows = sortedRows(l)
  let start = 0
  if (cursor) {
    const m = /^(\d+):(\d+)$/.exec(cursor)
    if (!m) throw new UpstreamError('Invalid cursor', 400)
    const cb = Number(m[1])
    const cq = Number(m[2])
    start = rows.findIndex((r) => r.b < cb || (r.b === cb && r.q > cq))
    if (start < 0) return { items: [], nextCursor: null }
  }
  const slice = rows.slice(start, start + TABLE_PAGE)
  const lastRow = slice[slice.length - 1]
  const more = start + TABLE_PAGE < rows.length
  return { items: slice.map(toRow), nextCursor: more && lastRow ? `${lastRow.b}:${lastRow.q}` : null }
}
