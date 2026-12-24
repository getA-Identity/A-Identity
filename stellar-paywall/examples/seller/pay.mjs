// A test buyer built on the stock x402 client, to see one payment go through.
//
// TESTNET by default. There it wants a THROWAWAY key: create an account at
// https://lab.stellar.org/account/create (testnet, fund with friendbot), add a USDC
// trustline and get test USDC from https://faucet.circle.com.
//
// MAINNET (STELLAR_NETWORK=stellar:pubnet) moves real USDC. It pays there only when every
// line below holds, and otherwise stops with "Nothing was paid.":
//   - the argument --i-understand-real-money is given
//   - EXPECT_PAY_TO names the account you mean to pay
//   - STELLAR_RPC_URL names a mainnet Soroban RPC (the stock client has no default there)
//   - one unpaid request shows exactly one offer in USDC on stellar:pubnet to that
//     account, at or under MAX_PRICE_USD (default 0.05, and never above 1)
// It prints what it is about to pay, then holds the stock client to that same offer with
// a policy, a spend cap and a last check before the payment is signed. If the seller says
// the payment is broadcast and not confirmed yet, it repeats the same request with the
// same payment, as the kit asks; it never signs a second payment in one run.
//
// The same checks can be tried with test money first: set EXPECT_PAY_TO on testnet and
// the offer is checked the same way before the throwaway key signs.
import { x402Client, x402HTTPClient } from '@x402/core/client'
import { decodePaymentRequiredHeader } from '@x402/core/http'
import { wrapFetchWithPayment } from '@x402/fetch'
import { USDC_PUBNET_ADDRESS, USDC_TESTNET_ADDRESS, createEd25519Signer } from '@x402/stellar'
import { ExactStellarScheme } from '@x402/stellar/exact/client'

const TESTNET = 'stellar:testnet'
const PUBNET = 'stellar:pubnet'
const REAL_MONEY_FLAG = '--i-understand-real-money'
const USDC_UNITS = 10_000_000n // USDC on Stellar has 7 decimals
const HARD_CEILING_UNITS = 1n * USDC_UNITS // this buyer never pays more than 1 USDC

/** Stops before anything was signed. */
function refuse(message) {
  console.error(`${message} Nothing was paid.`)
  process.exit(1)
}

/** A decimal number of dollars with at most 7 decimals, as base units. Null when it is not one. */
function usdToUnits(text) {
  if (!/^\d{1,9}(\.\d{1,7})?$/.test(text)) return null
  const [whole, fraction = ''] = text.split('.')
  return BigInt(whole) * USDC_UNITS + BigInt(fraction.padEnd(7, '0'))
}

function unitsToUsd(units) {
  const digits = units.toString().padStart(8, '0')
  const fraction = digits.slice(-7).replace(/0+$/, '')
  return fraction ? `${digits.slice(0, -7)}.${fraction}` : digits.slice(0, -7)
}

/** A value the seller or the environment sent, made safe to print: quoted, one line, bounded. */
const shown = (value) => JSON.stringify(String(value ?? '')).slice(0, 90)

const args = process.argv.slice(2)
const unknownFlag = args.find((a) => a.startsWith('--') && a !== REAL_MONEY_FLAG)
if (unknownFlag) refuse(`Unknown argument ${shown(unknownFlag)}.`)
const realMoney = args.includes(REAL_MONEY_FLAG)
const url = args.find((a) => !a.startsWith('--')) || `http://localhost:${process.env.PORT || 4021}/weather`

const network = process.env.STELLAR_NETWORK || TESTNET
if (network !== TESTNET && network !== PUBNET) {
  refuse(`This test buyer pays on ${TESTNET}, and on ${PUBNET} only with ${REAL_MONEY_FLAG}. STELLAR_NETWORK is ${shown(network)}.`)
}
if (network === PUBNET && !realMoney) {
  refuse(`STELLAR_NETWORK is ${PUBNET}, which moves real USDC. This buyer pays there only with the argument ${REAL_MONEY_FLAG}.`)
}
if (network === TESTNET && realMoney) {
  console.error(`note: ${REAL_MONEY_FLAG} changes nothing on ${TESTNET}. Set STELLAR_NETWORK=${PUBNET} to pay on mainnet.`)
}

