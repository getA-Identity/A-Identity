/**
 * Agent route group (split from http.ts): agent listing/creation, wallets, anchor,
 * vault, session key, Circle wallet, treasury, KYA, reputation, payment policy, plus
 * the signed-in person's own account profile (/api/user/*), which sits here because it
 * is the same avatar write path the agent logo uses.
 * Handlers return true when the request was handled; order within this file mirrors
 * the original http.ts order.
 */
import {
  recordWallet, assignWallet, getWalletBalance, createAgent, listPlatformAgents,
  updateAgentLogo, anchorAgentOnchain, provisionAgentVault, grantAgentSessionKey, getAgentVault,
  provisionCircleWallet, hostedWalletStatus, sendStarterFunding, getAgentCircleWallet, getAgentTreasury, startAgentAutoYield,
  stopAgentAutoYield, startKyaChallenge, startClaimChallenge, verifyAgentClaim, verifyKya, revokeAgentKya, getAgentKya,
  agentReputation, agentPolicy, getUserProfile, updateUserAvatar, getUserWallets, linkUserWallet, unlinkUserWallet,
  startCirclePolicyChallenge, attestCirclePolicy, getCirclePolicyAttestation, circleAgentWalletFor,
} from '../platform.js'
import { accountTier, agentQuotaComplaint } from '../marketplace/marketplace.js'
import { chargeAgentCreate } from '../lib/rate-budget.js'
import { cappedDemoUsd, denyRead, errStatus, publicAgents, readBody, sendJson, stringFields, type RouteCtx } from './shared.js'
import { consumeWalletProof } from './auth-routes.js'
import { walletEcosystemOf } from '../identity/wallet-proof.js'

