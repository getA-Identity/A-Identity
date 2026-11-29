/**
 * Which POSTs are rate limited, and how hard, and the limiter that counts them.
 *
 * Its own module so a test can read it without importing http.ts, which boots a server on
 * import. That is not a detail: the reason this rule went unchecked for so long is that
 * nothing could look at it cheaply. The limiter lives here too, so the MCP hooks charge the
 * very buckets the routes do: a tool that is also a route costs what the POST would.
 */
import { nearTargetOf } from './chains/near/ids.js'

/** The verify-then-pay buckets, named once: its REST routes and its MCP tools are charged to
 *  the same ones (mcpToolBudget), so MCP is not a way around them. */
export const VTP_BUDGET = { bucket: 'vtp', max: 30, windowMs: 60_000 } as const
export const VTP_RECEIPT_BUDGET = { bucket: 'vtp-receipt', max: 30, windowMs: 60_000 } as const

/** The NEAR testnet verdict's bucket, named once: GET /api/near/check is charged to it, and so is
 *  every free trust tool call on a NEAR testnet account (freeToolTargetBudget) and the paid
 *  GET /api/near/x402/check, because all three can start the same block-pinned collection. One
 *  per-IP NEAR budget, whichever door a call uses. */
export const NEAR_CHECK_BUDGET = { bucket: 'near-check', max: 20, windowMs: 60_000 } as const

