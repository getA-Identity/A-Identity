#!/usr/bin/env node
/**
 * Pays one of our Stellar x402 routes with ONLY the stock x402 packages.
 *
 * mcp/scripts/x402-stellar-buyer.mjs is our own buyer: it builds the authorization entry by
 * hand on the Stellar SDK, so it proves our rail works and proves nothing about whether a
 * buyer who installed the official packages can pay it. This script is that other buyer.
 * Everything between the 402 and the paid answer is done by published code:
 *
 *   @x402/fetch                 wrapFetchWithPayment: reads the 402, retries with the payment
 *   @x402/core/client           x402Client, x402HTTPClient: picks the entry, encodes the header
 *   @x402/stellar               createEd25519Signer
 *   @x402/stellar/exact/client  ExactStellarScheme: builds and signs the transfer
 *
 * Nothing here imports from this repository, on purpose: no dist, no chain registry. If the
 * stock packages cannot pay the route, this script cannot either.
 *
 * TESTNET ONLY, and by construction rather than by a check that could be skipped: the stock
 * client is registered for `stellar:testnet` and for nothing else, so an entry naming any
 * other network is one it has no scheme for and cannot sign. A challenge that lists mainnet
 * first is still paid on testnet, or not at all.
 *
 * PREPARED OR EXECUTED. Without X402_STOCK_BUYER_SECRET this is a labeled no-op: it fetches
 * the 402, decodes it with the stock code, runs the checks the stock client would run before
 * signing, prints what it would sign, and exits 0. Nothing is signed and nothing moves.
 * That exit 0 says nothing was paid, not that the route is payable: when those checks find a
 * reason the stock client could not pay, the no-op says so and, on GitHub Actions, the run
 * carries a warning annotation.
 *
 * Usage:
 *   node scripts/x402-stellar-stock-client.mjs --url http://localhost:3399/api/x402/stellar/tools/verify_agent
 *
 * Flags:
 *   --url <url>      the paid route. Falls back to X402_STOCK_URL.
 *   --agent <id>     the agentId sent in the body. Default '#849980'.
 *
 * Env:
 *   X402_STOCK_BUYER_SECRET   an S... seed of a TESTNET account holding test USDC and its
 *                             trustline. A dedicated buyer, never a server signer. Unset
 *                             means the labeled no-op above.
 *   X402_STOCK_PACKAGES_DIR   a directory whose node_modules holds the stock packages, for
 *                             example one made with
 *                               npm install --prefix <dir> @x402/stellar @x402/fetch @x402/core
 *                             Default: resolved from this package like any other import.
 *
 * Exit code: 0 for a settled payment that was served, and for the labeled no-op. 1 for
 * anything else, including a payment that was sent and not confirmed.
 */
import { createRequire } from 'node:module'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const TESTNET = 'stellar:testnet'
const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/'

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def
}

const URL_ARG = arg('url', process.env.X402_STOCK_URL?.trim() || '')
const AGENT = arg('agent', '#849980')

/** One line on stdout, and the same line in the workflow summary when there is one. */
const lines = []
const say = (line = '') => {
  console.log(line)
  lines.push(line)
}
const finish = (code) => {
  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['```', ...lines, '```', ''].join('\n'))
    } catch {
      /* a summary we cannot write must not change the result */
    }
  }
  process.exit(code)
}
const fail = (line) => {
  say(`FAILED: ${line}`)
  finish(1)
}

if (!URL_ARG) fail('pass --url http://<host>/api/x402/stellar/tools/<tool> (or set X402_STOCK_URL)')

