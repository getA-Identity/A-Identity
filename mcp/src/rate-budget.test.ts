/**
 * Every POST that broadcasts from the shared signer must have a rate budget.
 *
 * rateBudget already limited the two marketplace escrow routes, with the reason written
 * down beside them: they "run a real ERC-8183 escrow lifecycle from the shared signer".
 * Seven other POSTs spend that same wallet the same way and had no budget at all, including
 * the vault deploy, which puts a whole contract on chain, and executeInstruction, which
 * settles real money. The daily cap bounds what an instruction may MOVE; nothing bounded
 * how many broadcasts anyone could trigger, and gas is spent whether or not the value is
 * small.
 *
 * Listing the seven is not the fix, because the eighth is one route away. This reads the
 * route files, finds POST handlers that reach a known on-chain write, and fails if any of
 * them is missing from the budget. A new route that spends the signer goes red on the day
 * it is written rather than on the day the wallet is empty.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { rateBudget, agentCreateVolume, chargeAgentCreate, AGENT_CREATE_VOLUME, jsonRpcMessageCount, mcpToolBudget, rateLimited, freeToolTargetBudget, NEAR_CHECK_BUDGET } from './rate-budget.js'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const ROUTES = join(SRC, 'http')

/**
 * Functions that put a transaction on a chain from OUR wallet.
 *
 * Named rather than pattern-matched on purpose: `...Onchain` would catch reads too, and a
 * write that does not follow the naming would be missed silently. A list that has to be
 * edited when a new write lands is the point, because editing it is what makes someone
 * think about the budget.
 */
const SPENDS_GAS = [
  'anchorAgentOnchain', 'provisionAgentVault', 'verifyKya', 'revokeAgentKya',
  'registerAgentOnchain', 'createJobOnchain', 'rejectJobOnchain', 'claimJobRefundOnchain',
  'executeInstruction', 'hireAgent', 'acceptBid', 'deliverWork', 'releaseEscrow',
  'disputeEscrow', 'grantSessionKey', 'payUsdcOnchain', 'payUsdcBatchOnchain',
  // Burns USDC from a server-held bridging key when executed. It sat off this list, and so
  // off the budget, while every verified session could execute it.
  'bridgeCctp',
  // The Soroban writes the passkey demo makes from the testnet operator key: a whole
  // contract, a SEP-41 transfer of our own USDC into it, and the agent's bounded payment.
  // They reach the adapter directly rather than through a platform function, which is
  // exactly why naming them here matters: without these three the scan walks past a route
  // group that deploys contracts and moves money.
  'deployVault', 'sacTransferFromSigner', 'policyPay',
]

/** POST routes in a file, each with the source that follows it up to the next route. */
function postRoutes(source: string): { path: string; body: string }[] {
  const out: { path: string; body: string }[] = []
  const re = /req\.method === 'POST' && url\.pathname === '([^']+)'/g
  const hits = [...source.matchAll(re)]
  hits.forEach((m, i) => {
    const start = m.index ?? 0
    const end = i + 1 < hits.length ? hits[i + 1].index ?? source.length : source.length
    out.push({ path: m[1], body: source.slice(start, end) })
  })
  return out
}

test('the scan finds routes at all, or the assertions below are vacuous', () => {
  const files = readdirSync(ROUTES).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  const total = files.reduce((n, f) => n + postRoutes(readFileSync(join(ROUTES, f), 'utf8')).length, 0)
  assert.ok(total >= 30, `expected the route files to still contain their POST routes, found ${total}`)
})

test('every POST that broadcasts from the shared signer has a rate budget', () => {
  const missing: string[] = []
  for (const file of readdirSync(ROUTES).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))) {
    for (const route of postRoutes(readFileSync(join(ROUTES, file), 'utf8'))) {
      const write = SPENDS_GAS.find((fn) => route.body.includes(`${fn}(`))
      if (!write) continue
      if (!rateBudget('POST', route.path)) missing.push(`${route.path}  (calls ${write}, in ${file})`)
    }
  }
  assert.deepEqual(
    missing, [],
    'these POSTs broadcast from the shared signer with no rate budget, so anyone who can ' +
      'reach them can drain it:\n  ' + missing.join('\n  '),
  )
})