/** Per-path rate budget, or null when the path isn't limited. */
export function rateBudget(method: string, pathname: string): { bucket: string; max: number; windowMs: number } | null {
  // The free "Before you pay" check behind /check: each call reads the Algorand indexer a
  // dozen times, and it is the one public GET here that anyone can link to.
  if (method === 'GET' && pathname === '/api/algorand/check') return { bucket: 'algorand-check', max: 20, windowMs: 60_000 }
  // The same check for Robinhood Chain and Arbitrum One: a handful of RPC reads, and for an
  // x402 link one outbound GET, in its own bucket. A little looser than the Algorand check's
  // because visitors on a-identity.xyz can arrive through one shared proxy hop, and a demo
  // should not trip on it; the 60 s answer cache absorbs the repeats.
  if (method === 'GET' && (pathname === '/api/robinhood/check' || pathname === '/api/arbitrum/check')) return { bucket: 'evm-pay-check', max: 30, windowMs: 60_000 }
  // The NEAR testnet verdict: one uncached call is a whole block-pinned collection, about thirty
  // JSON-RPC reads (archival ones among them) and two indexer queries against public hosts we do
  // not own. The 60 s answer per account and vault absorbs repeats, and at most four collections
  // run at once server-wide (near-check/check.ts); this bounds one client walking through names.
  // The free trust_preview on a NEAR target is charged to the same bucket (freeToolTargetBudget),
  // and so is the paid copy of the check, GET /api/near/x402/check (near-x402/): a paid call runs
  // the same collection, and its unpaid 402 round trip costs a token too, so one client has one
  // NEAR budget whichever door it uses. That also bounds what a payer whose payment fails after
  // verify can cost the relayer in gas.
  if (method === 'GET' && (pathname === '/api/near/check' || pathname === '/api/near/x402/check')) return { ...NEAR_CHECK_BUDGET }
  // The console's live vault panel. Open on purpose (a vault's limits are public ledger state)
  // and it accepts ANY contract id, so each uncached read is a ledger-entry read plus a dozen
  // simulations against a public RPC we do not own. Sized for a panel that refreshes every
  // few seconds and a reader pasting a handful of addresses into the checker; the 5 s
  // per-contract cache absorbs the refreshes. Separate buckets, so a burst of checker queries
  // cannot blank the panel's own state read.
  if (method === 'GET' && pathname === '/api/stellar/vault/read') return { bucket: 'stellar-vault-read', max: 60, windowMs: 60_000 }
  if (method === 'GET' && pathname === '/api/stellar/vault/is-allowed') return { bucket: 'stellar-vault-is-allowed', max: 30, windowMs: 60_000 }
  // One transaction decoded for the evidence pages. Each uncached hash is an RPC read, a
  // Horizon read and possibly an indexer read; found answers are cached for the process, so
  // the bucket only bounds people walking through hashes nobody has asked for yet.
  if (method === 'GET' && /^\/api\/stellar\/tx\/[^/]+$/.test(pathname)) return { bucket: 'stellar-tx-read', max: 30, windowMs: 60_000 }
  // The passkey page's two public reads: one demo vault, and who paid a transaction's fee.
  // Both are RPC reads with no session in front of them.
  if (method === 'GET' && (pathname === '/api/stellar/passkey/vault' || pathname === '/api/stellar/passkey/fee-payer'))
    return { bucket: 'stellar-passkey-read', max: 30, windowMs: 60_000 }
  // One public verify-then-pay flow record. A single row read, and the evidence a DENY is
  // linked by, so it gets room; the bucket bounds a crawl of nonces, not a reader.
  if (method === 'GET' && /^\/api\/x402\/gateway\/flows\/[^/]+$/.test(pathname)) return { bucket: 'vtp-flow-read', max: 60, windowMs: 60_000 }
  // The flows waiting on one vault: two bounded store reads, and any vault can be named. A page reads
  // it when it opens and when someone asks again; through the site the key is a shared proxy address,
  // so this has room for a few owners at once, and the page says so when it meets a 429.
  if (method === 'GET' && pathname === '/api/x402/gateway/flows') return { bucket: 'vtp-vault-flows', max: 30, windowMs: 60_000 }
  // The admitted vault list: one store read, public and linkable.
  if (method === 'GET' && pathname === '/api/arc/vaults') return { bucket: 'arc-vault-list', max: 60, windowMs: 60_000 }
  if (method !== 'POST') return null
  // Owner-held vault admission, public with no session: a post that is not already known reads
  // every RPC host for a receipt, a transaction and a block and then the vault's state. It signs
  // and spends nothing of ours. A page posts once or twice per vault, so this bounds a script.
  // Through the site the key is a shared proxy address rather than the visitor's, so a 429 here can
  // be someone else's doing: the page says so, and asks again past this window. What bounds the
  // chain reads overall is admissionSlots, in arc-owner-vault-live.ts.
  if (pathname === '/api/arc/vaults') return { bucket: 'arc-vault-admit', max: 10, windowMs: 60_000 }
  // verify-then-pay. The free half of every call is about twenty Arc Mainnet reads (the
  // vault's getters, the payee's registration, a simulated pay()), and it runs before any
  // payment is asked for, so an unpaid caller can repeat it; the receipt route reads every
  // RPC for a receipt, its transaction and its block, and may poll for up to twelve seconds
  // in all. Neither signs or spends anything of ours. Separate buckets, so someone polling a
  // receipt cannot lock themselves out of the next flow. The verify_then_pay and
  // verify_then_pay_receipt MCP tools are charged to these same buckets, per call.
  if (pathname === '/api/x402/gateway/verify-then-pay') return { ...VTP_BUDGET }
  if (/^\/api\/x402\/gateway\/flows\/[^/]+\/receipt$/.test(pathname)) return { ...VTP_RECEIPT_BUDGET }
  // Auth challenges + guest login: cheap to abuse, keep them tight.
  // Passkey ceremonies share the bucket: each options call mints a challenge, each verify runs
  // a signature check, and the sign-in pair is public.
  if (
    pathname === '/api/auth/nonce' || pathname === '/api/auth/verify' || pathname === '/api/auth/login' ||
    pathname === '/api/auth/passkey/register/options' || pathname === '/api/auth/passkey/register/verify' ||
    pathname === '/api/auth/passkey/login/options' || pathname === '/api/auth/passkey/login/verify'
  )
    return { bucket: 'auth', max: 20, windowMs: 60_000 }
  // Passwordless email: sends a real email, so limit hardest.
  if (pathname === '/api/auth/magic/request') return { bucket: 'magic', max: 5, windowMs: 60_000 }
  // Site feedback, from the corner widget and the /feedback page: anonymous, and each accepted call
  // sends a real email. Through the site the key is a shared proxy address, not the visitor's (a
  // few Vercel egress addresses per region, measured), and the deck's closing slide sends a whole
  // Demo Day audience here at once, so the bucket is sized for an audience rather than a person.
  // A direct caller to the backend is still keyed on its own address.
  if (pathname === '/api/feedback') return { bucket: 'site-feedback', max: 30, windowMs: 60_000 }
  // Expensive on-chain demo runs (each spends gas / moves real testnet value).
  if (pathname === '/api/arc/agent-run' || (pathname.startsWith('/api/arc/') && pathname.endsWith('-demo')))
    return { bucket: 'demo', max: 8, windowMs: 60_000 }
  // Marketplace release/dispute run a real ERC-8183 escrow lifecycle from the shared signer.
  if (pathname === '/api/marketplace/release' || pathname === '/api/marketplace/dispute')
    return { bucket: 'demo', max: 8, windowMs: 60_000 }
  // Deploying a vault is the single most expensive write this server makes: a whole
  // contract, not a call. Its own bucket, and a tighter one, because a burst of these
  // drains the signer faster than anything else here and each one is permanent.
  if (pathname === '/api/agents/vault') return { bucket: 'vault-deploy', max: 3, windowMs: 60_000 }
  // Creating a hosted wallet makes a Circle wallet and, within its own ceilings, sends it test
  // USDC from the signer. It is on the default registration path, and the funding has its own
  // per-account and daily ceilings, so this bucket only stops a burst.
  if (pathname === '/api/agents/circle-wallet' || pathname === '/api/agents/starter-funding') return { bucket: 'hosted-wallet', max: 6, windowMs: 60_000 }
  // The Soroban owner-signing pair. Neither spends our gas: `prepare` signs nothing and
  // `submit` broadcasts an envelope whose own source account pays the fee. What they DO
  // spend is our RPC budget, and they are the only endpoints here that will relay bytes a
  // caller handed us, so they are bounded anyway. Prepare is the looser of the two because
  // a console builds one per edit; submit is tighter because a signature is a deliberate act
  // and a burst of them is a retry loop rather than a person. Separate buckets, so a caller
  // stuck re-signing cannot lock themselves out of building the next call.
  if (pathname === '/api/stellar/vault/prepare') return { bucket: 'stellar-vault-prepare', max: 20, windowMs: 60_000 }
  if (pathname === '/api/stellar/vault/submit') return { bucket: 'stellar-vault-submit', max: 10, windowMs: 60_000 }
  // The passkey demo under /api/stellar/passkey/, reachable WITHOUT a session because the
  // public /stellar page has no A-Identity login, which is exactly why every one of its POSTs
  // is bounded here and fail-closed there. The relay forwards bytes to OpenZeppelin Channels
  // under our key after a narrow allowlist check, so it is bounded like submit. The deploy puts
  // a whole contract on chain from the testnet operator key and seeds it with that key's own
  // USDC, so it gets the vault-deploy shape. agent-pay spends the operator key's fee and the
  // vault's balance under a 1 USD cap. The allowlist plan writes nothing on chain but runs a
  // full risk_check, which reads two chains, so it is bounded like prepare. Separate buckets:
  // a caller stuck on one step must not lock themselves out of the next.
  if (pathname === '/api/stellar/passkey/relay') return { bucket: 'passkey-relay', max: 10, windowMs: 60_000 }
  if (pathname === '/api/stellar/passkey/vault/deploy') return { bucket: 'passkey-vault-deploy', max: 3, windowMs: 60_000 }
  if (pathname === '/api/stellar/passkey/agent-pay') return { bucket: 'passkey-agent-pay', max: 10, windowMs: 60_000 }
  if (pathname === '/api/stellar/passkey/allowlist/plan') return { bucket: 'passkey-allowlist-plan', max: 20, windowMs: 60_000 }
  // The CCTP bridge. Preparing one is free, but an operator's EXECUTED bridge burns USDC from
  // a key this server holds and then holds the request open while it polls Iris for the
  // attestation, so it is bounded like the other writes that spend a key of ours, and harder.
  // It had no budget at all, which is how one caller could repeat it as often as they liked.
  if (pathname === '/api/cctp/stellar/bridge') return { bucket: 'cctp-bridge', max: 3, windowMs: 60_000 }
  // Every other POST that broadcasts from the shared signer.
  //
  // The reason was already written down two lines up, for release and dispute, and then
  // applied to exactly those two. These seven spend the same wallet in the same way: an
  // ERC-8004 anchor, a ValidationRegistry KYA write and its revocation, an on-chain
  // register, the ERC-8183 job lifecycle, and executeInstruction, which settles real money.
  // The daily cap bounds what an instruction may MOVE; nothing bounded how many broadcasts
  // could be triggered, and gas is spent whether or not the value is small.
  if (
    pathname === '/api/agents/anchor' ||
    pathname === '/api/agents/kya/verify' ||
    pathname === '/api/agents/kya/revoke' ||
    pathname === '/api/arc/register-onchain' ||
    pathname === '/api/arc/create-job' ||
    pathname === '/api/arc/job/dispute' ||
    pathname === '/api/arc/job/claim-refund' ||
    pathname === '/api/instructions/execute' ||
    pathname === '/api/marketplace/hire' ||
    pathname === '/api/marketplace/accept-bid'
  )
    return { bucket: 'onchain-write', max: 10, windowMs: 60_000 }
  // Free writes that create DURABLE ROWS. No gas, which is exactly why they had no budget:
  // this file read "expensive" as "spends the shared signer", and writes that spend no gas
  // were a deliberate blind spot. That is the hole. A posted task, a bid and a registered
  // agent each append to the single state document that is serialized in full on every
  // save, and an open task is additionally a card every visitor to the board renders. A
  // script opening a task a second is free to the attacker and permanent to us.
  //
  // Per-IP, like every bucket here, so this bounds the BURST. The per-person bounds sit in
  // the domain (openTaskComplaint, agentQuotaComplaint) because a session is the thing a
  // person actually has one of; the two are complementary and neither replaces the other.
  //
  // Separate buckets, not one shared one: a burst of bids must not lock a client out of
  // posting their own work, and neither may lock anyone out of registering an agent.
  // Bidding is the most legitimately frequent of the three (a working agent bids on every
  // open task it can serve), so it gets the most room.
  if (pathname === '/api/marketplace/post-task') return { bucket: 'task-post', max: 5, windowMs: 60_000 }
  if (pathname === '/api/marketplace/bid') return { bucket: 'task-bid', max: 20, windowMs: 60_000 }
  // Rating an agent belongs in exactly this class and was the one member of it left
  // outside. It writes a durable row, and unlike a task or a bid it also feeds reputation:
  // agentReputation reads feedback into its behavior and discipline terms. Rated a few
  // times a minute is a person going through a shortlist; rated dozens of times a minute
  // is not a person. The per-rater bounds sit in the domain (feedbackComplaint), the same
  // division of labor post-task and bid already have with openTaskComplaint.
  if (pathname === '/api/marketplace/feedback') return { bucket: 'feedback', max: 6, windowMs: 60_000 }
  // Every single-agent creation door, not just one: /api/agents is the console's,
  // /api/v1/agents/register is the external self-register, and /api/agents/register and
  // /api/agents/register-url are the manifest doors (inline, or fetched from a URL). They
  // write the same row, so budgeting only some of them would move the spam one path over
  // rather than stop it. The register_agent MCP tool writes it too: it is bounded by the mcp
  // bucket per address and, like all four, by the per-account row ledger below.
  if (
    pathname === '/api/agents' ||
    pathname === '/api/v1/agents/register' ||
    pathname === '/api/agents/register' ||
    pathname === '/api/agents/register-url'
  )
    return { bucket: 'agent-create', max: 10, windowMs: 60_000 }
  // The bulk door. Its own REQUEST bucket, because one request here is up to
  // MAX_BATCH_REGISTER rows and counting it as one write against agent-create would be
  // nonsense in both directions: too tight for a caller sending one batch, far too loose
  // for a caller sending fifty. What actually bounds it is the ROW budget below, which the
  // single-agent doors charge too, so the batch cannot be a way around them.
  if (pathname === '/api/v1/agents/register/batch') return { bucket: 'agent-create-batch', max: 5, windowMs: 60_000 }
  // Celo x402 tool calls each cost the server two facilitator round-trips (verify+settle).
  if (pathname.startsWith('/api/celo/tools/')) return { bucket: 'celo', max: 30, windowMs: 60_000 }
  // On the self-facilitated rail WE broadcast, so each settle spends real gas from our
  // own wallet. That makes these the most abusable POSTs on the server: limit settle
  // hardest, tools next, and leave verify generous because it is read-only.
  if (pathname === '/api/facilitator/settle') return { bucket: 'settle', max: 6, windowMs: 60_000 }
  if (pathname === '/api/facilitator/verify') return { bucket: 'verify', max: 60, windowMs: 60_000 }
  // The Stellar rail spends OUR XLM per settle in exactly the same way, so it gets the
  // same shape of limit. Separate buckets, not shared ones: a burst on one chain must not
  // be able to lock a buyer out of the other.
  if (pathname === '/api/x402/stellar/facilitator/settle') return { bucket: 'stellar-settle', max: 6, windowMs: 60_000 }
  if (pathname === '/api/x402/stellar/facilitator/verify') return { bucket: 'stellar-verify', max: 60, windowMs: 60_000 }
  if (pathname.startsWith('/api/x402/stellar/tools/')) return { bucket: 'stellar-tools', max: 20, windowMs: 60_000 }
  if (pathname.startsWith('/api/x402/tools/')) return { bucket: 'x402tools', max: 20, windowMs: 60_000 }
  // The Algorand rail spends no gas of ours (the facilitator pays the pooled fee), but a
  // paid call now does its work before settlement, and a batch audit runs up to fifty live
  // checks. Unpaid calls stop at the 402 and cost nothing, so the budget is sized for real
  // buyers retrying, not for a crawler reading prices.
  if (pathname.startsWith('/api/x402/algorand/tools/')) return { bucket: 'algorand-tools', max: 30, windowMs: 60_000 }
  // MCP can also drive a release (release_escrow tool) which spends the shared signer, so cap
  // the whole /mcp endpoint. A backstop against escrow-release spam via MCP; normal MCP usage
  // stays well under it. One token per JSON-RPC message, not per POST: a batch runs every
  // message in it (jsonRpcMessageCount). The tools that are also routes are charged to their
  // route's bucket on top (mcpToolBudget).
  if (pathname === '/mcp') return { bucket: 'mcp', max: 40, windowMs: 60_000 }
  return null
}

