/**
 * The seller side of the Stellar x402 rail.
 *
 * Sibling of x402-3009/, not a fork of it. What is shared is imported; what is different
 * is different because the platform is, and each difference is named rather than left as
 * an apparent omission.
 *
 * ## Three things this rail does NOT have, and why
 *
 * **No domain proving.** x402-3009/domain.ts exists because an EIP-3009 token carries its
 * own EIP-712 domain, some tokens will not tell you their `version()`, and signing against
 * a guessed domain produces an authorization nobody can settle. None of that exists here.
 * The buyer signs a Soroban authorization ENTRY, whose preimage is fixed by the protocol
 * rather than by the token, so there is nothing per-token to prove and no 503 branch for
 * an unprovable domain. Its absence is a property of the chain, not an unfinished job.
 *
 * **No settlement fee, and this is a CHOICE rather than a free lunch.** The EIP-3009 rails
 * charge a disclosed fee because broadcasting costs real gas: 0.0000046 ETH on Robinhood
 * Chain, 0.00000207 on Arbitrum One. A Stellar settlement measured 22,973 stroops, or
 * 0.0022973 XLM (tx 37d52f31..., testnet).
 *
 * An earlier version of this comment called that "several orders of magnitude under the
 * cheapest thing we sell" and an adversarial review took it apart, correctly. Do the
 * arithmetic instead of the adjective: the cheapest tool is verify_agent at $0.001, so the
 * BREAK-EVEN is XLM at $0.4353. At $0.30 a settlement already costs 69 percent of that
 * sale. XLM has traded above the break-even before, so this is a price move rather than a
 * hypothetical. "Several orders of magnitude" would need XLM near $0.0004.
 *
 * And a second correction on top of the first. The original said "we have no price feed we
 * verify and will not invent one", two lines before asserting a USD ratio, which is the
 * same claim in disguise. Worse, the premise was wrong: there IS a price feed we can
 * verify, and it is on the very ledger this rail settles on. The Stellar DEX order book for
 * XLM against Circle's USDC, read from pubnet Horizon on 2026-08-15, had a best bid of
 * 0.1587048 USDC per XLM. That makes one settlement $0.000365, which is 36 percent of a
 * $0.001 sale. Same order of magnitude, not several.
 *
 * We still charge nothing, for a reason that survives being stated plainly: the absolute
 * amount is a third of a cent, we are absorbing it deliberately, and a per-call line item
 * on a sub-cent sale costs more in explanation than it recovers. What we may not do is tell
 * a buyer it is negligible, and what we may not do now that we know the feed exists is
 * claim we cannot price it. If XLM approaches $0.4353 this decision gets revisited rather
 * than discovered.
 *
 * And a third correction, which is why every number in the two paragraphs above now has a
 * live counterpart. All of it was arithmetic done by hand on a day, written into a comment,
 * and thereafter unobservable: "0.1587048 on 2026-08-15" is exactly the kind of figure that
 * goes stale silently while still reading as current. x402-stellar/economics.ts runs the
 * same sum against the live order book and the fee the ledger last actually charged us, and
 * GET /api/x402/stellar/status publishes it per network under `economics`. The prose here is
 * the reasoning; that endpoint is the number. When they disagree, the endpoint is right.
 *
 * **A minimum value floor, and a smaller one than the EVM rails carry.** This paragraph
 * used to say there was none, on the reasoning that a floor exists to cover gas and there is
 * no fee to cover here. Both halves were wrong. There IS a fee, we simply absorb it, as the
 * paragraph above now says; and a floor is configured, enforced, and published. It defaults
 * to 0.0001 USD, refuses with `below_minimum`, and appears in the facilitator's /supported
 * body as minAmountRequired. What is true is that it sits far below the cheapest thing we
 * sell rather than at the settlement cost, which is a decision about dust and not about gas.
 *
 * ## What is shared
 *
 * The four base prices are IMPORTED from x402-3009/rail.js rather than restated. Three
 * rails already sell these tools and the prices are pinned across them by test; a fourth
 * copy would be a fourth thing that must agree.
 */
import { getChain, getChainById, tokenUnits, type ChainDescriptor, type SettlementToken } from '../chains/index.js'
import type { StellarLimits, StellarRequirements, StellarSettleDeps, StellarSettleSuccess } from './settle.js'
import { redeemStellarPayment, schemeOf, settleStellarPayment } from './settle.js'
import { loadStellarSettlements, type StellarSettlementRecord } from '../storage.js'
import { stellarAccounting, stellarSettlementKind, stellarSettlementUsd, type StellarAccounting, type StellarSettlementKind } from './accounting.js'
import { agentPassport, reputationScore, riskCheck, verifyAgent, type TxContext } from '../asp/tools.js'
import { feePayerEnvVar, stellarFeePayer, networkPassphrase } from '../chains/stellar/client.js'
import { isAccountId, isContractId } from '../chains/stellar/strkey.js'
import { stellar8004SaleIdentity } from '../chains/stellar/stellar8004.js'
import { RAIL_BASE_PRICES_USD, RAIL_TOOLS, RAIL_TOOL_CARDS, type RailToolName } from '../x402-3009/rail.js'
import { parseJsonBounded } from '../lib/json-text.js'

export { RAIL_BASE_PRICES_USD, RAIL_TOOL_CARDS, RAIL_TOOLS }
export type { RailToolName }

/**
 * Which party assembles the transaction, pays the network fee, and submits it.
 *
 * `buyer` is not a configurable choice like the other two: it is what a settlement records
 * when the payment arrived already made, from a vault or a wallet that broadcast it itself.
 * It lives in the same union so the proof page cannot report a fee we did not pay.
 */
export type Broadcaster = 'self' | 'oz' | 'buyer'

export type StellarRailStatus = {
  configured: boolean
  /** CAIP-2 of the settlement network. */
  network: string
  /** Registry slug, null when unresolvable. */
  chain: string | null
  token: SettlementToken | null
  /** The G... account that receives payment. */
  payTo: string | null
  broadcaster: Broadcaster
  /** True when the chosen broadcaster actually has what it needs to broadcast. */
  broadcasterReady: boolean
  /** When true, /settle accepts any payTo. Off by default: settling costs us the fee. */
  publicSettle: boolean
  /** G... accounts we will settle for besides our own. Lowercasing would corrupt a
   *  StrKey, so unlike the EVM allowlist these are compared exactly as written. */
  allowedPayTo: string[]
  reason?: string
}

/**
 * Every network this rail is configured to sell on, in configured order. The first is the
 * default when a request names none. Mirrors X402_3009_NETWORKS deliberately: an operator
 * who has configured one rail should be able to guess the other.
 */
export function stellarRailNetworks(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.X402_STELLAR_NETWORKS?.trim() || env.X402_STELLAR_NETWORK?.trim() || ''
  return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))]
}

/** The SEP-41 token this rail settles in on a chain. */
export function stellarRailToken(
  chain: ChainDescriptor,
  env: NodeJS.ProcessEnv = process.env,
): SettlementToken | null {
  const wanted = env.X402_STELLAR_ASSET_SYMBOL?.trim()
  const usable = (chain.settlementTokens ?? []).filter((t) => t.authorization === 'soroban-auth')
  if (!usable.length) return null
  if (wanted) return usable.find((t) => t.symbol.toLowerCase() === wanted.toLowerCase()) ?? null
  return usable[0]
}