test('the vault deploy is limited harder than an ordinary write, because it is a contract', () => {
  const vault = rateBudget('POST', '/api/agents/vault')
  const write = rateBudget('POST', '/api/agents/anchor')
  assert.ok(vault && write)
  assert.ok(vault.max < write.max, `${vault.max} should be tighter than ${write.max}`)
})

test('a GET is never rate budgeted, and an unknown path is not accidentally limited', () => {
  assert.equal(rateBudget('GET', '/api/agents/vault'), null)
  assert.equal(rateBudget('POST', '/api/definitely-not-a-route'), null)
})

test('the free pay checks on Robinhood Chain and Arbitrum One are budgeted in their own bucket', () => {
  // The two public GETs that read a chain on every call, and one of them fetches a link the
  // caller chose. Their own bucket, so a burst on them cannot lock anyone out of /check/algorand.
  for (const path of ['/api/robinhood/check', '/api/arbitrum/check']) {
    assert.deepEqual(rateBudget('GET', path), { bucket: 'evm-pay-check', max: 30, windowMs: 60_000 })
  }
  assert.notEqual(rateBudget('GET', '/api/robinhood/check')?.bucket, rateBudget('GET', '/api/algorand/check')?.bucket)
  assert.equal(rateBudget('GET', '/api/robinhood/check/codes'), null, 'the static code list is not a chain read')
})

test('the two public vault reads are budgeted in buckets of their own', () => {
  // Both accept any contract id and each uncached call is a ledger-entry read plus a set of
  // simulations, so they are bounded like the pay checks. Separate buckets, so a burst of
  // allowlist checks cannot blank the panel's own state read.
  const read = rateBudget('GET', '/api/stellar/vault/read')
  const allowed = rateBudget('GET', '/api/stellar/vault/is-allowed')
  assert.equal(read?.bucket, 'stellar-vault-read')
  assert.equal(allowed?.bucket, 'stellar-vault-is-allowed')
  assert.equal(rateBudget('GET', '/api/stellar/vaults'), null, 'the registry list is cached for 30 s and stays unbudgeted')
})

test('the decoded-transaction read and the passkey page reads are budgeted too', () => {
  // A hash nobody asked for yet costs an RPC, a Horizon and maybe an indexer read; the two
  // passkey reads are RPC reads with no session in front of them.
  assert.equal(rateBudget('GET', '/api/stellar/tx/09d041ab3c0dbae95b902b0c22be8f6587f43542798701db98a09df948119e02')?.bucket, 'stellar-tx-read')
  assert.equal(rateBudget('GET', '/api/stellar/tx/'), null, 'no hash, no read')
  assert.equal(rateBudget('GET', '/api/stellar/passkey/vault')?.bucket, 'stellar-passkey-read')
  assert.equal(rateBudget('GET', '/api/stellar/passkey/fee-payer')?.bucket, 'stellar-passkey-read')
  assert.equal(rateBudget('GET', '/api/stellar/passkey/status'), null, 'the status is configuration, not a chain read')
})

test('the three verify-then-pay routes are budgeted, each in a bucket of its own', () => {
  // The free half of every flow is about twenty Arc Mainnet reads before any payment is asked
  // for, the receipt route polls every RPC, and the record is the public evidence for a DENY.
  const flowId = '0x' + 'ab'.repeat(32)
  assert.deepEqual(rateBudget('POST', '/api/x402/gateway/verify-then-pay'), { bucket: 'vtp', max: 30, windowMs: 60_000 })
  assert.deepEqual(rateBudget('POST', `/api/x402/gateway/flows/${flowId}/receipt`), { bucket: 'vtp-receipt', max: 30, windowMs: 60_000 })
  assert.deepEqual(rateBudget('GET', `/api/x402/gateway/flows/${flowId}`), { bucket: 'vtp-flow-read', max: 60, windowMs: 60_000 })
  // The list by vault names any vault, and it is two store reads, so it has a bucket of its own.
  assert.deepEqual(rateBudget('GET', '/api/x402/gateway/flows'), { bucket: 'vtp-vault-flows', max: 30, windowMs: 60_000 })
  // The paid tools next door keep their own (absent) budget: these buckets match nothing else.
  assert.equal(rateBudget('POST', '/api/x402/gateway/tools/risk_check'), null)
  assert.equal(rateBudget('GET', `/api/x402/gateway/flows/${flowId}/receipt`), null)
})