/**
 * The bucket one MCP tool call is charged to, when the tool is also a budgeted route: the
 * route's own, so a call over MCP costs what the POST would. null for every other tool, which
 * the mcp bucket alone bounds.
 */
export function mcpToolBudget(tool: string): { bucket: string; max: number; windowMs: number } | null {
  if (tool === 'verify_then_pay') return { ...VTP_BUDGET }
  if (tool === 'verify_then_pay_receipt') return { ...VTP_RECEIPT_BUDGET }
  return null
}

/**
 * The bucket one FREE trust tool call is charged to by its target: the near-check bucket when
 * the target is a NEAR testnet account, by the one routing rule gather() uses (chains/near/ids.ts
 * nearTargetOf). Such a call can start the whole block-pinned collection GET /api/near/check
 * runs, so a free preview must not be a way around that route's budget. null for every other
 * target, which costs exactly what it cost before NEAR was read. The paid tools are not charged
 * here: what bounds them is their price.
 */
export function freeToolTargetBudget(target: string | undefined): { bucket: string; max: number; windowMs: number } | null {
  return typeof target === 'string' && nearTargetOf(target) ? { ...NEAR_CHECK_BUDGET } : null
}

/**
 * How many JSON-RPC messages one /mcp POST carries. The MCP transport accepts a batch of up to
 * a hundred and runs them all at once, so a batch is charged per message: one POST is not one
 * request's worth of work.
 */