const secret = process.env.BUYER_SECRET
if (!secret) {
  console.error(
    network === PUBNET
      ? 'BUYER_SECRET is not set. Nothing was paid.'
      : 'BUYER_SECRET is not set. Nothing was paid. Use a throwaway testnet key.',
  )
  process.exit(1)
}
// Named, never echoed: the value of a malformed key is not printed and reaches no error text.
const NOT_A_SEED = 'BUYER_SECRET is set but is not a Stellar secret seed (S...). Its value was not printed.'
if (!/^S[A-Z2-7]{55}$/.test(secret)) refuse(NOT_A_SEED)

const expectPayTo = (process.env.EXPECT_PAY_TO || '').trim()
const rpcUrl = (process.env.STELLAR_RPC_URL || '').trim()
const explorer = `https://stellar.expert/explorer/${network === PUBNET ? 'public' : 'testnet'}`

// The offer check. Always on mainnet; on testnet when EXPECT_PAY_TO is set. One request
// that carries no payment reads the price, and the run stops unless it is the one offer it
// was told to expect.
let checked = null
let capText = null
if (network === PUBNET || expectPayTo) {
  if (!expectPayTo) refuse('EXPECT_PAY_TO is not set. On mainnet this buyer pays only the account you name there.')
  if (!/^G[A-Z2-7]{55}$/.test(expectPayTo)) refuse('EXPECT_PAY_TO is not a Stellar account id (G...).')

  capText = (process.env.MAX_PRICE_USD || '0.05').trim()
  const cap = usdToUnits(capText)
  if (cap === null || cap <= 0n) refuse('MAX_PRICE_USD must be a positive number of dollars with at most 7 decimals, like 0.05.')
  if (cap > HARD_CEILING_UNITS) refuse('MAX_PRICE_USD is above 1. This buyer never pays more than 1 USDC for one request.')

  if (network === PUBNET) {
    let rpcOk = false
    try {
      rpcOk = new URL(rpcUrl).protocol === 'https:'
    } catch {
      rpcOk = false
    }
    if (!rpcOk) {
      refuse(
        'STELLAR_RPC_URL is not set to an https URL. The stock x402 client has no default Soroban RPC on mainnet and cannot build the payment without one (providers: https://developers.stellar.org/docs/data/apis/rpc/providers).',
      )
    }
  }

  const usdc = network === PUBNET ? USDC_PUBNET_ADDRESS : USDC_TESTNET_ADDRESS
  let first
  try {
    first = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  } catch {
    refuse(`The seller at ${url} could not be reached.`)
  }
  if (first.status !== 402) refuse(`The seller answered an unpaid request with HTTP ${first.status}, not 402, so there is no price to check.`)
  const header = first.headers.get('payment-required')
  if (!header) refuse('The 402 answer carries no PAYMENT-REQUIRED header.')
  let offered
  try {
    offered = decodePaymentRequiredHeader(header)
  } catch {
    refuse('The PAYMENT-REQUIRED header could not be decoded.')
  }
  if (offered?.x402Version !== 2) refuse(`The offer is x402 version ${shown(offered?.x402Version)}. This buyer reads version 2 only.`)
  const offers = Array.isArray(offered.accepts) ? offered.accepts : []

  /** Why an offer is not the one to pay, or null when it is. */
  const problemWith = (o) => {
    if (o?.scheme !== 'exact') return `scheme is ${shown(o?.scheme)}, not "exact"`
    if (o.network !== network) return `network is ${shown(o.network)}, not "${network}"`
    if (o.asset !== usdc) return `asset is ${shown(o.asset)}, not USDC on this network (${usdc})`
    if (o.payTo !== expectPayTo) return `payTo is ${shown(o.payTo)}, not EXPECT_PAY_TO (${expectPayTo})`
    if (typeof o.amount !== 'string' || !/^\d{1,18}$/.test(o.amount) || BigInt(o.amount) <= 0n) return `amount is ${shown(o.amount)}, not a positive whole number of base units`
    if (BigInt(o.amount) > cap) return `price is ${unitsToUsd(BigInt(o.amount))} USDC, above MAX_PRICE_USD (${unitsToUsd(cap)})`
    return null
  }
  const good = offers.filter((o) => problemWith(o) === null)
  if (good.length !== 1) {
    const why = offers.length === 0 ? ['the 402 lists no offers'] : offers.slice(0, 5).map((o, i) => `offer ${i + 1}: ${problemWith(o) ?? 'acceptable'}`)
    refuse(`Expected exactly one acceptable offer and found ${good.length} of ${offers.length} (${why.join('; ')}).`)
  }
  checked = { scheme: 'exact', network, asset: good[0].asset, payTo: good[0].payTo, amount: good[0].amount }
  console.error(`About to pay ${unitsToUsd(BigInt(checked.amount))} USDC (${checked.amount} base units) to ${checked.payTo} on ${network} for ${url}`)
}