// ── the stock packages, and only them ────────────────────────────────────────────────
const stockDir = process.env.X402_STOCK_PACKAGES_DIR?.trim()
const stock = createRequire(stockDir ? join(resolve(stockDir), 'package.json') : import.meta.url)
const need = (id) => {
  try {
    return stock(id)
  } catch (e) {
    fail(
      `the stock package ${id} is not installed${stockDir ? ` under ${stockDir}` : ''}: ${e instanceof Error ? e.message.split('\n')[0] : e}. ` +
        'Install with: npm install --prefix <dir> @x402/stellar @x402/fetch @x402/core, then set X402_STOCK_PACKAGES_DIR=<dir>',
    )
  }
}
/** The installed version, read from the package's own manifest on disk. These packages do
 *  not export ./package.json, so it is found by walking up from the resolved entry. */
const version = (id) => {
  try {
    let dir = dirname(stock.resolve(id))
    for (let i = 0; i < 8; i++) {
      const manifest = join(dir, 'package.json')
      if (existsSync(manifest)) {
        const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
        if (pkg.name === id) return pkg.version
      }
      dir = dirname(dir)
    }
  } catch {
    /* fall through: an unreadable version is said to be unreadable, never guessed */
  }
  return 'unreadable'
}
const { x402Client, x402HTTPClient } = need('@x402/core/client')
const { wrapFetchWithPayment } = need('@x402/fetch')
const { createEd25519Signer } = need('@x402/stellar')
const { ExactStellarScheme } = need('@x402/stellar/exact/client')
const { Keypair } = need('@stellar/stellar-sdk')

say('x402 Stellar interoperability: paying with the stock packages')
say(`  @x402/core ${version('@x402/core')}, @x402/stellar ${version('@x402/stellar')}, @x402/fetch ${version('@x402/fetch')}`)
say(`  route:   ${URL_ARG}`)
say(`  network: ${TESTNET} (the only one this client is registered for)`)

const body = JSON.stringify({ agentId: AGENT })
const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body }

// ── step 1, with no key at all: is the challenge one the stock client can read? ──────
let first
try {
  first = await fetch(URL_ARG, { ...init, signal: AbortSignal.timeout(30000) })
} catch (e) {
  fail(`the route did not answer: ${e instanceof Error ? e.message : e}`)
}
if (first.status !== 402) {
  fail(`an unpaid request must answer 402, got ${first.status}: ${(await first.text()).slice(0, 300)}`)
}

// A throwaway key that never leaves this process. The stock scheme wants a signer before it
// will validate anything, and validating is all this key is ever used for.
const probe = new ExactStellarScheme(createEd25519Signer(Keypair.random().secret(), TESTNET))
let offer
const problems = []
try {
  const firstBody = await first.json().catch(() => undefined)
  const required = new x402HTTPClient(new x402Client()).getPaymentRequiredResponse((n) => first.headers.get(n), firstBody)
  say(`  402:     x402Version ${required.x402Version}, ${required.accepts.length} entr${required.accepts.length === 1 ? 'y' : 'ies'}, listed as ${required.accepts.map((a) => a.network).join(', ')}`)
  offer = required.accepts.find((a) => a.scheme === 'exact' && a.network === TESTNET)
  if (!offer) {
    problems.push(`the challenge offers no exact entry on ${TESTNET}`)
  } else {
    try {
      // The stock client's own input validation: amount, scheme, network, payTo, asset.
      probe.validateCreateAndSignPaymentInput(offer)
    } catch (e) {
      problems.push(`the stock client rejects the entry: ${e instanceof Error ? e.message : e}`)
    }
    // And the one check it makes after that, before it builds anything.
    if (!offer.extra?.areFeesSponsored) problems.push('extra.areFeesSponsored is not true, and the stock client throws without it')
  }
} catch (e) {
  problems.push(`the stock client cannot read the challenge: ${e instanceof Error ? e.message : e}`)
}