export function jsonRpcMessageCount(body: unknown): number {
  return Array.isArray(body) ? Math.max(1, body.length) : 1
}

// ── the per-IP request limiter ──────────────────────────────────────────────────────
//
// Fixed-window counters for sensitive and expensive endpoints, per client IP and bucket, so a
// single client cannot spam auth challenges, magic-link emails, the on-chain demo runs, or the
// chain reads behind verify-then-pay. Process-local by design (same as the nonce, KYA and x402
// stores); a horizontally scaled deploy would move this, and those, to a shared store.
const rlBuckets = new Map<string, { count: number; resetAt: number }>()

/** Charge `cost` requests to a bucket. True when the bucket is now over its max, so the
 *  request (or the whole batch) is refused. */
export function rateLimited(key: string, max: number, windowMs: number, cost = 1, now = Date.now()): boolean {
  const b = rlBuckets.get(key)
  if (!b || b.resetAt <= now) {
    rlBuckets.set(key, { count: cost, resetAt: now + windowMs })
    return cost > max
  }
  b.count += cost
  return b.count > max
}

// ── volume budgets: what is counted is ROWS, not requests ───────────────────────────
//
// Everything above counts requests, which is the right unit exactly as long as one request
// writes one row. Bulk registration breaks that assumption: a single POST to
// /api/v1/agents/register/batch writes up to MAX_BATCH_REGISTER agents. Budgeting it per
// request would hand a caller fifty times the allowance the one-at-a-time door gives,
// which is not a batch endpoint, it is a documented way around the limit.
//
// So agent rows get a second budget counted in rows, charged by EVERY door that writes one
// (the console's /api/agents, the API's /api/v1/agents/register, the batch, and the
// manifest doors, which charge it inside registerAgentFromManifest: /api/agents/register,
// /api/agents/register-url and the register_agent MCP tool). One ledger, so no door is a
// route around another.
//
// Keyed on the ACCOUNT rather than the address, because the ceiling this pairs with
// (agentQuotaComplaint) is per account, and a budget that disagreed with the ceiling about
// whose rows these are would be two rules pretending to be one. The per-IP request buckets
// above still bound the burst from a single address, so the two are complementary.
//
// Process-local, like the limiter in http.ts and for the same reason: a horizontally
// scaled deploy moves both to a shared store together.
const volumeBuckets = new Map<string, { count: number; resetAt: number }>()