let signer
try {
  signer = createEd25519Signer(secret, network)
} catch {
  refuse(NOT_A_SEED)
}

// The stock client has a default Soroban RPC on testnet and none on mainnet.
const client = new x402Client().register(network, new ExactStellarScheme(signer, network === PUBNET ? { url: rpcUrl } : undefined))

// With a checked offer, the stock client is held to it three ways: a policy drops every
// other offer, the spend cap is lowered to MAX_PRICE_USD, and a hook stops the payment
// before it is signed if the selected offer is not that one.
let signed = false
let sentPayment = null
if (checked) {
  const isChecked = (o) =>
    o?.scheme === checked.scheme && o.network === checked.network && o.asset === checked.asset && o.payTo === checked.payTo && o.amount === checked.amount
  client.setSpendControls({ maxAmountPerPayment: `$${capText}` })
  client.registerPolicy((_version, offers) => offers.filter(isChecked))
  client.onBeforePaymentCreation(async ({ selectedRequirements }) =>
    isChecked(selectedRequirements) ? undefined : { abort: true, reason: 'the offer changed after it was checked' },
  )
  client.onAfterPaymentCreation(async ({ paymentPayload }) => {
    signed = true
    sentPayment = paymentPayload
  })
}

const pay = wrapFetchWithPayment(fetch, client)

/** A payment was signed and may have reached the seller. From here its outcome is not known. */
function unknownOutcome(detail) {
  console.error(
    `The request failed after a payment was signed: ${detail}. Whether it settled is not known from here. Do not run this buyer again before reading the receiving account: ${explorer}/account/${checked.payTo}`,
  )
  process.exit(1)
}
const detailOf = (error) => (error instanceof Error ? error.message : 'unknown error').replace(/\s+/g, ' ').slice(0, 300)

let res
if (checked) {
  try {
    res = await pay(url)
  } catch (error) {
    if (!signed) refuse(`The payment was not created: ${detailOf(error)}.`)
    unknownOutcome(detailOf(error))
  }
  // Broadcast and not confirmed yet: the kit answers 503 with Retry-After and asks for the
  // same request with the same payment header. Running this buyer again would sign a new
  // payment instead, so the repeat happens here, bounded, and signs nothing.
  const sameHeader = sentPayment ? new x402HTTPClient(client).encodePaymentSignatureHeader(sentPayment) : null
  const giveUpAt = Date.now() + 200_000
  while (sameHeader && res.status === 503 && Date.now() < giveUpAt) {
    const answer = await res.clone().json().catch(() => null)
    if (answer?.error !== 'settlement_pending' && answer?.error !== 'settlement_in_progress') break
    const waitSeconds = Math.min(Math.max(Number(res.headers.get('retry-after')) || 5, 1), 30)
    console.error(`The seller says the payment is not confirmed yet (${answer.error}). Repeating the same request with the same payment in ${waitSeconds} s. No new payment is signed.`)
    await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000))
    try {
      res = await fetch(url, { headers: sameHeader, signal: AbortSignal.timeout(90_000) })
    } catch (error) {
      unknownOutcome(detailOf(error))
    }
  }
} else {
  res = await pay(url)
}

const receiptHeader = res.headers.get('x-paywall-receipt')
console.log(
  JSON.stringify(
    {
      status: res.status,
      retryAfter: res.headers.get('retry-after'),
      body: await res.json().catch(() => null),
      receipt: receiptHeader ? JSON.parse(Buffer.from(receiptHeader, 'base64').toString('utf8')) : null,
    },
    null,
    2,
  ),
)
if (checked && !res.ok) {
  console.error(
    `The seller answered HTTP ${res.status} to the paid request. The body above says whether the payment was charged. While it says settlement_pending or settlement_unresolved, do not run this buyer again: a new run signs a new payment. The receiving account: ${explorer}/account/${checked.payTo}`,
  )
}
process.exit(res.ok ? 0 : 1)
