/**
 * Independent check of the gas-fee analytics against raw Arc Testnet data.
 *
 *   bun run server/verify-gas.ts <address>
 *
 * It does NOT reuse the ledger code. It lists the wallet's sent transactions straight from the explorer,
 * fetches every receipt one at a time over RPC with viem, recomputes gasUsed x effectiveGasPrice, and compares
 * the totals with what the running backend (http://localhost:3001) reports.
 */
import { createPublicClient, formatUnits, getAddress, http, isAddress } from 'viem'
import { arcTestnet } from 'viem/chains'
import type { ApiResult, GasSummary, GasTxRow, Page } from '../shared/types'
import { requireChain } from '../src/onchain-facts'
import { config } from './config'

const input = process.argv[2]
if (!input || !isAddress(input)) {
  console.error('Usage: bun run server/verify-gas.ts <address>')
  process.exit(2)
}
const address = getAddress(input)
const chain = requireChain(arcTestnet.id)
const explorerApi = `${chain.explorerBase}/api/v2`
// Same RPC resolution as the backend (dedicated URL, Arc Studio proxy, or the public endpoint).
const client = createPublicClient({ chain: arcTestnet, transport: http(config.rpcUrl) })
const API = process.env.ARCBANK_API ?? 'http://localhost:3001'
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function getJson(url: string): Promise<unknown> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { accept: 'application/json' } })
    if (res.ok) return (await res.json()) as unknown
    if (res.status === 429 || res.status >= 500) {
      await sleep(2000 * (attempt + 1))
      continue
    }
    throw new Error(`${res.status} ${url}`)
  }
  throw new Error(`gave up on ${url}`)
}

/* 1. what the app says */
let summary: GasSummary | null = null  // re-read after the independent run
for (let i = 0; i < 400; i++) {
  const res = (await getJson(`${API}/wallet/${address}/gas`)) as ApiResult<GasSummary>
  summary = res.data
  if (summary.scan.state === 'complete' || (summary.scan.state === 'incomplete' && summary.scan.reason !== null)) break
  if (i % 5 === 0) console.log(`  app scan: ${summary.scan.state}, ${summary.scan.transactionsFound} txs found...`)
  await sleep(3000)
}
if (!summary) throw new Error('no summary')
const initial = summary
void initial

/* 2. independent recomputation */
interface Listed {
  hash: string
  from: string
  ts: number
  fee: bigint | null
}
const listed = new Map<string, Listed>()
let duplicates = 0
let foreign = 0
let next = ''
for (;;) {
  const page = (await getJson(`${explorerApi}/addresses/${address}/transactions?filter=from${next}`)) as {
    items: { hash: string; from: { hash: string }; timestamp: string; fee?: { value?: string } | null; status: string | null }[]
    next_page_params: Record<string, string | number> | null
  }
  for (const t of page.items) {
    if (t.from.hash.toLowerCase() !== address.toLowerCase()) {
      foreign++
      continue
    }
    if (t.status !== 'ok' && t.status !== 'error') continue
    if (listed.has(t.hash.toLowerCase())) duplicates++
    listed.set(t.hash.toLowerCase(), { hash: t.hash, from: t.from.hash, ts: Date.parse(t.timestamp), fee: t.fee?.value ? BigInt(t.fee.value) : null })
  }
  if (!page.next_page_params) break
  next = `&${Object.entries(page.next_page_params)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&')}`
  await sleep(450)
}

let total = 0n
let ok = 0
let failed = 0
let senderMismatch = 0
let unavailable = 0
let explorerFeeMismatch = 0
const w = { d1: 0n, d7: 0n, d30: 0n }
const now = Date.now()
const hashes = [...listed.keys()]
let done = 0
async function worker() {
  for (;;) {
    const h = hashes.pop()
    if (!h) return
    const tx = listed.get(h)
    if (!tx) continue
    // The load-balanced RPC can briefly lag behind the explorer, so a fresh receipt may take a moment to appear.
    let receipt = null
    for (let attempt = 0; attempt < 8 && receipt === null; attempt++) {
      receipt = await client.getTransactionReceipt({ hash: tx.hash as `0x${string}` }).catch(() => null)
      if (receipt === null) await sleep(1500)
    }
    if (receipt === null) {
      unavailable++
      continue
    }
    const fee = receipt.gasUsed * receipt.effectiveGasPrice
    if (receipt.from.toLowerCase() !== address.toLowerCase()) senderMismatch++
    if (tx.fee !== null && tx.fee !== fee) explorerFeeMismatch++
    total += fee
    if (receipt.status === 'success') ok++
    else failed++
    if (now - tx.ts <= 86_400_000) w.d1 += fee
    if (now - tx.ts <= 7 * 86_400_000) w.d7 += fee
    if (now - tx.ts <= 30 * 86_400_000) w.d30 += fee
    if (++done % 200 === 0) console.log(`  independent: ${done}/${listed.size} receipts`)
  }
}
await Promise.all([worker(), worker(), worker(), worker()])