/**
 * Agent rows one account may create per minute, by account tier.
 *
 * 'default' is 10, the same number the per-request agent-create bucket has always allowed,
 * so an ordinary account's real allowance is unchanged by any of this. 'operator' is the
 * tier a human grants by naming an account in an env allowlist (see accountTier in
 * marketplace.ts): the same decision that lets a fleet EXIST also lets it arrive in a
 * sane amount of time, because a ceiling of 2000 filled at 10 rows a minute is more than
 * three hours of uploading, which sends an operator straight back to opening extra
 * accounts. Nobody is in this tier until someone sets the variable.
 */
export const AGENT_CREATE_VOLUME: Record<string, { max: number; windowMs: number }> = {
  default: { max: 10, windowMs: 60_000 },
  operator: { max: 200, windowMs: 60_000 },
}

/** The row budget for a tier. An unknown tier gets the ordinary one, never the bigger one. */
export function agentCreateVolume(tier: string): { max: number; windowMs: number } {
  return AGENT_CREATE_VOLUME[tier] ?? AGENT_CREATE_VOLUME.default
}

/** What charging a row costs the caller: whether it fit, and when the window reopens. */
export type VolumeCharge = { ok: boolean; used: number; max: number; resetAt: number }

/**
 * Charge one row to a fixed-window volume bucket.
 *
 * Returns rather than throws, and reports `resetAt`, so a caller can always say the honest
 * thing: a 429 with a real Retry-After for a single write, or a named per-row refusal
 * inside a batch. Nothing here drops a row quietly.
 */