/** Which broadcaster is configured, and whether it can actually broadcast. */
export function stellarBroadcaster(
  chain: ChainDescriptor | null,
  env: NodeJS.ProcessEnv = process.env,
): { broadcaster: Broadcaster; ready: boolean; reason?: string } {
  const asked = env.X402_STELLAR_FACILITATOR?.trim().toLowerCase()
  // Resolved through the SAME function the signing path uses, not by testing a string for
  // emptiness. The previous version reported ready:true for any non-empty value, so an
  // EVM hex key in the Stellar variable made the rail sell and then fail to settle every
  // sale: readiness and signing were answering different questions.
  const feePayer = chain ? stellarFeePayer(chain, env) : null
  const feePayerVar = chain ? feePayerEnvVar(chain) : 'the fee payer'
  const ozKey = chain ? ozApiKey(chain, env) : null

  if (asked === 'oz') {
    return ozKey
      ? { broadcaster: 'oz', ready: true }
      : { broadcaster: 'oz', ready: false, reason: `X402_STELLAR_FACILITATOR=oz but ${ozKeyVar(chain)} is unset` }
  }
  if (asked === 'self') {
    return feePayer
      ? { broadcaster: 'self', ready: true }
      : {
          broadcaster: 'self',
          ready: false,
          reason: `X402_STELLAR_FACILITATOR=self but no usable fee payer is configured. Set ${feePayerVar} or ${chain?.signerEnvVar ?? 'the chain signer'} to a Stellar S... secret seed; a value that is present but malformed counts as absent.`,
        }
  }

  // Unset: prefer running the rail ourselves, because that is the product claim on every
  // other chain. Fall back to OZ only when we genuinely cannot broadcast.
  if (feePayer) return { broadcaster: 'self', ready: true }
  if (ozKey) return { broadcaster: 'oz', ready: true }
  return {
    broadcaster: 'self',
    ready: false,
    reason: 'no fee payer and no OpenZeppelin Channels key, so nothing can broadcast',
  }
}

/** Which variable holds the OZ key for this network. Two, never one plus a switch. */
export function ozKeyVar(chain: ChainDescriptor | null): string {
  return chain?.caip2 === 'stellar:pubnet' ? 'X402_STELLAR_PUBNET_OZ_KEY' : 'X402_STELLAR_TESTNET_OZ_KEY'
}

/**
 * Which variable holds the receiving account for this network, mirroring ozKeyVar and
 * feePayerEnvVar. A G... address is per-NETWORK state, not a universal identifier the
 * way an EVM 0x address is: the testnet payTo exists with a USDC trustline on testnet
 * and simply does not exist on pubnet, so one global variable cannot serve two networks
 * unless someone funds the same account on both. The per-network variable wins when
 * set; X402_STELLAR_PAYTO stays the shared fallback so a single-network deployment
 * keeps working untouched.
 */
export function payToEnvVar(chain: ChainDescriptor | null): string {
  return chain?.caip2 === 'stellar:pubnet' ? 'X402_STELLAR_PUBNET_PAYTO' : 'X402_STELLAR_TESTNET_PAYTO'
}

export function ozApiKey(chain: ChainDescriptor, env: NodeJS.ProcessEnv = process.env): string | null {
  return env[ozKeyVar(chain)]?.trim() || null
}

/** The OZ Channels endpoint for this network, when that path is in use. */
export function ozFacilitatorUrl(chain: ChainDescriptor, env: NodeJS.ProcessEnv = process.env): string {
  const override = env.X402_STELLAR_OZ_URL?.trim()
  if (override) return override
  return chain.caip2 === 'stellar:pubnet'
    ? 'https://channels.openzeppelin.com/x402'
    : 'https://channels.openzeppelin.com/x402/testnet'
}

/**
 * The OZ Relayer's DIRECT Channels endpoint for this network: the fee-sponsoring relay that
 * takes `{ params: { func, auth } }` or `{ params: { xdr } }` and broadcasts from its own
 * channel accounts. Same relayer as the x402 facilitator above, a different plugin on it, and
 * the same key (`ozKeyVar`) authenticates against both; verified 2026-09-19, when a bogus
 * getTransaction answered an authenticated "Transaction not found" rather than 401.
 *
 * The passkey endpoints under /api/stellar/passkey/ post here on the smart-account kit's
 * behalf, which is why the host lives in this one place beside its sibling and nowhere else.
 */
export function ozRelayerUrl(chain: ChainDescriptor, env: NodeJS.ProcessEnv = process.env): string {
  const override = env.X402_STELLAR_OZ_RELAYER_URL?.trim()
  if (override) return override
  return chain.caip2 === 'stellar:pubnet'
    ? 'https://channels.openzeppelin.com/'
    : 'https://channels.openzeppelin.com/testnet/'
}

/**
 * Resolve the rail for one network.
 *
 * A network we do not sell on resolves to unconfigured rather than falling back silently:
 * settling on a chain the seller did not choose would be worse than refusing.
 */