/* 3. re-read the app at the same moment: a live wallet may have sent more transactions during the run */
for (let i = 0; i < 12; i++) {
  summary = ((await getJson(`${API}/wallet/${address}/gas`)) as ApiResult<GasSummary>).data
  if (summary.scan.transactionsFound === listed.size && summary.scan.state === 'complete') break
  await sleep(3000)
}
const appRows: GasTxRow[] = []
let cursor: string | null = null
do {
  const res = (await getJson(`${API}/wallet/${address}/gas/transactions${cursor ? `?cursor=${cursor}` : ''}`)) as ApiResult<Page<GasTxRow>>
  appRows.push(...res.data.items)
  cursor = res.data.nextCursor
} while (cursor)


/* 4. compare */
const usdcOf = (native: bigint) => formatUnits(native / 10n ** 12n, 6)
const appUsdc = (raw: string) => formatUnits(BigInt(raw), 6)

const checks: [string, boolean, string][] = [
  ['transactions sent (app rows == independent list)', appRows.length === listed.size, `${appRows.length} vs ${listed.size}`],
  ['no duplicate hashes in app rows', new Set(appRows.map((r) => r.hash.toLowerCase())).size === appRows.length, `${appRows.length} unique`],
  ['lifetime fee (exact 18-dec)', summary.totals.lifetime.exact === formatUnits(total, 18), `${summary.totals.lifetime.exact} vs ${formatUnits(total, 18)}`],
  ['lifetime fee (USDC)', appUsdc(summary.totals.lifetime.usdc) === usdcOf(total), `${appUsdc(summary.totals.lifetime.usdc)} vs ${usdcOf(total)}`],
  ['successful count', summary.totals.successful === ok, `${summary.totals.successful} vs ${ok}`],
  ['failed count', summary.totals.failed === failed, `${summary.totals.failed} vs ${failed}`],
  ['24h fee', appUsdc(summary.totals.last24h.usdc) === usdcOf(w.d1), `${appUsdc(summary.totals.last24h.usdc)} vs ${usdcOf(w.d1)}`],
  ['7d fee', appUsdc(summary.totals.last7d.usdc) === usdcOf(w.d7), `${appUsdc(summary.totals.last7d.usdc)} vs ${usdcOf(w.d7)}`],
  ['30d fee', appUsdc(summary.totals.last30d.usdc) === usdcOf(w.d30), `${appUsdc(summary.totals.last30d.usdc)} vs ${usdcOf(w.d30)}`],
  ['every sender confirmed from receipt.from', senderMismatch === 0, `${senderMismatch} mismatches`],
  ['receipts unavailable: app and independent run agree (0 expected)', summary.totals.missingReceipts === unavailable, `app ${summary.totals.missingReceipts} vs independent ${unavailable}`],
]

console.log(`\nWallet ${address}`)
console.log(`scan: ${summary.scan.state}, complete=${summary.scan.complete}, found=${summary.scan.transactionsFound}`)
console.log(`explorer listed ${listed.size} sent txs (duplicates ${duplicates}, foreign-sender rows skipped ${foreign})`)
console.log(`explorer-reported fee disagreed with receipt on ${explorerFeeMismatch} txs; app reports ${summary.verification.explorerMismatches}`)
console.log(`bucket sums: 24h series ${summary.series['24h'].length}, 7d ${summary.series['7d'].length}, 30d ${summary.series['30d'].length}, all ${summary.series.all.length}`)
const sumBuckets = (range: keyof GasSummary['series']) => summary.series[range].reduce((s, b) => s + BigInt(b.usdc), 0n).toString()
const bucketDiff = BigInt(sumBuckets('all')) - BigInt(summary.totals.lifetime.usdc)
console.log(`all-time buckets sum vs lifetime: diff ${bucketDiff} micro-USDC (each bucket truncates to 6 decimals, allowed up to ${summary.series.all.length})`)
checks.push(['all-time chart buckets add up to lifetime (within truncation)', bucketDiff <= 0n && -bucketDiff <= BigInt(summary.series.all.length), `${bucketDiff}`])
let failedChecks = 0
for (const [name, pass, detail] of checks) {
  if (!pass) failedChecks++
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  [${detail}]`)
}
console.log(failedChecks === 0 ? '\nALL CHECKS PASSED' : `\n${failedChecks} CHECK(S) FAILED`)
process.exit(failedChecks === 0 ? 0 : 1)