// "Would sign" only when the stock client would: an entry it refuses is one it signs nothing
// for, so that entry is printed as what was offered and the preflight line says why not.
if (offer && !problems.length) {
  say(`  would sign: transfer of ${offer.amount} base units of ${offer.asset} to ${offer.payTo}, as a Soroban authorization entry`)
  say(`  would send: PAYMENT-SIGNATURE, x402 v2, payload.transaction; fee paid by the seller (areFeesSponsored: ${String(offer.extra?.areFeesSponsored)})`)
} else if (offer) {
  say(`  offered: transfer of ${offer.amount} base units of ${offer.asset} to ${offer.payTo} (areFeesSponsored: ${String(offer.extra?.areFeesSponsored)}); the stock client would NOT sign it`)
}
for (const p of problems) say(`  preflight: ${p}`)
if (!problems.length) say('  preflight: the stock client accepts this challenge')

const secret = process.env.X402_STOCK_BUYER_SECRET?.trim()
if (!secret) {
  say('')
  say('NO-OP: X402_STOCK_BUYER_SECRET is not set. Nothing was signed, nothing was sent, nothing moved.')
  if (problems.length) {
    // Exit 0 here means "nothing was paid", not "this route is payable". A green check on a
    // scheduled run must not hide the difference, so the run carries a warning annotation.
    say('       The preflight found a reason the stock client could NOT pay this route. This run')
    say('       exits 0 because it paid nothing, not because the route is payable.')
    if (process.env.GITHUB_ACTIONS) {
      console.log(`::warning title=Stock x402 client cannot pay this route::${problems.join('; ').replace(/[\r\n]+/g, ' ')}`)
    }
  } else {
    say('       The lines above are what the stock client would do, not a payment.')
  }
  finish(0)
}

if (problems.length) fail('the preflight found a reason the stock client cannot pay; nothing was signed')

// ── step 2, with a key: the stock client pays ────────────────────────────────────────
let signer
try {
  signer = createEd25519Signer(secret, TESTNET)
} catch {
  // Never the value, and never the SDK's own message, which can echo what it was given.
  fail('X402_STOCK_BUYER_SECRET is not a Stellar secret seed')
}
say(`  buyer:   ${signer.address}`)

const client = new x402Client().register(TESTNET, new ExactStellarScheme(signer))
const httpClient = new x402HTTPClient(client)
const payingFetch = wrapFetchWithPayment(fetch, httpClient)

let paid
try {
  paid = await payingFetch(URL_ARG, { ...init, signal: AbortSignal.timeout(120000) })
} catch (e) {
  fail(`the stock client could not pay: ${e instanceof Error ? e.message : e}`)
}

const text = await paid.text()
let answer
try {
  answer = JSON.parse(text)
} catch {
  answer = undefined
}

if (paid.status === 202) {
  say(`  transaction: ${answer?.transaction ?? 'not reported'}`)
  fail('202: the payment was broadcast and is not confirmed yet. Nothing was served. Check the transaction before paying again.')
}
if (paid.status !== 200) {
  fail(`the paid request answered ${paid.status}: ${String(answer?.reason ?? answer?.error ?? text).slice(0, 400)}`)
}

let receipt
try {
  receipt = httpClient.getPaymentSettleResponse((n) => paid.headers.get(n))
} catch (e) {
  fail(`200 without a readable PAYMENT-RESPONSE receipt: ${e instanceof Error ? e.message : e}`)
}
if (!receipt.success || typeof receipt.transaction !== 'string' || !/^[0-9a-f]{64}$/.test(receipt.transaction)) {
  fail(`the receipt does not name a settled transaction: ${JSON.stringify(receipt).slice(0, 300)}`)
}
if (receipt.network !== TESTNET) fail(`the receipt names ${receipt.network}, and this client only pays on ${TESTNET}`)

say('')
say('EXECUTED on stellar:testnet (test money): the stock client paid and the route served.')
say(`  transaction: ${receipt.transaction}`)
say(`  explorer:    ${EXPLORER_TX}${receipt.transaction}`)
say(`  payer:       ${receipt.payer}`)
say(`  amount:      ${receipt.amount} base units`)
say(`  served:      HTTP 200, ${text.length} bytes`)
finish(0)