test('over MCP the verify-then-pay tools are charged to the buckets of their routes, and a JSON-RPC batch is charged per message', () => {
  // Over MCP a verify_then_pay call is the same twenty Arc reads as the POST, so it costs the
  // same bucket. Every other tool is bounded by the mcp bucket alone.
  const flowId = '0x' + 'ab'.repeat(32)
  assert.deepEqual(mcpToolBudget('verify_then_pay'), rateBudget('POST', '/api/x402/gateway/verify-then-pay'))
  assert.deepEqual(mcpToolBudget('verify_then_pay_receipt'), rateBudget('POST', `/api/x402/gateway/flows/${flowId}/receipt`))
  for (const tool of ['risk_check', 'list_capabilities', 'release_escrow']) assert.equal(mcpToolBudget(tool), null, tool)

  // The transport runs up to a hundred messages from one POST, so a POST is not one request.
  assert.equal(jsonRpcMessageCount({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), 1)
  assert.equal(jsonRpcMessageCount(Array.from({ length: 100 }, (_, i) => ({ jsonrpc: '2.0', id: i, method: 'tools/call' }))), 100)
  assert.equal(jsonRpcMessageCount([]), 1)
  assert.equal(jsonRpcMessageCount(undefined), 1)

  // The door charges the POST once, then the rest of its batch: a hundred messages pass a
  // budget of forty in one go, and nothing in that batch runs.
  const mcp = rateBudget('POST', '/mcp')!
  const now = 1_000_000
  assert.equal(rateLimited('batch-test-a:mcp', mcp.max, mcp.windowMs, 1, now), false)
  assert.equal(rateLimited('batch-test-a:mcp', mcp.max, mcp.windowMs, 99, now), true)
  // A batch that fits is served; the next message past the max is not; a new window starts over.
  assert.equal(rateLimited('batch-test-b:mcp', mcp.max, mcp.windowMs, 1, now), false)
  assert.equal(rateLimited('batch-test-b:mcp', mcp.max, mcp.windowMs, mcp.max - 1, now), false)
  assert.equal(rateLimited('batch-test-b:mcp', mcp.max, mcp.windowMs, 1, now), true)
  assert.equal(rateLimited('batch-test-b:mcp', mcp.max, mcp.windowMs, 1, now + mcp.windowMs), false)
})

test('a free trust tool call on a NEAR testnet account is charged to the near-check bucket, and a call on any other target to none', () => {
  // A NEAR target can start the same block-pinned collection GET /api/near/check runs, so the
  // free preview pays into that route's bucket rather than being a way around it.
  const route = rateBudget('GET', '/api/near/check')
  assert.deepEqual(route, { ...NEAR_CHECK_BUDGET })
  assert.deepEqual(route, { bucket: 'near-check', max: 20, windowMs: 60_000 })
  for (const near of ['aid-demo-merchant.testnet', ' near:testnet:aid-demo-merchant.testnet ', `near:testnet:${'cd'.repeat(32)}`, `near:testnet:0x${'ab'.repeat(20)}`]) {
    assert.deepEqual(freeToolTargetBudget(near), route, near)
  }
  // Every form that is not NEAR testnet costs what it cost before NEAR was read: nothing here.
  for (const other of [
    undefined, '', 'not-a-real-id', 'agent_doesnotexist0', '849980', '#849980',
    `0x${'ab'.repeat(20)}`, `0x${'AB'.repeat(20)}`, 'cd'.repeat(32), 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7',
    'example.com', 'alice.tg', 'alice', 'wrap.near', 'near:mainnet:wrap.near', 'near:betanet:alice.testnet', 'Alice.testnet', 'near:testnet:Bad..id',
  ]) {
    assert.equal(freeToolTargetBudget(other), null, String(other))
  }
  // It names the route's own bucket, so the two doors drain one budget.
  assert.notEqual(freeToolTargetBudget('alice.testnet')?.bucket, rateBudget('GET', '/api/algorand/check')?.bucket)
})

// ── free writes: the blind spot this file had ────────────────────────────────────
//
// Everything above asks "does this POST spend the shared signer". A posted task, a bid and
// a registered agent spend nothing, which is exactly why they had no budget at all, and
// exactly why they are the cheapest thing on the server to abuse: each one appends a
// permanent row to the single state document the server rewrites on every save, and an
// open task is additionally a card every visitor to the board renders. Free to the sender,
// permanent to us, is the shape of "someone opens a thousand tasks on a whim".

test('the free writes that create durable rows are budgeted too, not only the ones that spend gas', () => {
  for (const path of ['/api/marketplace/post-task', '/api/marketplace/bid', '/api/agents', '/api/v1/agents/register']) {
    const budget = rateBudget('POST', path)
    assert.ok(budget, `${path} creates a permanent row for free and must still have a rate budget`)
    assert.ok(budget.max > 0 && budget.windowMs > 0, `${path} needs a real budget, not a zero one`)
  }
})

test('budgeting the free writes did not accidentally limit reading them', () => {
  // /api/agents is a POST route and a GET route at the same path. Only the write is bounded.
  assert.equal(rateBudget('GET', '/api/agents'), null)
  assert.equal(rateBudget('GET', '/api/marketplace/open-tasks'), null)
})

test('a burst on one free write cannot lock a caller out of the others', () => {
  const buckets = ['/api/marketplace/post-task', '/api/marketplace/bid', '/api/agents'].map(
    (p) => rateBudget('POST', p)?.bucket,
  )
  assert.equal(
    new Set(buckets).size, buckets.length,
    `posting, bidding and registering need separate buckets, got ${buckets.join(', ')}`,
  )
})

test('the two agent-registration doors share one budget, so neither is a way around the other', () => {
  const viaConsole = rateBudget('POST', '/api/agents')
  const viaApi = rateBudget('POST', '/api/v1/agents/register')
  assert.ok(viaConsole && viaApi)
  assert.equal(
    viaConsole.bucket, viaApi.bucket,
    'both paths write the same agent row; separate buckets would double the real allowance',
  )
})

test('the manifest doors share the agent-create budget too, so no door is a way around another', () => {
  // POST /api/agents/register and /api/agents/register-url write the same agent row and had
  // no budget at all; register-url also makes an outbound fetch for every call.
  const doors = ['/api/agents', '/api/v1/agents/register', '/api/agents/register', '/api/agents/register-url']
  const buckets = doors.map((p) => rateBudget('POST', p))
  buckets.forEach((b, i) => assert.ok(b, `${doors[i]} writes an agent row and must have a rate budget`))
  assert.deepEqual([...new Set(buckets.map((b) => b?.bucket))], ['agent-create'], 'one bucket for every single-agent door')
  // The owner's own registration view is a read and stays unbudgeted.
  assert.equal(rateBudget('GET', '/api/agents/register'), null)
})

test('rating an agent is budgeted like the other free writes that create rows', () => {
  // Feedback belonged in this class from the day it was written and was simply left out of
  // it: it writes a durable row AND feeds reputation (agentReputation reads it into the
  // behavior and discipline terms), which makes it the one free write where spam changes
  // what the platform SAYS about somebody.
  const budget = rateBudget('POST', '/api/marketplace/feedback')
  assert.ok(budget, 'POST /api/marketplace/feedback creates a permanent row and must have a rate budget')
  assert.equal(rateBudget('GET', '/api/marketplace/feedback'), null, 'reading ratings is not the write')
})

test('the feedback budget sits between spam and normal use, in its own bucket', () => {
  const feedback = rateBudget('POST', '/api/marketplace/feedback')
  const post = rateBudget('POST', '/api/marketplace/post-task')
  const bid = rateBudget('POST', '/api/marketplace/bid')
  assert.ok(feedback && post && bid)
  // A few ratings a minute is a person working through a shortlist; dozens is not a person.
  assert.ok(feedback.max >= post.max && feedback.max <= bid.max, `${feedback.max} should sit in the free-write class`)
  // Its own bucket, so a burst of ratings cannot lock a caller out of posting or bidding.
  assert.equal(new Set([feedback.bucket, post.bucket, bid.bucket]).size, 3)
})

// ── the bulk door, and why a request count stops being a limit there ─────────────

test('the bulk registration door has a request budget of its own', () => {
  const batch = rateBudget('POST', '/api/v1/agents/register/batch')
  assert.ok(batch, 'the batch door writes rows and must have a request budget')
  const single = rateBudget('POST', '/api/v1/agents/register')
  assert.ok(single)
  // Not the single door's bucket: one request here is many rows, so counting it as one
  // write against agent-create would be wrong in both directions. What actually bounds it
  // is the ROW ledger below, which both doors charge.
  assert.notEqual(batch.bucket, single.bucket)
})

test('agent rows are counted per row, so the batch cannot buy a second allowance', () => {
  // The hole this closes: budget the batch per REQUEST and one POST carrying fifty
  // manifests spends one unit of a budget the single door spends one unit per agent on.
  const tier = 'default'
  const { max } = agentCreateVolume(tier)
  const account = `acct-${Math.random()}`
  for (let i = 1; i <= max; i++) {
    assert.equal(chargeAgentCreate(account, tier).ok, true, `row ${i} of ${max} should fit`)
  }
  const over = chargeAgentCreate(account, tier)
  assert.equal(over.ok, false, 'the row after the budget must be refused')
  assert.equal(over.max, max, 'the refusal has to carry the limit so the caller can be told it')
  assert.ok(over.resetAt > Date.now(), 'and when the window reopens, so the caller can retry honestly')
})

test('an operator account gets more room per minute, and everyone else gets what they had', () => {
  // The default is the number the per-request agent-create bucket has always allowed, so
  // an ordinary account's real allowance is unchanged by any of this.
  assert.equal(agentCreateVolume('default').max, rateBudget('POST', '/api/v1/agents/register')?.max)
  assert.ok(
    AGENT_CREATE_VOLUME.operator.max > AGENT_CREATE_VOLUME.default.max,
    'a fleet that may EXIST has to be able to arrive; otherwise the ceiling raise is theatre',
  )
  // An unknown tier gets the ordinary budget, never the bigger one: a typo in a tier name
  // must fail closed.
  assert.deepEqual(agentCreateVolume('operatorr'), AGENT_CREATE_VOLUME.default)
  assert.deepEqual(agentCreateVolume(''), AGENT_CREATE_VOLUME.default)
})

test('a row budget is per account and per window, not one shared pool forever', () => {
  const tier = 'default'
  const { max, windowMs } = agentCreateVolume(tier)
  const a = `acct-a-${Math.random()}`
  const b = `acct-b-${Math.random()}`
  const t0 = Date.now()
  for (let i = 0; i < max + 1; i++) chargeAgentCreate(a, tier, t0)
  assert.equal(chargeAgentCreate(a, tier, t0).ok, false, 'this account is out of room')
  assert.equal(chargeAgentCreate(b, tier, t0).ok, true, 'another account must not pay for it')
  assert.equal(chargeAgentCreate(a, tier, t0 + windowMs + 1).ok, true, 'and the window reopens')
})

test('a rate limited POST is refused before any route handler runs, so it creates no row', () => {
  // Every budget above is a number in a table. This checks the number is enforced where it
  // has to be: ahead of the dispatch, with a return, so a limited feedback POST cannot
  // reach addAgentFeedback and write the row the limit exists to prevent.
  const http = readFileSync(join(SRC, 'http.ts'), 'utf8')
  const limiter = http.indexOf('rateBudget(req.method')
  const refusal = http.indexOf('sendJson(res, 429', limiter)
  const dispatch = http.indexOf('Routes(ctx)')
  assert.ok(limiter > 0, 'http.ts must still consult rateBudget')
  assert.ok(refusal > limiter, 'and answer 429 when the budget is spent')
  assert.ok(refusal < dispatch, 'the refusal has to come BEFORE the route handlers, or the row is already written')
  assert.match(http.slice(refusal, dispatch), /\breturn\b/, 'and it has to return rather than fall through')
})

test('posting a task is limited harder than bidding on one', () => {
  // A bid answers work someone else already posted, so it is the more legitimately frequent
  // of the two: an agent that serves a category bids on every open task in it. A post is
  // the one that creates the listing everyone else then has to load.
  const post = rateBudget('POST', '/api/marketplace/post-task')
  const bid = rateBudget('POST', '/api/marketplace/bid')
  assert.ok(post && bid)
  assert.ok(post.max < bid.max, `posting (${post.max}) should be tighter than bidding (${bid.max})`)
})