export function chargeVolume(key: string, max: number, windowMs: number, now = Date.now()): VolumeCharge {
  const b = volumeBuckets.get(key)
  if (!b || b.resetAt <= now) {
    const fresh = { count: 1, resetAt: now + windowMs }
    volumeBuckets.set(key, fresh)
    return { ok: max >= 1, used: 1, max, resetAt: fresh.resetAt }
  }
  b.count += 1
  return { ok: b.count <= max, used: b.count, max, resetAt: b.resetAt }
}

/**
 * Charge one agent row to an account's budget, at its tier.
 *
 * The single helper every registration door calls, so they cannot end up counting
 * differently. `tier` is a plain string on purpose: this module owns the numbers and
 * marketplace.ts owns who is in which tier, so neither has to import the other.
 */
export function chargeAgentCreate(account: string, tier: string, now = Date.now()): VolumeCharge {
  const { max, windowMs } = agentCreateVolume(tier)
  return chargeVolume(`agent-create:${account}`, max, windowMs, now)
}

// Drop expired buckets, request and volume alike, so neither map can grow without bound.
// unref() so this timer never keeps a process alive on its own, which matters here because
// the tests import this module directly.
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of rlBuckets) if (v.resetAt <= now) rlBuckets.delete(k)
  for (const [k, v] of volumeBuckets) if (v.resetAt <= now) volumeBuckets.delete(k)
}, 5 * 60 * 1000).unref()