export async function handleAgentRoutes(ctx: RouteCtx): Promise<boolean> {
  const { req, res, url, callerId } = ctx

  // ── REST /api/agents - real agents this platform knows (no mocks) ─────────────
  if (req.method === 'GET' && url.pathname === '/api/agents') {
    const agents = publicAgents()
    sendJson(res, 200, { total: agents.length, source: 'platform', agents })
    return true
  }

  // ── Platform: wallets ─────────────────────────────────────────────────────────
  if (req.method === 'POST' && url.pathname === '/api/wallets') {
    const body = (await readBody(req).catch(() => null)) as { address?: string } | null
    // No-custody by construction: the client generates the keypair in the browser and only
    // ever sends the public address. The server never generates or returns a private key
    // (the old server-side fallback returned a raw key over HTTP - removed).
    // typeof first: the pattern alone would also pass a one-element array holding an address,
    // and what is recorded here has to be the string itself.
    if (!body?.address || typeof body.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(body.address)) {
      sendJson(res, 400, { error: 'a client-generated wallet address (0x…) is required; the server never creates or holds private keys' })
      return true
    }
    sendJson(res, 201, recordWallet(body.address))
    return true
  }
  if (req.method === 'POST' && url.pathname === '/api/wallets/assign') {
    const body = (await readBody(req).catch(() => null)) as { address?: string; agentId?: string } | null
    if (!body?.address || !body?.agentId) { sendJson(res, 400, { error: 'address and agentId required' }); return true }
    const w = assignWallet(body.address, body.agentId, callerId)
    if ('error' in w) { sendJson(res, errStatus(w.error), w); return true }
    sendJson(res, 200, w)
    return true
  }
  if (req.method === 'GET' && url.pathname === '/api/wallet-balance') {
    const address = url.searchParams.get('address') ?? ''
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) { sendJson(res, 400, { error: 'valid ?address= required' }); return true }
    sendJson(res, 200, await getWalletBalance(address))
    return true
  }

  // ── Platform: agents ──────────────────────────────────────────────────────────
  if (req.method === 'POST' && url.pathname === '/api/agents') {
    const body = (await readBody(req).catch(() => null)) as {
      name?: string; description?: string; category?: string
      capabilities?: string[]; permissions?: Record<string, unknown>; walletAddress?: string
      logoUrl?: string; cardStyle?: unknown
    } | null
    if (!body?.name) { sendJson(res, 400, { error: 'name required' }); return true }
    // Absent, null or empty means no wallet, as on the other registration doors; anything
    // else must be an address, and is refused here before a row is counted or written.
    const wallet: unknown = body.walletAddress
    const hasWallet = wallet !== undefined && wallet !== null && wallet !== ''
    if (hasWallet && (typeof wallet !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(wallet))) {
      sendJson(res, 400, { error: 'walletAddress must be a 0x address (0x and 40 hex characters); nothing was registered' })
      return true
    }
    // Registering is free and writes a durable row, which is the same shape of hole open
    // tasks had. The rate budget bounds how FAST rows arrive; this bounds how many one
    // account ends up holding, which is the number the roster actually feels. Counted over
    // the caller's own agents only, and skipped without a session (the global mutation gate
    // in http.ts already refuses those) so an unowned legacy row can never be charged to
    // someone. A clean, labeled refusal naming the limit, never a silent drop.
    //
    // The ceiling is read at the account's TIER rather than as one flat number, from the
    // same pure rule the other two registration doors call. Without the operator allowlist
    // env set, every account is 'default' and this is the exact ceiling it was before.
    const tier = accountTier(callerId)
    const quota = callerId ? agentQuotaComplaint(listPlatformAgents().filter((a) => a.owner === callerId).length, tier) : null
    if (quota) { sendJson(res, 400, { error: quota }); return true }
    // And the row budget, charged in ROWS to the same ledger the bulk door charges, so
    // neither door is a way around the other's rate. Charged BEFORE the write: a charge
    // taken after it would let the row that broke the limit through.
    if (callerId) {
      const room = chargeAgentCreate(callerId, tier)
      if (!room.ok) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil((room.resetAt - Date.now()) / 1000))))
        sendJson(res, 429, {
          error: `Too many agents registered too quickly: this account may create ${room.max} per minute. Nothing was registered; try again after the window resets.`,
          resetAt: new Date(room.resetAt).toISOString(),
        })
        return true
      }
    }
    const agent = createAgent({
      name: body.name,
      description: body.description ?? '',
      category: body.category ?? 'Other',
      capabilities: Array.isArray(body.capabilities) ? body.capabilities : [],
      permissions: (body.permissions ?? {}) as never,
      walletAddress: hasWallet ? (wallet as string) : undefined,
      logoUrl: body.logoUrl,
      // Sanitized in createAgent: a whole 1..6 sticks, anything else means unset.
      cardStyle: body.cardStyle,
      owner: callerId,
    })
    sendJson(res, 201, { agent })
    return true
  }
  if (req.method === 'GET' && url.pathname === '/api/platform-agents') {
    // Scoped to the caller: the app lists/manages only the agents you own. No session,
    // or a guest with none, gets an empty list (public discovery is /api/marketplace).
    const owned = callerId ? listPlatformAgents().filter((a) => a.owner === callerId) : []
    sendJson(res, 200, { agents: owned })
    return true
  }
  // Set / replace / remove an agent's profile image after registration (owner-only).
  // Registration can already carry a logo; this is the same picture, changeable later.
  // The image travels as the same small inline data: URL the wizard produces (resized to
  // a 96px square in the browser), which fits comfortably inside MAX_BODY_BYTES.
  if (req.method === 'POST' && url.pathname === '/api/agents/logo') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; logoUrl?: string | null } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    // A missing field is NOT a removal. Only an explicit null removes the image, so a
    // client that forgot to send it can never wipe an agent's avatar by accident.
    if (!('logoUrl' in body)) {
      sendJson(res, 400, { error: 'logoUrl required: an inline data:image/... URL to set it, or null to remove it' })
      return true
    }
    // Ownership + the size bound both live in the platform function, which is the same
    // sanitizer registration uses, so the two paths cannot drift.
    const r = updateAgentLogo(body.agentId, body.logoUrl ?? null, callerId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // ── The person signed in: their own account, not the agents they own ──────────
  // Read your own profile. Caller-scoped by construction: the subject comes from the
  // session and there is no query parameter to point this at anyone else. Being signed
  // out is a normal answer here (profile: null), the same posture /api/auth/me takes,
  // rather than a 401 every anonymous page load would log as an error.
  if (req.method === 'GET' && url.pathname === '/api/user/profile') {
    const profile = getUserProfile(callerId)
    sendJson(res, 200, {
      profile: profile
        ? { subject: profile.subject, avatarUrl: profile.avatarUrl, updatedAt: profile.updatedAt }
        : null,
      // Which half of "signed in" this is: a session exists. The write below additionally
      // needs a VERIFIED one (the global mutation gate in http.ts), so a guest reads their
      // own empty profile here and is refused there.
      signedIn: Boolean(callerId),
    })
    return true
  }
  // Set / replace / remove your own profile photo. Same sanitizer and same size bound as
  // an agent logo (both are sanitizeLogoUrl in platform/agents.ts), and the same explicit
  // null-to-remove contract. Behind the verified-session gate every POST /api/* mutation
  // runs through in http.ts, and behind `ownsUser` inside the platform function on top.
  if (req.method === 'POST' && url.pathname === '/api/user/avatar') {
    const body = (await readBody(req).catch(() => null)) as { subject?: string; avatarUrl?: string | null } | null
    // A missing field is NOT a removal, exactly as on the agent path: only an explicit
    // null removes the photo, so a client that forgot to send it cannot wipe one.
    if (!body || !('avatarUrl' in body)) {
      sendJson(res, 400, { error: 'avatarUrl required: an inline data:image/... URL to set it, or null to remove it' })
      return true
    }
    // A body MAY name the account, and if it does it has to be the caller's own. Quietly
    // defaulting to the session subject instead would answer a request aimed at someone
    // else with 200 while changing the sender's own photo, which is worse than a 403.
    const r = updateUserAvatar(body.subject ?? callerId, body.avatarUrl ?? null, callerId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // ── Wallets linked to the person signed in, across ecosystems ────────────────
  // The session subject may itself be a wallet (a wallet sign-in) or an email (a magic
  // link); either way the person can prove control of more wallets, on any ecosystem the
  // registry knows, and have them listed on their account. Read is caller-scoped; the two
  // writes sit behind the verified-session gate and behind `ownsUser` inside the platform.
  if (req.method === 'GET' && url.pathname === '/api/user/wallets') {
    const subjectEcosystem = callerId && ctx.caller?.method === 'wallet' ? walletEcosystemOf(callerId) : null
    sendJson(res, 200, {
      signedIn: Boolean(callerId),
      // The wallet the session IS, when it is one: not linked, but the account's own key.
      session: subjectEcosystem && callerId ? { ecosystem: subjectEcosystem, address: callerId } : null,
      // A wallet is shown as a Circle agent wallet when an agent's owner attested a Circle
      // policy for that address. No new wallet family: it is an EVM address with a claim.
      wallets: getUserWallets(callerId).map((w) => ({ ...w, circleAgentWallet: w.ecosystem === 'evm' ? circleAgentWalletFor(w.address) : null })),
      sessionCircleAgentWallet: subjectEcosystem === 'evm' && callerId ? circleAgentWalletFor(callerId) : null,
    })
    return true
  }
  // Link: the body carries the same { address, message, signature } shape as sign-in, over
  // a nonce minted with purpose 'link' by POST /api/auth/nonce. The signature is verified
  // here, on the wallet's own ecosystem, before the platform records anything.
  if (req.method === 'POST' && url.pathname === '/api/user/wallets/link') {
    const body = (await readBody(req).catch(() => null)) as { address?: string; message?: string; signature?: string; wallet?: string } | null
    const proof = await consumeWalletProof(body ?? {}, 'link')
    if (!proof.ok) { sendJson(res, proof.status, { error: proof.error }); return true }
    const r = linkUserWallet(callerId, { ecosystem: proof.ecosystem, address: proof.address, wallet: typeof body?.wallet === 'string' ? body.wallet : undefined }, callerId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  if (req.method === 'POST' && url.pathname === '/api/user/wallets/unlink') {
    const body = (await readBody(req).catch(() => null)) as { address?: string } | null
    if (!body?.address || typeof body.address !== 'string') { sendJson(res, 400, { error: 'address required' }); return true }
    const r = unlinkUserWallet(callerId, body.address, callerId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Anchor an existing platform agent on-chain (real ERC-8004 register, env-gated)
  if (req.method === 'POST' && url.pathname === '/api/agents/anchor') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = await anchorAgentOnchain(body.agentId, callerId)
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Provision an on-chain policy vault for an agent (deploy + optional funding, env-gated).
  // `chain` names where, by registry id or CAIP-2, and defaults to Arc so a caller that
  // does not send it behaves exactly as it always did. On a Stellar chain the owner must be
  // a G... account (yours), there is no funding step, and pubnet is opt-in server-side.
  if (req.method === 'POST' && url.pathname === '/api/agents/vault') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; fundUsd?: number; ownerAddress?: string; chain?: string } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    // fundUsd is deposited from the shared server signer - cap it like the other demo spends.
    const r = await provisionAgentVault(body.agentId, {
      fundUsd: cappedDemoUsd(body.fundUsd),
      caller: callerId,
      ownerAddress: body.ownerAddress,
      chain: typeof body.chain === 'string' && body.chain.trim() ? body.chain.trim() : undefined,
    })
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Grant / extend / revoke the agent's on-chain SESSION KEY (a time-bounded spend
  // authority on the vault). Owner-only; env-gated. Body: { agentId, durationHours | revoke }.
  if (req.method === 'POST' && url.pathname === '/api/agents/session-key') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; durationHours?: number; expiryUnix?: number; revoke?: boolean } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    // Bound the duration so a caller can't set a nonsensical far-future expiry (max ~30 days).
    const durationHours = typeof body.durationHours === 'number' && Number.isFinite(body.durationHours)
      ? Math.min(Math.max(body.durationHours, 0), 24 * 30)
      : undefined
    const r = await grantAgentSessionKey(body.agentId, { durationHours, expiryUnix: body.expiryUnix, revoke: body.revoke === true }, callerId)
    if (r.reason && !r.granted && !r.ownerGated && (r.reason.startsWith('Forbidden') || r.reason.startsWith('Unknown'))) {
      sendJson(res, errStatus(r.reason), r); return true
    }
    sendJson(res, 200, r)
    return true
  }
  // Read an agent's live on-chain vault policy + balance
  if (req.method === 'GET' && url.pathname === '/api/agents/vault') {
    const agentId = url.searchParams.get('agentId') ?? ''
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    if (denyRead(res, agentId, callerId)) return true
    const r = await getAgentVault(agentId)
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Provision a Circle Agent Wallet for an agent (hosted policy layer, credential-gated)
  if (req.method === 'POST' && url.pathname === '/api/agents/circle-wallet') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; fund?: boolean; primary?: boolean } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = await provisionCircleWallet(body.agentId, { fund: body.fund, primary: body.primary === true, caller: callerId })
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Starter funding for a wallet that did not get it at creation (a key its owner holds, or a
  // hosted wallet whose transfer could not go out). Once per agent, inside the same ceilings.
  if (req.method === 'POST' && url.pathname === '/api/agents/starter-funding') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = await sendStarterFunding(body.agentId, { caller: callerId })
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Whether a hosted wallet can be offered right now, and whether it would arrive funded. No
  // network call and nothing about any agent: a registration form reads it before it asks.
  if (req.method === 'GET' && url.pathname === '/api/agents/circle-wallet/status') {
    sendJson(res, 200, await hostedWalletStatus(callerId))
    return true
  }
  // Read an agent's live Circle Agent Wallet state + balances
  if (req.method === 'GET' && url.pathname === '/api/agents/circle-wallet') {
    const agentId = url.searchParams.get('agentId') ?? ''
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    if (denyRead(res, agentId, callerId)) return true
    const r = await getAgentCircleWallet(agentId)
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // ── Treasury: idle-balance auto-yield into USYC (Circle's yield-bearing token) ──
  // Live multi-asset balances + deployable idle + projected USYC earnings (read-only)
  if (req.method === 'GET' && url.pathname === '/api/agents/treasury') {
    const agentId = url.searchParams.get('agentId') ?? ''
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    if (denyRead(res, agentId, callerId)) return true
    const capParam = url.searchParams.get('cap')
    const cap = capParam !== null && Number.isFinite(Number(capParam)) ? Number(capParam) : undefined
    const r = await getAgentTreasury(agentId, cap)
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Owner authorizes (or turns off) auto-yield at a working-capital cap
  if (req.method === 'POST' && url.pathname === '/api/agents/treasury') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; capUsd?: number; enabled?: boolean } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r =
      body.enabled === false
        ? stopAgentAutoYield(body.agentId, callerId)
        : await startAgentAutoYield(body.agentId, typeof body.capUsd === 'number' ? body.capUsd : 25, callerId)
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // ── Claim: the on-chain owner takes over a record we imported for them ─────────
  // Open on purpose, unlike the KYA pair above, which is owner-gated. An unclaimed record
  // belongs to whoever holds the token, and gating the claim behind the account that
  // IMPORTED it would let a squatter hold someone's agent hostage. The signature and the
  // live ownerOf read are the gate; the session only decides who ends up owning the row.
  if (req.method === 'POST' && url.pathname === '/api/agents/claim/challenge') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = startClaimChallenge(body.agentId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  if (req.method === 'POST' && url.pathname === '/api/agents/claim/verify') {
    // Any verified session reaches this route, whoever owns the record, so each field is
    // checked to be a string before any string method or pattern meets it: any other type is
    // answered 400, naming the field.
    const read = stringFields(await readBody(req).catch(() => null), ['agentId', 'message', 'signature', 'address'])
    if (!read.ok) { sendJson(res, 400, { error: read.error }); return true }
    const body = read.fields
    if (!body.agentId || !body.message || !body.signature || !body.address) {
      sendJson(res, 400, { error: 'agentId, message, signature and address required' }); return true
    }
    const r = await verifyAgentClaim(body.agentId, body.message, body.signature, body.address, callerId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }

  // ── KYA (Know Your Agent): prove the agent controls its wallet ─────────────────
  // Start a challenge for the agent to sign (owner-only)
  if (req.method === 'POST' && url.pathname === '/api/agents/kya/challenge') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = startKyaChallenge(body.agentId, callerId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Finish KYA: verify the wallet signature, mark verified, attest on-chain (best-effort)
  if (req.method === 'POST' && url.pathname === '/api/agents/kya/verify') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; message?: string; signature?: string; chain?: string } | null
    if (!body?.agentId || !body?.message || !body?.signature) {
      sendJson(res, 400, { error: 'agentId, message, signature required' }); return true
    }
    // `chain` is optional and only matters for a smart contract account: it names the
    // registry chain whose ERC-1271 answer is asked for. Without it every EVM chain is.
    const chain = typeof body.chain === 'string' && body.chain.trim() ? body.chain.trim() : undefined
    const r = await verifyKya(body.agentId, body.message, body.signature, callerId, { chain })
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Revoke KYA: flag the agent as an incident (owner-only). risk_check then DENYs it; the
  // agent is no longer hireable. Best-effort negative on-chain attestation (tag "revoked").
  if (req.method === 'POST' && url.pathname === '/api/agents/kya/revoke') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; reason?: string } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = await revokeAgentKya(body.agentId, body.reason ?? '', callerId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // ── Owner-attested Circle agent wallet policy ─────────────────────────────────
  // The owner pastes `circle wallet limit --output json`; we hash it and hand back the
  // message the wallet signs (key or ERC-1271 contract account). Only bands and the signed
  // hash are stored, never the policy. Owner-gated on both writes.
  if (req.method === 'POST' && url.pathname === '/api/agents/circle-policy/challenge') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; policy?: unknown } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const policyText = typeof body.policy === 'string' ? body.policy : body.policy && typeof body.policy === 'object' ? JSON.stringify(body.policy) : ''
    const r = startCirclePolicyChallenge(body.agentId, policyText, callerId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  if (req.method === 'POST' && url.pathname === '/api/agents/circle-policy/attest') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; policy?: unknown; message?: string; signature?: string; chain?: string } | null
    if (!body?.agentId || !body?.message || !body?.signature) { sendJson(res, 400, { error: 'agentId, policy, message, signature required' }); return true }
    const policyText = typeof body.policy === 'string' ? body.policy : body.policy && typeof body.policy === 'object' ? JSON.stringify(body.policy) : ''
    const chain = typeof body.chain === 'string' && body.chain.trim() ? body.chain.trim() : undefined
    const r = await attestCirclePolicy(body.agentId, policyText, body.message, body.signature, callerId, { chain })
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // The attestation read has a path of its own. It used to answer at /api/agents/circle-policy,
  // which is the owner-gated CLI plan in guardrail-routes.ts, and this group is dispatched
  // first: from 2026-09-10 the plan was unreachable and the console's Circle panel was handed
  // an attestation it could not render. Left ungated, as it shipped.
  if (req.method === 'GET' && url.pathname === '/api/agents/circle-policy/attestation') {
    const agentId = url.searchParams.get('agentId') ?? ''
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = getCirclePolicyAttestation(agentId)
    if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Read an agent's KYA status + live on-chain validation
  if (req.method === 'GET' && url.pathname === '/api/agents/kya') {
    const agentId = url.searchParams.get('agentId') ?? ''
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = await getAgentKya(agentId)
    if ('error' in r && typeof r.error === 'string') { sendJson(res, errStatus(r.error), r); return true }
    sendJson(res, 200, r)
    return true
  }
  // Reputation for one agent, computed from real activity
  if (req.method === 'GET' && url.pathname === '/api/agents/reputation') {
    const agentId = url.searchParams.get('agentId') ?? ''
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = agentReputation(agentId)
    sendJson(res, 'error' in r ? 404 : 200, r)
    return true
  }
  // Live policy for one agent (limits + today's spend + reset time)
  if (req.method === 'GET' && url.pathname === '/api/agents/policy') {
    const agentId = url.searchParams.get('agentId') ?? ''
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    if (denyRead(res, agentId, callerId)) return true
    const p = agentPolicy(agentId)
    sendJson(res, 'error' in p ? 404 : 200, p)
    return true
  }

  return false
}
