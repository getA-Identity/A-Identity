/**
 * The Soroban x402 rail and the facilitator built on it.
 *
 * The sibling of `x402-3009-routes.ts`, same two audiences under one prefix:
 * `/api/x402/stellar/tools/*` is our own paywall, and `/api/x402/stellar/facilitator/*` is
 * the service any Stellar seller can call.
 *
 * Thin adapters only. Every decision (the fail-closed gate, the local signature check,
 * verify, settle, the allowlist, the proof aggregation) lives in ../x402-stellar/ where it
 * is unit-tested without a network.
 *
 * The tool endpoints are PAYMENT-gated, not session-gated, matching the EVM rails: the
 * buyer's authorization IS the payment. http.ts exempts them from the verified-session
 * mutation gate, and the rail answers 501 when unconfigured, so the exemption can never
 * free-serve anything.
 *
 * One prefix note that is easy to get wrong. `/api/x402/stellar/...` sits UNDER the EVM
 * rail's `/api/x402/tools/` sibling, so this group must be consulted first, or a request
 * for a Stellar tool would be matched by a regex meant for the other rail.
 */
import { getChainById } from '../chains/index.js'
import { Keypair } from '@stellar/stellar-sdk'

import { feePayerEnvVar, stellarSignerAddress } from '../chains/stellar/client.js'
import { isSecretSeed } from '../chains/stellar/strkey.js'
import { stellarFeePayer } from '../chains/stellar/client.js'
import { stellarSettle, stellarSupported, stellarVerify } from '../x402-stellar/facilitator.js'
import { stellarFeeEconomics, type StellarFeeEconomics } from '../x402-stellar/economics.js'
import { kitLabel } from '../x402-stellar/accounting.js'
import { persistStellarSettlement } from '../storage.js'
import {
  RAIL_TOOLS,
  RAIL_TOOL_CARDS,
  ozKeyVar,
  stellarRailChallenge,
  stellarRailNetworks,
  stellarRailPaywallGate,
  stellarRailPriceUsd,
  stellarRailProof,
  stellarRailServeTool,
  stellarRailStatus,
  type RailToolName,
  stellarRailPaymentHeader,
} from '../x402-stellar/rail.js'
import type { TxContext } from '../asp/tools.js'
import { readBody, sendJson, type RouteCtx, sendChallenge } from './shared.js'

/**
 * Can this network actually broadcast, and if not, which variable is at fault?
 *
 * Reports the public account only. A key that fails the StrKey checksum never reaches this
 * output and no key material does either. The check is the SAME one the settlement path
 * runs, which is the point: this repo already shipped a deployment whose status said
 * configured while every settlement failed for want of a signer, because readiness and
 * signing were reading different variables.
 */
function broadcastReadiness(networkId: string): Record<string, unknown> {
  const chain = getChainById(networkId)
  if (!chain) return { configured: false, reason: `${networkId} is not a chain in the registry` }
  const kp = stellarFeePayer(chain)
  const feeVar = feePayerEnvVar(chain)
  const chainVar = chain.signerEnvVar ?? '(none)'
  if (kp) {
    // Which variable the key CAME FROM, decided by comparing the resolved account against
    // the dedicated variable's own key. Testing the variable for non-emptiness reported
    // `from: X402_STELLAR_..._FEE_PAYER` when that variable held a malformed value and the
    // chain signer was the one actually doing the signing, which sends an operator to fix a
    // variable that is not in use.
    const dedicated = process.env[feeVar]?.trim()
    const fromDedicated = Boolean(dedicated && isSecretSeed(dedicated) && Keypair.fromSecret(dedicated).publicKey() === kp.publicKey())
    return {
      configured: true,
      account: kp.publicKey(),
      from: fromDedicated ? feeVar : chainVar,
      ...(dedicated && !fromDedicated
        ? { note: `${feeVar} is set but was not usable, so ${chainVar} is signing. Fix or unset it.` }
        : {}),
    }
  }
  const present = Boolean((process.env[feeVar] ?? (chain.signerEnvVar ? process.env[chain.signerEnvVar] : '') ?? '').trim())
  return {
    configured: false,
    from: `${feeVar} or ${chainVar}`,
    reason: present
      ? `A value is set but is not a Stellar secret seed (S followed by 55 base32 characters, checksum included), so it was treated as unset. A 0x hex key belongs to an EVM chain.`
      : `Neither ${feeVar} nor ${chainVar} is set, so there is nothing to broadcast with.`,
    fallback: `${ozKeyVar(chain)} would let OpenZeppelin Channels broadcast instead.`,
    effect: 'Everything except settlement works; settlement refuses with no_broadcaster rather than pretending.',
    signerAccount: stellarSignerAddress(chain),
  }
}