export function stellarRailStatus(
  env: NodeJS.ProcessEnv = process.env,
  network?: string,
): StellarRailStatus {
  const configuredIds = stellarRailNetworks(env)
  const wanted = network?.trim()
  let requested = configuredIds[0] ?? ''
  if (wanted) {
    const match = configuredIds.find((id) => {
      const c = getChain(id) ?? getChainById(id)
      return id === wanted || c?.caip2 === wanted || c?.id === wanted
    })
    requested = match ?? wanted
  }
  const chain = requested ? (getChain(requested) ?? getChainById(requested) ?? null) : null
  const configuredHere =
    !wanted ||
    configuredIds.some((id) => {
      const c = getChain(id) ?? getChainById(id)
      return c && chain && c.caip2 === chain.caip2
    })

  const payToRaw = (chain ? env[payToEnvVar(chain)]?.trim() : undefined) || env.X402_STELLAR_PAYTO?.trim() || ''
  const payTo = isAccountId(payToRaw) ? payToRaw : null
  const b = stellarBroadcaster(chain, env)
  const base = {
    network: requested,
    chain: chain?.id ?? null,
    token: null,
    payTo,
    broadcaster: b.broadcaster,
    broadcasterReady: b.ready,
    publicSettle: env.X402_STELLAR_PUBLIC_SETTLE === 'true',
    // Split and trimmed, never lowercased. A StrKey is case-significant base32 and
    // .toLowerCase() would turn every allowlisted account into a string that matches
    // nothing, which is the kind of guard that looks present and does nothing.
    allowedPayTo: (env.X402_STELLAR_ALLOWED_PAYTO ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter((a) => isAccountId(a)),
  }

  if (!requested) {
    return {
      ...base,
      configured: false,
      reason:
        'Stellar x402 rail not configured: set X402_STELLAR_NETWORKS to one or more CAIP-2 ids of Stellar chains that declare a soroban-auth settlement token',
    }
  }
  if (!configuredHere) {
    return {
      ...base,
      configured: false,
      reason: `this rail does not sell on '${requested}'. Configured networks: ${configuredIds.join(', ') || 'none'}`,
    }
  }
  if (!chain) return { ...base, configured: false, reason: `'${requested}' is not a chain in the registry` }
  if (chain.ecosystem !== 'stellar') {
    return {
      ...base,
      chain: chain.id,
      network: chain.caip2,
      configured: false,
      reason: `${chain.id} is an ${chain.ecosystem} chain. The EIP-3009 rail serves those; this one is Soroban only.`,
    }
  }

  const token = stellarRailToken(chain, env)
  if (!token) {
    return {
      ...base,
      chain: chain.id,
      network: chain.caip2,
      configured: false,
      reason: `${chain.id} declares no soroban-auth settlement token, so it cannot host this rail`,
    }
  }
  if (!isContractId(token.address)) {
    return {
      ...base,
      chain: chain.id,
      network: chain.caip2,
      token,
      configured: false,
      reason: `${chain.id}'s settlement token address is not a Soroban contract id, so nothing may be signed against it`,
    }
  }
  if (!payTo) {
    return {
      ...base,
      chain: chain.id,
      network: chain.caip2,
      token,
      configured: false,
      reason: `Stellar x402 rail not configured: set ${payToEnvVar(chain)} (or the shared X402_STELLAR_PAYTO fallback) to a G... account that exists on THIS network and already holds a trustline for the settlement asset`,
    }
  }
  if (!b.ready) {
    return { ...base, chain: chain.id, network: chain.caip2, token, configured: false, reason: b.reason }
  }
  return { ...base, configured: true, chain: chain.id, network: chain.caip2, token, payTo }
}

/** Unconfigured means 501, never a free serve. Same rule as every other rail here. */
export function stellarRailPaywallGate(
  status: StellarRailStatus,
): { ok: true } | { ok: false; httpStatus: 501; body: { error: string; reason?: string } } {
  if (status.configured) return { ok: true }
  return {
    ok: false,
    httpStatus: 501,
    body: { error: 'Stellar x402 rail not configured', ...(status.reason ? { reason: status.reason } : {}) },
  }
}

/**
 * The economic guards, in the units Stellar actually uses.
 *
 * Stroops, not wei, and LEDGERS, not seconds. A Soroban fee is quoted by the simulation
 * itself, so unlike the EVM rail there is no gas price to multiply and no estimate to be
 * wrong about: the ceiling compares a real number against a real number.
 *
 * The defaults are sized against a measurement rather than a guess. One settlement on
 * stellar:testnet cost 22,973 stroops, so a 1,000,000 stroop ceiling (0.1 XLM) is about
 * 43 times a normal settlement, high enough that ordinary variation never trips it and low
 * enough that a runaway costs a tenth of an XLM. The daily budget is 100 of those.
 */
export function stellarRailLimits(
  status: StellarRailStatus,
  env: NodeJS.ProcessEnv = process.env,
): StellarLimits {
  const decimals = status.token?.decimals ?? 7
  return {
    minValue: tokenUnits(decimals, num(env, 'X402_STELLAR_MIN_VALUE_USD', STELLAR_DEFAULTS.minValueUsd)),
    maxValue: tokenUnits(decimals, num(env, 'X402_STELLAR_MAX_VALUE_USD', STELLAR_DEFAULTS.maxValueUsd)),
    expiryHeadroomLedgers: Math.round(
      num(env, 'X402_STELLAR_EXPIRY_HEADROOM_LEDGERS', STELLAR_DEFAULTS.expiryHeadroomLedgers),
    ),
    maxFeeStroops: big(env, 'X402_STELLAR_MAX_FEE_STROOPS', STELLAR_DEFAULTS.maxFeeStroops),
    dailyFeeStroops: big(env, 'X402_STELLAR_DAILY_FEE_STROOPS', STELLAR_DEFAULTS.dailyFeeStroops),
  }
}

const STELLAR_DEFAULTS = {
  /** Base units, so a payment cannot be smaller than the fee it costs us to settle. */
  minValueUsd: 0.0001,
  maxValueUsd: 1,
  /** About a minute of ledgers. In ledgers because the field is a ledger number. */
  expiryHeadroomLedgers: 12,
  maxFeeStroops: 1_000_000n,
  dailyFeeStroops: 100_000_000n,
} as const

function num(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

function big(env: NodeJS.ProcessEnv, key: string, fallback: bigint): bigint {
  const raw = env[key]?.trim()
  if (!raw) return fallback
  try {
    const v = BigInt(raw)
    return v >= 0n ? v : fallback
  } catch {
    return fallback
  }
}

/** The price of a tool on this rail: the base price, and nothing added to it. */
export function stellarRailPriceUsd(tool: RailToolName): { baseUsd: number; totalUsd: number } {
  const baseUsd = RAIL_BASE_PRICES_USD[tool]
  return { baseUsd, totalUsd: baseUsd }
}

export function stellarRailResource(tool: RailToolName): string {
  return `/api/x402/stellar/tools/${tool}`
}

/** Base units of the settlement token for a USD price. Stellar SACs are 7 decimals. */
export function stellarAmountRaw(tool: RailToolName, token: SettlementToken): bigint {
  return tokenUnits(token.decimals, stellarRailPriceUsd(tool).totalUsd)
}

/**
 * In which order the challenge lists the networks it sells on.
 *
 * `configured` is what this rail has always done and stays the default: the network the
 * request resolved to first, then the rest in X402_STELLAR_NETWORKS order. `mainnet-first`
 * lists every non-testnet network before any testnet one, which is what a stock
 * @x402/stellar client registered for `stellar:*` needs in order to pay on mainnet: the
 * reference client takes the FIRST entry it has a scheme for, so the order of this list is
 * the seller's statement of which network it wants paid on.
 *
 * Opt-in through X402_STELLAR_CHALLENGE_ORDER rather than switched on, because the order is
 * an answer existing buyers already read: mcp/scripts/x402-stellar-buyer.mjs pays
 * `accepts[0]`, so flipping the default would move that buyer from testnet to mainnet
 * without a line of its own changing. A request that names its network (`?network=`) keeps
 * that network first in either mode, so the old order stays reachable per request.
 */
export type StellarChallengeOrder = 'configured' | 'mainnet-first'

export function stellarChallengeOrder(env: NodeJS.ProcessEnv = process.env): StellarChallengeOrder {
  return env.X402_STELLAR_CHALLENGE_ORDER?.trim().toLowerCase() === 'mainnet-first' ? 'mainnet-first' : 'configured'
}

export type StellarChallengeOptions = {
  /** True when the request itself named the network (`?network=`, or a payload that paid on
   *  it). A named network is listed first whatever X402_STELLAR_CHALLENGE_ORDER says. */
  networkNamed?: boolean
}

/**
 * The 402 challenge for one tool.
 *
 * `accepts` is an array in the x402 spec so a seller can offer several ways to pay and the
 * buyer picks by paying one. Every configured Stellar network appears, each with its own
 * asset and payTo. There is no per-network price difference here, because there is no
 * per-network fee.
 */
export function stellarRailChallenge(
  tool: RailToolName,
  status: StellarRailStatus,
  env: NodeJS.ProcessEnv = process.env,
  opts: StellarChallengeOptions = {},
): { httpStatus: 402; body: Record<string, unknown> } | { httpStatus: 501; body: { error: string; reason?: string } } {
  const gate = stellarRailPaywallGate(status)
  if (!gate.ok) return { httpStatus: gate.httpStatus, body: gate.body }

  const accepts: Record<string, unknown>[] = []
  const seen = new Set<string>()
  for (const id of [status.network, ...stellarRailNetworks(env)]) {
    const s = id === status.network ? status : stellarRailStatus(env, id)
    if (!s.configured || !s.token || !s.payTo || !s.chain || seen.has(s.network)) continue
    seen.add(s.network)
    const chain = getChainById(s.chain)
    accepts.push({
      scheme: 'exact',
      network: s.network,
      asset: s.token.address,
      assetSymbol: s.token.symbol,
      decimals: s.token.decimals,
      payTo: s.payTo,
      maxAmountRequired: stellarAmountRaw(tool, s.token).toString(),
      amount: stellarAmountRaw(tool, s.token).toString(),
      resource: stellarRailResource(tool),
      description: `${RAIL_TOOL_CARDS[tool].description} Settled in ${s.token.symbol} on ${chain?.name ?? s.chain}; you sign an authorization entry, we broadcast.`,
      mimeType: 'application/json',
      maxTimeoutSeconds: 600,
      extra: {
        // What the buyer actually signs. Not an EIP-712 domain: a Soroban authorization
        // entry for one specific call, whose preimage the protocol fixes.
        authorization: 'soroban-auth',
        // x402 v2 reserves `extra.assetTransferMethod` for how the asset actually moves.
        // The values the spec DEFINES are EVM ones (`eip3009`, `permit2`), and neither is
        // what happens here, so publishing one would be a lie a buyer could act on. This
        // names what this rail really does, in the same word settle.ts already uses for the
        // scheme, so the challenge and the verifier cannot disagree about it.
        assetTransferMethod: 'soroban-auth',
        contract: s.token.address,
        function: 'transfer',
        args: ['from (your G... account)', `to (${s.payTo})`, 'amount (i128 base units)'],
        // Derived, not inlined. This was a `pubnet ? A : B` ternary, which means an
        // unrecognised network silently got the TESTNET passphrase handed to a buyer, and
        // the passphrase is inside the signed preimage: a signature made against the wrong
        // one is a payment nobody can spend. `networkPassphrase` throws instead, which is
        // the behaviour `chains/stellar/client.ts` was written to guarantee and which the
        // facilitator already used. Latent today because only two Stellar descriptors
        // exist; latent is not the same as absent.
        networkPassphrase: networkPassphrase(chain!),
        broadcaster: s.broadcaster,
        // The field the stock @x402/stellar client refuses to sign without (its exact
        // scheme throws "requires areFeesSponsored to be true"). True here is a statement
        // of fact rather than a flag set to please a client: on both broadcasters this
        // rail offers, self and OpenZeppelin Channels, somebody other than the buyer
        // assembles the transaction and pays its network fee.
        areFeesSponsored: true,
        // Said at the POINT OF SALE, not only in the docs: a buyer deciding whether to pay
        // for a trust check on Stellar is exactly the party who needs to know that the
        // passport being checked is anchored on an EVM chain and that KYA cannot be
        // anchored here. The Stellar 8004 entry is the honest half of that: a third-party
        // registry we read, with our testnet id, and nothing claimed on pubnet.
        identity: stellar8004SaleIdentity(),
      },
    })
  }

  // Stable, so two mainnets or two testnets keep the order they were configured in.
  if (stellarChallengeOrder(env) === 'mainnet-first' && !opts.networkNamed) {
    const isTestnet = (a: Record<string, unknown>) => (getChain(String(a.network))?.testnet ? 1 : 0)
    accepts.sort((a, b) => isTestnet(a) - isTestnet(b))
  }

  return {
    httpStatus: 402,
    body: {
      x402Version: 2,
      error: 'payment required',
      // v2 hoists the resource out of each accepts entry into one object on the challenge.
      // The per-entry string stays for v1 clients; it is the same field in both places.
      resource: { url: stellarRailResource(tool), description: RAIL_TOOL_CARDS[tool].description, mimeType: 'application/json' },
      accepts,
      tool: {
        name: tool,
        price: { baseUsd: stellarRailPriceUsd(tool).baseUsd, totalUsd: stellarRailPriceUsd(tool).totalUsd },
        priceNote:
          'The buyer pays no network fee on this rail: you sign a Soroban authorization entry ' +
          'and we assemble, pay the fee and submit. Unlike our EVM rails we add no settlement ' +
          'fee on top of the base price. That is us absorbing a real cost rather than there ' +
          'being none: a settlement was CHARGED 22,973 stroops (0.0022973 XLM) on stellar:testnet ' +
          'and 23,479 on stellar:pubnet, which is what the ledger took rather than the higher ' +
          'fee the envelope bid. What that is worth in USD moves with the XLM price, so it is ' +
          'not quoted here: GET /api/x402/stellar/status prices it live off the XLM/USDC order ' +
          'book on the ledger this settles on. The base price is identical on every rail we ' +
          'sell on.',
        ...RAIL_TOOL_CARDS[tool],
        method: `POST ${stellarRailResource(tool)}`,
        payment:
          'Sign a Soroban authorization entry for the `transfer` call described in `extra`, then POST with ' +
          'header PAYMENT-SIGNATURE: base64(JSON of {x402Version:2, scheme:"exact", network, payload:{transaction}}), ' +
          'where `transaction` is the base64 envelope carrying that entry. That is what a stock @x402/stellar ' +
          'client sends and it needs no change to pay here. We read the entry out of the envelope and discard ' +
          'the rest: we assemble, source, pay for and submit the transaction ourselves, so the envelope\'s own ' +
          'source, sequence and fee are not honoured and you are not charged for them. The entry may be on the ' +
          'ADDRESS or the ADDRESS_V2 (CAP-71) credential arm, each checked over its own signature payload; ' +
          'delegated credentials (ADDRESS_WITH_DELEGATES) are refused.',
        alsoAcceptedCarrier:
          'The bare entry, payload:{authEntryXdr}, under either PAYMENT-SIGNATURE or the x402 v1 header name ' +
          'X-PAYMENT. It predates the envelope shape on this rail and is kept so nothing that already pays here ' +
          'has to move. Send one carrier or the other, never both.',
        // The second shape exists for agents whose spending is bounded on chain. Our own
        // Soroban spend policy cannot sign an authorization entry (it has no __check_auth,
        // deliberately), so without this there would be no way to pay for a tool through a
        // vault at all. Published in the challenge rather than left as private knowledge.
        alsoAccepted: {
          scheme: 'settled',
          when: 'You already paid by calling pay() on an on-chain spend policy that gated the payment before it existed.',
          payload: '{txHash, from} where from is the CONTRACT the transfer came from',
          contractPayersOnly:
            'from must be a Soroban contract id. An account can sign an authorization entry and should: that path costs you no network fee and binds to this exact purchase. This one exists only for agents whose spending a contract already bounds, because such a contract cannot sign.',
          youPayTheFee: true,
          binding:
            'The transaction hash, not an authorization nonce. We can prove the payment happened and that nobody has redeemed it here before. We cannot prove it was made for this particular purchase rather than another of the same price, and we cannot prove you are the party that made it: a landed transaction is public, so present your hash promptly. That is why this is the second shape and not the default.',
        },
      },
    },
  }
}

// ── serving a paid tool ───────────────────────────────────────────────────────────

export type StellarRailToolInput = { agentId: string; txContext?: TxContext | null }

/**
 * The buyer's credential, under either name.
 *
 * x402 v1 carried it in `X-PAYMENT`; v2 renamed the request header to `PAYMENT-SIGNATURE`,
 * and that is the only name a stock v2 client sends. Reading both makes one endpoint serve
 * both generations of client at the cost of a second lookup. node:http lower-cases incoming
 * header names, which is why only the lower-case keys are read.
 */
export function stellarRailPaymentHeader(headers: Record<string, string | string[] | undefined>): string {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
  return (one(headers['x-payment']) || one(headers['payment-signature'])).trim()
}

/**
 * Which network the buyer says they paid on, in EITHER payload shape.
 *
 * v1 put `network` at the top level of the payment payload. v2 moved it into `accepted`:
 * the entry the buyer picked out of our `accepts` array and signed against. A stock v2
 * client sends only the second, so reading only the first would settle a pubnet payment
 * against the testnet passphrase, or the reverse. Top level is read first, so nothing that
 * worked before changes.
 */
export function stellarRailPaidNetwork(payload: unknown): string | undefined {
  const p = payload as { network?: unknown; accepted?: { network?: unknown } | null } | null
  const top = typeof p?.network === 'string' ? p.network.trim() : ''
  if (top) return top
  const accepted = typeof p?.accepted?.network === 'string' ? p.accepted.network.trim() : ''
  return accepted || undefined
}

/**
 * The settlement receipt in the v2 `PAYMENT-RESPONSE` header.
 *
 * Only the fields the reference SettleResponse type defines, base64 of the same JSON the
 * body already carries: a v2 client reads its receipt from the header without parsing a
 * body shaped for humans. The fuller record (ledger, fee, broadcaster, explorer link)
 * stays in the body, where nothing has to fit someone else's type.
 */
export function stellarRailPaymentResponseHeader(settled: StellarSettleSuccess): string {
  return Buffer.from(
    JSON.stringify({
      success: true,
      transaction: settled.transaction,
      network: settled.network,
      payer: settled.payer,
      amount: settled.value,
    }),
  ).toString('base64')
}

/**
 * What a served call returns. `headers` carries the transport-level headers the route
 * adapter sets on the response, which today is the v2 `PAYMENT-RESPONSE` receipt on a 200.
 */
export type StellarRailServeResult = { httpStatus: number; body: unknown; headers?: Record<string, string> }

export type StellarRailServeDeps = StellarSettleDeps & {
  handlers?: Record<RailToolName, (input: StellarRailToolInput) => Promise<unknown>>
  /** True when the request named its network, so a fresh challenge keeps that one first. */
  networkNamed?: boolean
}

/**
 * The four trust tools, answered identically to every other rail.
 *
 * Identical is the point: what a buyer gets for $0.25 must not depend on which chain they
 * paid on. Only `_meta.settlement` differs, and it differs by telling the truth about how
 * the payment was made.
 */
function stellarHandlers(
  status: StellarRailStatus,
  /**
   * Who ACTUALLY broadcast the settlement that just paid for this call.
   *
   * Passed in rather than read off the status, which is the fix: the first version derived
   * this sentence from the CONFIGURED broadcaster, so a payment made through the on-chain
   * vault (where the agent broadcast it and paid the fee itself) was answered with "we
   * assemble and pay the network fee; the buyer pays none". That is a false statement about
   * a transaction the buyer can look up, in the response to that very transaction.
   */
  broadcaster: Broadcaster,
): Record<RailToolName, (input: StellarRailToolInput) => Promise<unknown>> {
  const FACILITATOR: Record<Broadcaster, string> = {
    self: 'first-party (we assembled it and paid the network fee; you paid none)',
    oz: 'OpenZeppelin Channels broadcast it; we confirmed the transfer ourselves',
    buyer: 'you broadcast it and paid its network fee; we confirmed the transfer ourselves',
  }
  const meta = <T extends Record<string, unknown>>(result: T) => ({
    ...result,
    _meta: {
      ...((result._meta as Record<string, unknown>) ?? {}),
      settlement: {
        network: status.network,
        asset: status.token?.address,
        assetSymbol: status.token?.symbol,
        facilitator: FACILITATOR[broadcaster],
        // The same sentence the challenge made before the money moved, repeated in the
        // answer it bought. A buyer who only ever sees the served response would otherwise
        // have to take the challenge's word for where identity actually lives.
        identity: stellar8004SaleIdentity(),
      },
    },
  })
  return {
    verify_agent: async (i) => meta(await verifyAgent(i.agentId)),
    reputation_score: async (i) => meta(await reputationScore(i.agentId)),
    risk_check: async (i) => meta(await riskCheck(i.agentId, i.txContext ?? null)),
    agent_passport: async (i) => meta(await agentPassport(i.agentId)),
  }
}

/**
 * The full paid-call path for one tool.
 *
 *   501  the rail is not configured. Never a free serve.
 *   402  malformed X-PAYMENT, or an authorization the buyer can fix. A fresh challenge.
 *   502  settlement failed on our side or the chain's. Nothing served.
 *   202  broadcast but unconfirmed. Nothing served, nothing marked spent, and explicitly
 *        not a failure: the transaction may still land.
 *   200  the money moved, we read it, and here is the answer.
 *
 * The 202 is the branch the EVM rail does not have, because there it collapses into 502
 * with an `ambiguous` flag. Here it gets its own status, since the distinction between
 * "your payment failed" and "we cannot see your payment yet" is the whole posture.
 */
export async function stellarRailServeTool(
  tool: RailToolName,
  input: StellarRailToolInput,
  paymentHeader: string,
  status: StellarRailStatus,
  deps: StellarRailServeDeps = {},
): Promise<StellarRailServeResult> {
  const env = deps.env ?? process.env
  const gate = stellarRailPaywallGate(status)
  if (!gate.ok) return { httpStatus: gate.httpStatus, body: gate.body }

  let payload: unknown
  try {
    payload = parseJsonBounded(Buffer.from(paymentHeader, 'base64').toString('utf8'))
  } catch {
    const challenge = stellarRailChallenge(tool, status, env, { networkNamed: deps.networkNamed })
    return { httpStatus: challenge.httpStatus, body: { ...challenge.body, reason: 'X-PAYMENT is not base64-encoded JSON' } }
  }

  // The challenge is the menu and the payload names the dish. A buyer who paid on one of
  // the offered networks gets settled on THAT one, and a network we do not sell on is
  // refused rather than quietly redirected to the default.
  const paidNetwork = stellarRailPaidNetwork(payload)
  let chosen = status
  if (paidNetwork) {
    const s = stellarRailStatus(env, paidNetwork)
    if (!s.configured) {
      const challenge = stellarRailChallenge(tool, status, env, { networkNamed: deps.networkNamed })
      return {
        httpStatus: challenge.httpStatus,
        body: { ...challenge.body, reason: s.reason ?? `this rail does not settle on '${paidNetwork}'` },
      }
    }
    chosen = s
  }
  // A payload that names the network it paid on has named it as surely as `?network=`
  // does, so a fresh challenge after a refusal lists that network first.
  return stellarRailServeToolOn(tool, input, payload, chosen, paidNetwork ? { ...deps, networkNamed: true } : deps)
}

/**
 * Settle and serve on one already-resolved network.
 *
 * Split out for the same reason the EIP-3009 rail splits it: a buyer who paid on a network
 * other than the default must go through the SAME code, not a parallel path. Two paths is
 * how two networks stop agreeing about the rules.
 */
export async function stellarRailServeToolOn(
  tool: RailToolName,
  input: StellarRailToolInput,
  payload: unknown,
  status: StellarRailStatus,
  deps: StellarRailServeDeps = {},
): Promise<StellarRailServeResult> {
  const env = deps.env ?? process.env
  const chain = status.chain ? getChainById(status.chain) : undefined
  if (!chain || !status.token || !status.payTo) {
    return { httpStatus: 501, body: { error: 'Stellar x402 rail not configured', reason: 'network descriptor missing from the registry' } }
  }

  const price = stellarRailPriceUsd(tool)
  const requirements: StellarRequirements = {
    network: chain.caip2,
    asset: status.token.address,
    payTo: status.payTo,
    maxAmountRequired: stellarAmountRaw(tool, status.token).toString(),
    resource: stellarRailResource(tool),
  }

  // Settlement touches an RPC, a signer and durable storage, so it has more ways to fail
  // than branches. Anything unexpected becomes a named 502 rather than an exception
  // escaping into the request handler as an unhandled rejection.
  const inner = ((payload as { payload?: unknown })?.payload ?? payload) as Record<string, unknown>
  const scheme = schemeOf(inner)
  if (!scheme.ok) {
    const challenge = stellarRailChallenge(tool, status, env, { networkNamed: deps.networkNamed })
    return { httpStatus: challenge.httpStatus, body: { ...challenge.body, reason: scheme.reason } }
  }
  // On the settled scheme the document names its payer, and only a string is read as one.
  // String() read a one-element array as the id inside it and had no answer for an object
  // with no string form, so any other JSON type is refused here, before the ledger is asked.
  // A payer that is absent keeps the refusal it always had, which says what to send instead.
  // (txHash needs no such check: schemeOf chose this scheme because it is a string.)
  if (scheme.scheme === 'settled' && inner.from != null && typeof inner.from !== 'string') {
    const challenge = stellarRailChallenge(tool, status, env, { networkNamed: deps.networkNamed })
    return { httpStatus: challenge.httpStatus, body: { ...challenge.body, reason: 'payload.from must be a string: the id of the contract the payment came from' } }
  }

  let settled: Awaited<ReturnType<typeof settleStellarPayment>>
  try {
    settled =
      scheme.scheme === 'settled'
        ? await redeemStellarPayment({
            chain,
            token: status.token,
            requirements,
            txHash: String(inner.txHash ?? '').trim().toLowerCase(),
            // Who the transfer must come from. Declared by the buyer because on this scheme
            // it is a vault or wallet WE do not own, and then checked against the ledger:
            // a `from` that did not actually send this transfer fails confirmation.
            from: typeof inner.from === 'string' ? inner.from.trim() : '',
            deps: { ...deps, meta: { tool, baseUsd: price.baseUsd } },
          })
        : await settleStellarPayment({
            chain,
            token: status.token,
            requirements,
            payload: inner,
            limits: stellarRailLimits(status, env),
            deps: { ...deps, meta: { tool, baseUsd: price.baseUsd } },
          })
  } catch (e) {
    return {
      httpStatus: 502,
      body: {
        error: 'settlement failed',
        code: 'unexpected',
        reason: e instanceof Error ? e.message : String(e),
        note: 'Nothing was served. If a transaction was broadcast before this failure it will appear in GET /api/x402/stellar/proof.',
      },
    }
  }

  if (!settled.success) {
    // A payment the buyer can fix gets a fresh challenge. Anything else is us or the
    // chain, and must not be retried blindly.
    const retryable: string[] = [
      'malformed_payload', 'unsupported_network', 'unsupported_asset', 'wrong_invocation', 'wrong_recipient',
      'wrong_amount', 'below_minimum', 'above_maximum', 'source_account_credentials', 'delegated_credentials',
      'expired', 'expiring_too_soon', 'bad_signature', 'already_redeemed', 'payment_not_found',
    ]
    if (retryable.includes(settled.code)) {
      const challenge = stellarRailChallenge(tool, status, env, { networkNamed: deps.networkNamed })
      return { httpStatus: challenge.httpStatus, body: { ...challenge.body, reason: settled.errorReason } }
    }
    return {
      httpStatus: settled.ambiguous ? 202 : 502,
      body: {
        error: settled.ambiguous ? 'settlement not confirmed' : 'settlement failed',
        code: settled.code,
        reason: settled.errorReason,
        ...(settled.transaction ? { transaction: settled.transaction } : {}),
        ...(settled.ambiguous
          ? {
              ambiguous: true,
              // The old wording ended "so a retry once it confirms is safe", which was true
              // about double-charging and misleading about everything else. Safe is not the
              // same as useful: a Soroban authorization nonce is single-use, so if the
              // transaction DID land, replaying this entry cannot settle and cannot serve
              // you. Being served requires a fresh challenge and a new signature, which
              // means paying again. Saying "retry is safe" to someone who is out of pocket
              // and reads it as "retry and you will get your result" is the one thing this
              // rail must not do.
              note:
                'The transaction may still land. Nothing was served here, and the authorization was NOT ' +
                'marked spent, so this server will not charge you twice. Note what that does not mean: a ' +
                'Soroban authorization nonce is single-use, so if the payment did land, replaying this ' +
                'same entry cannot settle and cannot serve you. Check the payment first. If it landed and ' +
                'you still need the result, you will have to take a fresh challenge and sign a new ' +
                'authorization, which is a second payment. If it did not land, replaying this entry is safe ' +
                'until it expires.',
            }
          : {}),
      },
    }
  }

  // Derived from the settlement that happened, never from configuration.
  const handlers = deps.handlers ?? stellarHandlers(status, settled.broadcaster)
  try {
    const body = await handlers[tool](input)
    return {
      httpStatus: 200,
      body: { ...(body as Record<string, unknown>), settlement: settled },
      headers: { 'PAYMENT-RESPONSE': stellarRailPaymentResponseHeader(settled) },
    }
  } catch (e) {
    return {
      httpStatus: 500,
      body: {
        error: 'tool failed after settlement',
        reason: e instanceof Error ? e.message : String(e),
        settlement: settled,
        note: 'Your payment settled on-chain and is recorded. This failure is on our side.',
      },
    }
  }
}

// ── proof ─────────────────────────────────────────────────────────────────────────

export type StellarRailProof = {
  rail: 'x402-stellar'
  configured: boolean
  network: string
  chain: string | null
  asset: string | null
  assetSymbol: string | null
  payTo: string | null
  /** OUR OWN SALES, settled. Since 2026-12-24 a payment our facilitator moved to another
   *  payTo is not in this number, nor in totalUsd, byTool, byNetwork or the internal and
   *  external split below: it is counted under `facilitated` and nowhere else. */
  totalSettlements: number
  totalUsd: number
  /** Payments our facilitator broadcast to a payTo that is not this deployment's: recorded at
   *  the value the transfer moved, and kept out of every figure above. */
  facilitated: StellarAccounting['facilitated']
  /** Own sales plus facilitated payments: every settled row, which is what byBroadcaster counts. */
  settledIncludingFacilitated: number
  accountingNote: string
  reverted: number
  /** Broadcast but never confirmed by us. Counted apart from both, because it is both. */
  ambiguous: number
  byTool: Record<string, { count: number; usd: number }>
  byNetwork: Record<string, { count: number; usd: number; assetSymbol: string }>
  /** Who actually moved each settled payment. The number that makes the claim checkable. */
  byBroadcaster: Record<Broadcaster, number>
  /** Settled payments made from accounts we control. Labeled, never hidden or filtered. */
  internalSettlements: number
  internalUsd: number
  externalSettlements: number
  externalUsd: number
  internalPayers: string[]
  fees: {
    /** Kept under its original name, and it is the BID total. Renaming it would silently
     *  change what an existing reader is shown; `bidStroops` is the same number said
     *  plainly, and `chargedStroops` is the one that was missing. */
    totalStroops: string
    bidStroops: string
    chargedStroops: string
    settles: number
    chargedSettles: number
    note: string
  }
  /** Each row carries whether its payer is one of ours, so a reader does not have to
   *  cross-reference `internalPayers` by hand. */
  recent: (StellarSettlementRecord & { internal: boolean; kind: StellarSettlementKind })[]
  note: string
  /** What the top-level network, chain, asset and payTo describe. They are the DEFAULT
   *  network's, while the counts and rows span every network; on 2026-10-11 production
   *  answered network stellar:testnet over two settlements that were both on pubnet. */
  scope: string
}

/**
 * OUR OWN Stellar accounts, hardcoded on purpose, exactly as the EIP-3009 rail does it.
 *
 * The proof page labels these settlements internal so nobody can read our own traffic as
 * third-party demand. Hardcoding is the whole point: an env var alone is how a deployment
 * ends up reporting its own demo payments as external demand. A public G... account is not
 * a credential and it cannot be quietly unset the way a variable can.
 *
 * Only the buyer burners are listed here. The payTo and fee-payer accounts are DERIVED from
 * the configured networks at call time instead, because those are deployment state: writing
 * them down would mean a redeployment onto a new payee silently stops labeling itself.
 * Nothing here is or reads a seed; these are the public halves and nothing else.
 */
const KNOWN_INTERNAL_PAYERS = [
  // The pubnet buyer burner. It paid for the first mainnet sale
  // (f213371c...) and for the production sale (546bfa8d...).
  'GAHWB3OFVABZL3FDDOZDF5XHDECJQC3YG2J3KZQCC2Q34MQJHTTQK45W',
  // The testnet buyer, which signed every gasless rehearsal on that network.
  'GBRKRUDYKYOSGH4QIYAFONPWXFCFC7K5AYHIVJDNYJAZ33BE5YSMTS6R',
  // Our own journey rehearsal vaults on testnet (2026-12-24, mcp/scripts/stellar-journey.mjs).
  // A vault pays as a contract, so its payments arrive with a C... payer. Before this entry
  // the proof endpoint counted these rehearsals as outside payers, which they are not. Seven
  // vaults, one settlement each: the two first rehearsals, the reviewer's own run, the three
  // runs that proved the wallet owner mode, and the release rehearsal of the attested
  // v0.1.3 code. A later rehearsal vault goes in X402_STELLAR_INTERNAL_PAYERS, or here.
  'CBNJ2VKWVCYVEGWK4MKPICQ54BMSC6MGTV3Q6Y2T6DPVS7GXSATCF2R3',
  'CDLGKUASAAIP7HQBVWRL5Z4M6C32FTRGJFDLRY2DVM5HJUIDZY6BMA2T',
  'CCB7T2HXG7Z7PSTGW56FF45NMK465F3UDUAD7LDIXU3UWCGB576ECJPX',
  'CBFTSHF4NEG4ANH7DDBG53Z7YJD4L5TF3Z7ITSOYSQOHIP5KMLHNYIKD',
  'CAXKRX6A2V4F2QGU5AM3R5P45HHO5PS5MXZRKOFTK3IFNKOBUGMQRCGV',
  'CCZAT2NNZW7OVN5T37RM2OR3VYTFFZIIFDHNVACBYICDWLEBFWTOAGY3',
  'CBHUVOBOBSUFRITTAYT2V3BQHABWM3KJO3BKPGIQS35JA3GHMYB44HSR',
  // The throwaway testnet buyer of our own paywall kit test (2026-12-24). It paid the
  // example seller twice through the facilitator, to our own testnet receiving account
  // (8cd12473... and ee26718a...). Our test, not an outside payer.
  'GDRGM3VWVILXDI2HBOXXUTGPOBJEBTYQW4FE5UDWRPL34JEXQI75XBBQ',
  // Our own pubnet operator account. It uploads the vault code, holds the agent key of our
  // own mainnet journey, and is the buyer of our own paywall kit proof on mainnet. Whatever
  // it pays for, the payer is us.
  'GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S',
  // The throwaway testnet buyer of the stock-client interop job
  // (.github/workflows/stellar-x402-interop.yml), created on 2026-12-24 with 1 test USDC.
  // Its seed lives only in that job's Actions secret. It pays our own testnet route once a
  // week with the stock @x402 packages: our test, not an outside payer.
  'GDWUX4SULLEJ4NM4SKWLZTGPA2LPQGHBEPHDT6J32ZEKEGCFG3MZEC4C',
  // The founder's own vault of the mainnet journey (2026-12-24), created from the live site
  // with a browser wallet. A vault pays as a contract, so the payer of the check it paid for
  // and redeemed (76fc2da9...) is this C... address. Without this entry the proof endpoint
  // would count our own journey payment as an outside payer, which it is not.
  'CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ',
  // The testnet vaults of the two rehearsals that proved the hardened journey script the
  // same evening (reports/stellar-journey/rehearsals/testnet-2026-12-24-hardened-script.md
  // and the run after the caption fix). Throwaway keys of our own, one settlement each.
  'CDU7BAMZEHOAGHDAPRXKPPURWVPC4HARSZS4JEYUN4TRHF2FDSPMJ2GG',
  'CBEFUUCYFK4F5EBM5KUT6ERFFH72JT7TSO72I5XFTGV6BNAAB2ZJRRHO',
  // The testnet vault of the wallet owner rehearsal of 2026-12-24 at 19:11 UTC
  // (reports/stellar-journey/rehearsals/testnet-2026-12-24-wallet-owner-191145.md): the
  // journey script in wallet owner mode as the agent, and a throwaway testnet key of our own
  // playing the owner from outside the script. One settlement, in test money.
  'CDH2IOLNSOFFDA25RTCFMEADBJKFEZIXAGTHBZMBXZDENJ7S5HGOX2XD',
]

/**
 * Every Stellar account whose payments are ours rather than someone else's.
 *
 * Three sources, in this order: the burners above, the configured payee and fee payer of
 * every configured network (read live, never written down), and X402_STELLAR_INTERNAL_PAYERS
 * for anything a deploy should not be needed to add.
 *
 * Compared EXACTLY, never lowercased. A StrKey is case-significant base32, so the EVM habit
 * of normalising both sides would turn every entry into a string that matches nothing:
 * the same bug this repo already fixed once in the Stellar replay key and once in the payTo
 * allowlist. Entries from the env are validated as a Stellar account (G...) or a contract
 * (C..., a vault that pays), so a malformed value is dropped rather than silently widening or
 * narrowing the label.
 */
export function stellarInternalPayers(env: NodeJS.ProcessEnv = process.env): string[] {
  const out = new Set<string>(KNOWN_INTERNAL_PAYERS)
  for (const id of stellarRailNetworks(env)) {
    const s = stellarRailStatus(env, id)
    if (s.payTo) out.add(s.payTo)
    const chain = s.chain ? getChainById(s.chain) : null
    // The PUBLIC key of the fee payer, derived from the configured secret at call time.
    // Nothing about the seed leaves this line, and an unset or malformed one simply
    // contributes nothing.
    if (chain) {
      const kp = stellarFeePayer(chain, env)
      if (kp) out.add(kp.publicKey())
    }
  }
  for (const a of (env.X402_STELLAR_INTERNAL_PAYERS ?? '').split(',').map((s) => s.trim())) {
    if (isAccountId(a) || isContractId(a)) out.add(a)
  }
  return [...out]
}

/**
 * The durable settlement log, aggregated.
 *
 * `byBroadcaster` is here because it is the only number that makes the product claim
 * checkable. Saying "we run our own facilitator" while OZ moved every payment would be
 * true about the code and false about the deployment, and this is the field that would
 * show it.
 */
export async function stellarRailProof(
  status: StellarRailStatus,
  deps: { load?: () => Promise<StellarSettlementRecord[]>; env?: NodeJS.ProcessEnv } = {},
): Promise<StellarRailProof> {
  const env = deps.env ?? process.env
  const rows = await (deps.load ?? loadStellarSettlements)()
  const mine = new Set(stellarInternalPayers(env))
  const settled = rows.filter((r) => r.outcome === 'settled')
  // Our own sales and the payments we only moved are two different things: the totals below
  // are revenue and demand for our checks, so they sum own sales alone (accounting.ts).
  const ownSales = settled.filter((r) => stellarSettlementKind(r) === 'own-sale')
  const accounting = stellarAccounting(rows, mine)
  const byTool: Record<string, { count: number; usd: number }> = {}
  const byNetwork: Record<string, { count: number; usd: number; assetSymbol: string }> = {}
  const byBroadcaster: Record<Broadcaster, number> = { self: 0, oz: 0, buyer: 0 }
  let totalUsd = 0
  let internalSettlements = 0
  let internalUsd = 0
  let bidTotal = 0n
  let chargedTotal = 0n
  let chargedSettles = 0
  for (const r of rows) {
    if (r.feeStroops) {
      try {
        bidTotal += BigInt(r.feeStroops)
      } catch {
        /* a malformed row must not break the report */
      }
    }
    if (r.feeChargedStroops) {
      try {
        chargedTotal += BigInt(r.feeChargedStroops)
        chargedSettles += 1
      } catch {
        /* likewise: a row we cannot parse is dropped from the total, never guessed at */
      }
    }
  }
  // Who moved the payment is a claim about the facilitator, so it counts every settled row.
  for (const r of settled) byBroadcaster[r.broadcaster] += 1
  for (const r of ownSales) {
    const usd = stellarSettlementUsd(r)
    totalUsd += usd
    const t = (byTool[r.tool] ??= { count: 0, usd: 0 })
    t.count += 1
    t.usd = Number((t.usd + usd).toFixed(6))
    const n = (byNetwork[r.network] ??= { count: 0, usd: 0, assetSymbol: r.assetSymbol })
    n.count += 1
    n.usd = Number((n.usd + usd).toFixed(6))
    if (mine.has(r.payer)) {
      internalSettlements += 1
      internalUsd += usd
    }
  }
  return {
    rail: 'x402-stellar',
    configured: status.configured,
    network: status.network,
    chain: status.chain,
    asset: status.token?.address ?? null,
    assetSymbol: status.token?.symbol ?? null,
    payTo: status.payTo,
    totalSettlements: ownSales.length,
    totalUsd: Number(totalUsd.toFixed(6)),
    facilitated: accounting.facilitated,
    settledIncludingFacilitated: settled.length,
    accountingNote: accounting.note,
    internalSettlements,
    internalUsd: Number(internalUsd.toFixed(6)),
    externalSettlements: ownSales.length - internalSettlements,
    externalUsd: Number((totalUsd - internalUsd).toFixed(6)),
    internalPayers: [...mine],
    reverted: rows.filter((r) => r.outcome === 'reverted').length,
    ambiguous: rows.filter((r) => r.outcome === 'ambiguous').length,
    byTool,
    byNetwork,
    byBroadcaster,
    fees: {
      totalStroops: bidTotal.toString(),
      bidStroops: bidTotal.toString(),
      chargedStroops: chargedTotal.toString(),
      settles: rows.filter((r) => Boolean(r.feeStroops)).length,
      chargedSettles,
      note:
        'Two different numbers, and the difference used to be hidden behind the words "what we ' +
        'paid". The BID is the maximum we offered for a settlement, which is the envelope fee and ' +
        'what the daily budget reserves against. The CHARGE is what the ledger actually took, read ' +
        'back from the transaction result. Stellar runs a fee auction and charges the clearing fee, ' +
        'so the bid is always at least the charge: our first pubnet sale bid 34035 stroops and was ' +
        'charged 23479. Rows written before we recorded the charge carry only the bid, which is why ' +
        'chargedSettles can be smaller than settles and why the two totals are not comparable row ' +
        'for row. Stroops, not USD: the XLM price moves after a row is written, so no USD figure is ' +
        'baked in here. GET /api/x402/stellar/status prices it live off the order book on the very ' +
        'ledger these settled on.',
    },
    recent: rows.slice(-25).reverse().map((r) => ({ ...r, internal: mine.has(r.payer), kind: stellarSettlementKind(r) })),
    note:
      'Rows counted as settled were confirmed by our own read of the SEP-41 transfer event, ' +
      'whoever broadcast it. HOW each was bound differs and the difference matters: a row with ' +
      'broadcaster self or oz was matched to the buyer\'s authorization nonce, so it can only ' +
      'have paid for this purchase. A row with broadcaster buyer arrived on the settled scheme ' +
      'and is bound to the transaction hash alone, which proves the payment happened and was ' +
      'not redeemed here before, not that it was made for this purchase rather than another of ' +
      'the same price. `recent` also carries reverted and ambiguous rows, which were NOT ' +
      'confirmed and are not counted in totalSettlements; read outcome, not the array length. ' +
      'Payments from accounts we control are LABELED internal (per row, and summed into ' +
      'internalSettlements / internalUsd) and never hidden: our own traffic proves the rail ' +
      'works and proves nothing at all about demand, so removing it would understate the first ' +
      'and reporting it plain would overstate the second.',
    scope:
      `network, chain, asset and payTo describe the default network, ${status.network || 'none configured'}: ` +
      'the first one X402_STELLAR_NETWORKS names. The totals, byNetwork and recent span every ' +
      'network this log has settled on, ' +
      'and each row names its own network, asset and payTo, so read byNetwork before taking a ' +
      'total to be the default network\'s.',
  }
}