/**
 * What a settlement costs us on each configured network, priced live off that network's own
 * order book.
 *
 * Here rather than in the rail because it is the only thing on this endpoint that touches a
 * third party, and a status endpoint must survive that third party being down. Every network
 * is read in PARALLEL so the worst case is one timeout rather than one per network, and
 * `stellarFeeEconomics` is documented never to throw; the catch is belt and braces for the
 * same reason the rail's settle path has one, because a promise rejecting here would take
 * out a response that is otherwise entirely local.
 */
async function economicsByNetwork(): Promise<Record<string, StellarFeeEconomics>> {
  const entries = await Promise.all(
    stellarRailNetworks().map(async (id): Promise<[string, StellarFeeEconomics]> => {
      const s = stellarRailStatus(process.env, id)
      const chain = s.chain ? getChainById(s.chain) : null
      if (!chain) return [s.network || id, { live: false, reason: `'${id}' is not a chain in the registry` }]
      try {
        return [chain.caip2, await stellarFeeEconomics(chain)]
      } catch (e) {
        return [chain.caip2, { live: false, reason: e instanceof Error ? e.message : String(e) }]
      }
    }),
  )
  return Object.fromEntries(entries)
}

export async function handleX402StellarRoutes(ctx: RouteCtx): Promise<boolean> {
  const { req, res, url } = ctx
  if (!url.pathname.startsWith('/api/x402/stellar')) return false
  // The seller receipts read lives with the other Stellar evidence reads, in
  // stellar-evidence-routes.ts. Declined here so this group's 404 does not answer for it.
  if (url.pathname === '/api/x402/stellar/receipts') return false

  // ?network= picks among the configured chains for the primary view, exactly as the
  // EVM 3009 routes do (and for the same reason: a buyer who asked for pubnet must not
  // be shown testnet's config in the headline). An unknown ?network resolves to
  // configured: false and refuses rather than silently falling back.
  const wantedNetwork = url.searchParams.get('network')?.trim() || undefined
  const status = stellarRailStatus(process.env, wantedNetwork)

  // ── GET /api/x402/stellar/status - configuration, honestly ──
  if (req.method === 'GET' && url.pathname === '/api/x402/stellar/status') {
    const economics = await economicsByNetwork()
    sendJson(res, 200, {
      rail: 'x402-stellar',
      vm: 'soroban',
      configured: status.configured,
      ...(status.reason ? { reason: status.reason } : {}),
      network: status.network,
      chain: status.chain,
      asset: status.token?.address ?? null,
      assetSymbol: status.token?.symbol ?? null,
      assetDecimals: status.token?.decimals ?? null,
      payTo: status.payTo,
      broadcaster: status.broadcaster,
      broadcasterReady: status.broadcasterReady,
      price: {
        note:
          'The buyer pays no network fee: they sign a Soroban authorization entry and we ' +
          'assemble, pay the fee and submit. Unlike our EVM rails there is no settlement fee ' +
          'added on top of the base price, which is us absorbing a real cost rather than ' +
          'there being none. What that cost actually is, right now, is under `economics`.',
      },
      // Keyed by CAIP-2, one entry per configured network. Each is a LIVE read of that
      // network's own XLM/USDC order book, or live:false with the reason it could not be
      // made: the cost of absorbing the settlement fee is a number we publish rather than a
      // sentence we remember, and a price we cannot fetch is reported as missing rather than
      // filled in from memory.
      economics,
      authorization: {
        scheme: 'soroban-auth',
        domainProving:
          'Not applicable. Soroban fixes the authorization preimage in the protocol, so unlike ' +
          'EIP-3009 there is no per-token signing domain to prove. What we DO check locally is ' +
          'the ed25519 signature over that preimage, before any RPC call.',
      },
      networks: stellarRailNetworks().map((n) => {
        const s = stellarRailStatus(process.env, n)
        return {
          network: s.network,
          chain: s.chain,
          configured: s.configured,
          ...(s.reason ? { reason: s.reason } : {}),
          assetSymbol: s.token?.symbol ?? null,
          broadcaster: s.broadcaster,
          broadcast: s.chain ? broadcastReadiness(s.chain) : null,
        }
      }),
      configuredNetworksNote:
        'Set X402_STELLAR_NETWORKS to a comma-separated list of CAIP-2 ids (stellar:testnet, stellar:pubnet) to sell on several networks.',
    })
    return true
  }

  // ── GET /api/x402/stellar/proof - the durable settlement log ──
  if (req.method === 'GET' && url.pathname === '/api/x402/stellar/proof') {
    sendJson(res, 200, await stellarRailProof(status))
    return true
  }

  // ── the facilitator ──
  if (url.pathname.startsWith('/api/x402/stellar/facilitator')) {
    if (req.method === 'GET' && url.pathname === '/api/x402/stellar/facilitator/supported') {
      const out = stellarSupported()
      sendJson(res, out.httpStatus, out.body)
      return true
    }
    if (req.method === 'POST' && url.pathname === '/api/x402/stellar/facilitator/verify') {
      const out = await stellarVerify(await readBody(req))
      sendJson(res, out.httpStatus, out.body)
      return true
    }
    if (req.method === 'POST' && url.pathname === '/api/x402/stellar/facilitator/settle') {
      // A seller kit may name itself in a header. Self-reported, so it is kept as a label on
      // the settlement row (shown on the receipts view) and changes nothing about the settle.
      const kit = kitLabel(req.headers['x-a-identity-kit'])
      const out = await stellarSettle(
        await readBody(req),
        kit ? { persist: (rec) => persistStellarSettlement({ ...rec, kit }) } : {},
      )
      sendJson(res, out.httpStatus, out.body)
      return true
    }
    sendJson(res, 404, {
      error: 'unknown Stellar facilitator endpoint',
      endpoints: [
        'GET /api/x402/stellar/facilitator/supported',
        'POST /api/x402/stellar/facilitator/verify',
        'POST /api/x402/stellar/facilitator/settle',
      ],
    })
    return true
  }

  // ── GET+POST /api/x402/stellar/tools/:name - the four paid trust tools ──
  const match = url.pathname.match(/^\/api\/x402\/stellar\/tools\/([a-z_]+)$/)
  if (!match) {
    sendJson(res, 404, {
      error: 'unknown Stellar x402 endpoint',
      endpoints: [
        'GET /api/x402/stellar/status',
        'GET /api/x402/stellar/proof',
        'GET /api/x402/stellar/receipts',
        'GET /api/x402/stellar/facilitator/supported',
        'POST /api/x402/stellar/facilitator/verify',
        'POST /api/x402/stellar/facilitator/settle',
        ...RAIL_TOOLS.map((t) => `GET+POST /api/x402/stellar/tools/${t}`),
      ],
    })
    return true
  }

  const tool = match[1] as RailToolName
  if (!RAIL_TOOLS.includes(tool)) {
    sendJson(res, 404, { error: `unknown tool '${tool}'`, tools: [...RAIL_TOOLS] })
    return true
  }

  const gate = stellarRailPaywallGate(status)
  if (!gate.ok) {
    sendJson(res, gate.httpStatus, gate.body)
    return true
  }
  // A request that names its network keeps that network first in the challenge, whatever
  // X402_STELLAR_CHALLENGE_ORDER says: naming it is how a buyer asks for the old order.
  const networkNamed = Boolean(wantedNetwork)

  // A probing GET shows the price and exactly what to sign, so a buyer agent can decide
  // without a round trip through a human.
  if (req.method === 'GET') {
    const challenge = stellarRailChallenge(tool, status, process.env, { networkNamed })
    sendChallenge(res, challenge.httpStatus, challenge.body)
    return true
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'use GET for the price and POST to call', price: stellarRailPriceUsd(tool) })
    return true
  }

  // A v2 buyer sends PAYMENT-SIGNATURE, a v1 buyer sends X-PAYMENT. The rail owns that
  // aliasing so the two transports cannot drift apart here and there.
  const header = stellarRailPaymentHeader(req.headers)
  if (!header) {
    const challenge = stellarRailChallenge(tool, status, process.env, { networkNamed })
    sendChallenge(res, challenge.httpStatus, challenge.body)
    return true
  }

  const body = (await readBody(req)) as { agentId?: unknown; txContext?: unknown } | null
  const agentId = typeof body?.agentId === 'string' ? body.agentId : ''
  if (!agentId) {
    sendJson(res, 400, { error: 'agentId is required', input: RAIL_TOOL_CARDS[tool].input, example: RAIL_TOOL_CARDS[tool].example })
    return true
  }
  const out = await stellarRailServeTool(
    tool,
    { agentId, txContext: (body?.txContext ?? null) as TxContext | null },
    header,
    status,
    { networkNamed },
  )
  // A settled call carries its receipt in PAYMENT-RESPONSE, which is where a reference
  // client looks for it. sendChallenge owns the 402 body and header pair, nothing else.
  for (const [k, v] of Object.entries(out.headers ?? {})) res.setHeader(k, v)
  sendChallenge(res, out.httpStatus, out.body)
  return true
}
