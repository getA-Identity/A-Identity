/**
 * What a request hands this server is bounded before anything reads or stores it.
 *
 * These drive the real listener from http.ts on an ephemeral port on 127.0.0.1, the way
 * guard.test.ts does: an email is measured before it is matched, a body is refused past a
 * nesting depth, a body that cannot be parsed is a 400 on every route (JSON-RPC -32700 on
 * /mcp), and a field a route stores has to be a string within its bound. Each case ends on
 * what matters afterwards: nothing was stored, the next request is served, the state still
 * writes. The values are plain ones just past each limit.
 *
 * Nothing here leaves this machine: the state is in memory only, the mail sender has no key,
 * and the one outbound fetch (a hosted manifest) is stood in.
 *
 * The listener charges its per-address budgets as it does in production, and every request
 * here comes from 127.0.0.1, so the file as a whole stays under them: 5 a minute to the
 * magic-link route (4 sent), 10 to the four single-registration doors together (10 sent), 20 to
 * the sign-in routes (8 sent), 40 to /mcp (6 sent). Count before adding a request to one of them.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { issueToken } from '../auth/session.js'
import { EMAIL_MAX } from '../marketplace/feedback.js'
import { MAX_JSON_DEPTH } from '../lib/json-text.js'
import { createAgent } from '../platform/agents.js'
import { __resetPlatformStateForTests, type State } from '../platform/core.js'
import { INSTRUCTION_MEMO_MAX, INSTRUCTION_PAYEE_MAX } from '../platform/instructions.js'
import { publicTransport } from '../lib/public-fetch.js'
import { flushStateDurably } from '../storage.js'
import { handleX402GatewayRoutes } from './x402-gateway-routes.js'
import type { RouteCtx } from './shared.js'

// Memory only: nothing below is written to the data file.
const state = __resetPlatformStateForTests()
// No mail key in this process: the one email below that is short enough to be sent stops at
// the sender, which answers that it is not configured and sends nothing.
delete process.env.RESEND_API_KEY
// http.ts loads state, listens on PORT and starts its workers on import, unless this is set
// first; with it set, the import hands over the listener and nothing else.
;(globalThis as Record<symbol, unknown>)[Symbol.for('a-identity.http.listener-only')] = true
const { requestListener } = await import('../http.js')

type Reply = { status: number; body: string; json: Record<string, unknown> | null }

function parsed(body: string): Record<string, unknown> | null {
  try {
    return JSON.parse(body) as Record<string, unknown>
  } catch {
    return null
  }
}

async function serve(listener: http.RequestListener): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer(listener)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function send(port: number, path: string, opts: { method?: string; headers?: http.OutgoingHttpHeaders; body?: string } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: opts.headers, agent: false },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body, json: parsed(body) }))
      },
    )
    req.on('error', reject)
    req.end(opts.body)
  })
}

/** POST a JSON body: an object is written as JSON, a string is sent exactly as it is. */
const post = (port: number, path: string, body: unknown, headers: http.OutgoingHttpHeaders = {}) =>
  send(port, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

/** Run `fn` with console.error collected rather than printed, and hand back what was logged. */
async function logged<T>(fn: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = []
  const real = console.error
  console.error = (...args: unknown[]) => {
    lines.push(args.map((a) => (a instanceof Error ? a.stack ?? a.message : String(a))).join(' '))
  }
  try {
    return { value: await fn(), lines }
  } finally {
    console.error = real
  }
}

/** The request a case ends on: the same listener still answers. */
async function stillServing(port: number): Promise<void> {
  const next = await send(port, '/api/auth/me')
  assert.equal(next.status, 200, 'the next request is served')
  assert.deepEqual(next.json, { authenticated: false })
}

/** Write the state through the real write path into a stand-in pool, and hand back the text written. */
async function written(live: State): Promise<string> {
  let text = ''
  const result = await flushStateDurably(live, async () => ({
    query: async (_sql: string, params: unknown[]) => {
      text = params[1] as string
      return { rows: [] }
    },
  }))
  assert.deepEqual(result, { ok: true }, 'the state is written')
  return text
}

/** `depth` arrays inside each other. As the value of a field of a body, the body is one level deeper. */
const nested = (depth: number) => `${'['.repeat(depth)}${']'.repeat(depth)}`

/**
 * A generous ceiling for one request and its answer on a busy machine. Each case below takes
 * about a millisecond; the ceiling is here so that a check whose cost grows with the size of
 * what it is sent shows up as a failure.
 */
const ANSWER_WITHIN_MS = 1_000

const OWNER = `0x${'5e'.repeat(20)}`
/** A verified session: a wallet sign-in, which is free. */
const SESSION = { Authorization: `Bearer ${issueToken(OWNER, 'wallet')}` }
const WALLET = `0x${'a1'.repeat(20)}`
const PAYEE = `0x${'b2'.repeat(20)}`

test('an email longer than 254 characters is refused before it is matched, and the next request is served', async () => {
  const server = await serve(requestListener)
  try {
    const emailOf = (length: number) => `${'a'.repeat(length - '@example.test'.length)}@example.test`
    // One character over the limit, a few over, and one as large as a body can carry.
    for (const length of [EMAIL_MAX + 1, 300, 250_000]) {
      const email = emailOf(length)
      assert.equal(email.length, length)
      const started = performance.now()
      const reply = await post(server.port, '/api/auth/magic/request', { email })
      const elapsed = performance.now() - started
      assert.equal(reply.status, 400, `an email of ${length} characters`)
      assert.deepEqual(reply.json, { error: 'A valid email is required' })
      assert.ok(elapsed < ANSWER_WITHIN_MS, `an email of ${length} characters was answered in ${elapsed.toFixed(1)} ms`)
      await stillServing(server.port)
    }
    // At the limit the address is still read as one: it reaches the sender, which has no key here.
    const atLimit = await post(server.port, '/api/auth/magic/request', { email: emailOf(EMAIL_MAX) })
    assert.equal(atLimit.status, 501, atLimit.body.slice(0, 200))
    assert.equal(atLimit.json?.sent, false)
  } finally {
    await server.close()
  }
})

test('a nonce request with a purpose that is not a string answers 400, and one with no purpose is a sign-in as before', async () => {
  const server = await serve(requestListener)
  try {
    for (const purpose of [5, true, ['link'], { is: 'link' }]) {
      const reply = await post(server.port, '/api/auth/nonce', { address: WALLET, purpose })
      assert.equal(reply.status, 400, JSON.stringify(purpose))
      assert.deepEqual(reply.json, { error: 'purpose must be a string' }, JSON.stringify(purpose))
    }
    // Absent and null both leave it out; 'link' is the one purpose there is besides signing in.
    const signIn = /^A-Identity: sign in with your wallet\./
    const link = /^A-Identity: link this wallet to your account\./
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ address: WALLET }, signIn],
      [{ address: WALLET, purpose: null }, signIn],
      [{ address: WALLET, purpose: 'link' }, link],
      [{ address: WALLET, purpose: 'anything else' }, signIn],
    ]
    for (const [body, message] of cases) {
      const reply = await post(server.port, '/api/auth/nonce', body)
      assert.equal(reply.status, 200, JSON.stringify(body))
      assert.match(String(reply.json?.message), message, JSON.stringify(body))
    }
  } finally {
    await server.close()
  }
})

test('POST /mcp answers a body that cannot be parsed with 400 and JSON-RPC code -32700, and keeps serving', async () => {
  const server = await serve(requestListener)
  const rpc = (body: string) =>
    send(server.port, '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body })
  try {
    const cannotBeParsed = [
      '{"jsonrpc":"2.0","id":1,"method":',
      'tools/list',
      '[1,]',
      // Valid JSON, one level past the nesting limit.
      `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":${nested(MAX_JSON_DEPTH)}}`,
    ]
    for (const body of cannotBeParsed) {
      const { value: reply, lines } = await logged(() => rpc(body))
      assert.equal(reply.status, 400, body.slice(0, 60))
      assert.deepEqual(reply.json, { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }, body.slice(0, 60))
      assert.deepEqual(lines, [], 'the caller is told what was wrong; nothing is logged as a failure of the server')
      await stillServing(server.port)
    }
    // A request that parses is served as before, at the nesting limit too.
    const served = [
      '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
      `{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{"x":${nested(MAX_JSON_DEPTH - 2)}}}`,
    ]
    for (const body of served) {
      const reply = await rpc(body)
      assert.equal(reply.status, 200, reply.body.slice(0, 200))
      const tools = (reply.json?.result as { tools?: unknown[] } | undefined)?.tools
      assert.ok(Array.isArray(tools) && tools.length > 0, 'tools/list answers with the tools')
    }
  } finally {
    await server.close()
  }
})

test('a route that reads its body with no catch of its own answers 400 for a body that cannot be parsed', async () => {
  const server = await serve(requestListener)
  try {
    const routes = [
      '/api/facilitator/verify',
      '/api/facilitator/settle',
      '/api/x402/stellar/facilitator/verify',
      '/api/x402/stellar/facilitator/settle',
      '/api/x402/gateway/tools/trust_preview',
    ]
    for (const path of routes) {
      const { value: reply, lines } = await logged(() => post(server.port, path, '{"paymentPayload":'))
      assert.equal(reply.status, 400, path)
      assert.equal(reply.json?.error, 'the request could not be parsed', path)
      assert.ok(typeof reply.json?.reason === 'string' && reply.json.reason.length > 0, `${path} gives the parser's reason`)
      assert.deepEqual(lines, [], `${path}: a body the caller has to fix is not logged as a failure of the route`)
      await stillServing(server.port)
    }
  } finally {
    await server.close()
  }
})

test('a body nested one level past the limit answers 400 and stores nothing, one at the limit is read, and the state is still written', async () => {
  const server = await serve(requestListener)
  try {
    const refused = { error: 'the request could not be parsed', reason: `JSON nested deeper than ${MAX_JSON_DEPTH} levels is not accepted` }
    const over = await post(server.port, '/api/facilitator/verify', `{"x":${nested(MAX_JSON_DEPTH)}}`)
    assert.equal(over.status, 400)
    assert.deepEqual(over.json, refused)
    // As large as a body can be, with the extra level after all of its text: refused as quickly.
    const started = performance.now()
    const large = await post(server.port, '/api/facilitator/verify', `{"pad":"${'a'.repeat(250_000)}","x":${nested(MAX_JSON_DEPTH)}}`)
    const elapsed = performance.now() - started
    assert.equal(large.status, 400)
    assert.deepEqual(large.json, refused)
    assert.ok(elapsed < ANSWER_WITHIN_MS, `a body of 250,000 characters was answered in ${elapsed.toFixed(1)} ms`)
    // At the limit the body is read, and the route gives its own answer to what it holds.
    const read = await post(server.port, '/api/facilitator/verify', `{"x":${nested(MAX_JSON_DEPTH - 1)}}`)
    assert.equal(read.status, 400)
    assert.equal(read.json?.isValid, false, read.body.slice(0, 200))
    assert.equal(read.json?.error, undefined)

    // A registration reads its body with a catch of its own, so a body it cannot read is a body
    // with no name. The nested value sits two levels down: the body, then its permissions.
    const registration = (levels: number) => `{"name":"Nested","description":"a registration","permissions":{"payeeAllowlist":${nested(levels)}}}`
    const before = state.agents.length
    const tooDeep = await post(server.port, '/api/agents', registration(MAX_JSON_DEPTH - 1), SESSION)
    assert.equal(tooDeep.status, 400)
    assert.deepEqual(tooDeep.json, { error: 'name required' })
    assert.equal(state.agents.length, before, 'nothing was registered')
    // At the limit it registers, and the nested value is not what is stored.
    const atLimit = await post(server.port, '/api/agents', registration(MAX_JSON_DEPTH - 2), SESSION)
    assert.equal(atLimit.status, 201, atLimit.body.slice(0, 200))
    assert.equal(state.agents.length, before + 1)
    assert.deepEqual(state.agents.at(-1)?.permissions.payeeAllowlist, [])

    const text = await written(state)
    assert.equal(text.includes('[[['), false, 'no nested value is in the state')
    await stillServing(server.port)
  } finally {
    await server.close()
  }
})

test('POST /api/instructions refuses a memo or payee that is not a string or is past its bound, stores nothing, and the state is still written', async () => {
  const server = await serve(requestListener)
  try {
    // Registered in memory, not through a door: the doors' budget is spent by the tests about them.
    const agent = createAgent({ name: 'Instruction bounds', description: 'a test agent', category: 'Other', capabilities: ['Payments'], permissions: {}, owner: OWNER })
    const base = { agentId: agent.id, type: 'payment', amountUsd: 0.5, payee: PAYEE }
    const storedBefore = state.instructions.length
    const memoError = 'memo must be a string of at most 500 characters'
    const payeeError = 'payee must be a string of 1 to 208 characters'
    assert.deepEqual([INSTRUCTION_MEMO_MAX, INSTRUCTION_PAYEE_MAX], [500, 208])

    const refused: [Record<string, unknown>, string][] = [
      [{ memo: { note: 'Invoice 1041' } }, memoError],
      [{ memo: ['Invoice 1041'] }, memoError],
      [{ memo: 1041 }, memoError],
      [{ memo: JSON.parse(nested(8)) }, memoError],
      [{ memo: 'm'.repeat(INSTRUCTION_MEMO_MAX + 1) }, memoError],
      [{ payee: [PAYEE] }, payeeError],
      [{ payee: { address: PAYEE } }, payeeError],
      [{ payee: 'p'.repeat(INSTRUCTION_PAYEE_MAX + 1) }, payeeError],
    ]
    for (const [fields, error] of refused) {
      const reply = await post(server.port, '/api/instructions', { ...base, ...fields }, SESSION)
      assert.equal(reply.status, 400, JSON.stringify(fields).slice(0, 80))
      assert.deepEqual(reply.json, { error }, JSON.stringify(fields).slice(0, 80))
      assert.equal(state.instructions.length, storedBefore, 'a refused instruction is not stored')
    }

    // The same instruction with a line of text for a memo is created, at the bounds too.
    const created = await post(server.port, '/api/instructions', { ...base, memo: 'Invoice 1041' }, SESSION)
    assert.equal(created.status, 201, created.body.slice(0, 200))
    assert.equal(created.json?.memo, 'Invoice 1041')
    const atBounds = await post(server.port, '/api/instructions', { ...base, payee: 'p'.repeat(INSTRUCTION_PAYEE_MAX), memo: 'm'.repeat(INSTRUCTION_MEMO_MAX) }, SESSION)
    assert.equal(atBounds.status, 201, atBounds.body.slice(0, 200))
    assert.equal(state.instructions.length, storedBefore + 2)

    const stored = JSON.parse(await written(state)) as State
    assert.deepEqual(stored.instructions.slice(storedBefore).map((ix) => ix.memo), ['Invoice 1041', 'm'.repeat(INSTRUCTION_MEMO_MAX)])
    await stillServing(server.port)
  } finally {
    await server.close()
  }
})

test('every registration door and the wallet route take a wallet address only as a string', async () => {
  const server = await serve(requestListener)
  try {
    const agentsBefore = state.agents.length
    const walletsBefore = state.wallets.length
    // The pattern alone would pass an array holding one address: it is matched as text.
    const notAnAddress = 'walletAddress must be a 0x address (0x and 40 hex characters); nothing was registered'
    for (const walletAddress of [[WALLET], '0x123']) {
      const reply = await post(server.port, '/api/agents', { name: 'Wallet type', walletAddress }, SESSION)
      assert.equal(reply.status, 400, JSON.stringify(walletAddress))
      assert.deepEqual(reply.json, { error: notAnAddress }, JSON.stringify(walletAddress))
    }
    const external = await post(server.port, '/api/v1/agents/register', { name: 'Wallet type', walletAddress: [WALLET] }, SESSION)
    assert.equal(external.status, 400)
    assert.deepEqual(external.json, { error: 'walletAddress must be a 0x address' })
    const batch = await post(server.port, '/api/v1/agents/register/batch', { agents: [{ name: 'Wallet type', walletAddress: [WALLET] }] }, SESSION)
    assert.equal(batch.status, 200, batch.body.slice(0, 200))
    assert.deepEqual(batch.json, { requested: 1, registered: 0, rejected: 1, results: [{ index: 0, ok: false, name: 'Wallet type', error: 'walletAddress must be a 0x address' }] })
    assert.equal(state.agents.length, agentsBefore, 'no door registered anything')

    const wallet = await post(server.port, '/api/wallets', { address: [WALLET] }, SESSION)
    assert.equal(wallet.status, 400)
    assert.equal(state.wallets.length, walletsBefore, 'and no wallet was recorded')

    // An address as a string is recorded and registered as before, and none at all is no wallet.
    const recorded = await post(server.port, '/api/wallets', { address: WALLET }, SESSION)
    assert.equal(recorded.status, 201, recorded.body.slice(0, 200))
    assert.equal(state.wallets.length, walletsBefore + 1)
    const withWallet = await post(server.port, '/api/agents', { name: 'With a wallet', walletAddress: WALLET }, SESSION)
    assert.equal(withWallet.status, 201, withWallet.body.slice(0, 200))
    assert.equal((withWallet.json?.agent as { walletAddress: unknown }).walletAddress, WALLET)
    const without = await post(server.port, '/api/agents', { name: 'Without a wallet', walletAddress: null }, SESSION)
    assert.equal(without.status, 201, without.body.slice(0, 200))
    assert.equal((without.json?.agent as { walletAddress: unknown }).walletAddress, null)
    // An empty field, as a form sends it, is no wallet either.
    const empty = await post(server.port, '/api/agents', { name: 'An empty wallet field', walletAddress: '' }, SESSION)
    assert.equal(empty.status, 201, empty.body.slice(0, 200))
    assert.equal((empty.json?.agent as { walletAddress: unknown }).walletAddress, null)
    assert.equal(state.agents.length, agentsBefore + 3)
    await written(state)
  } finally {
    await server.close()
  }
})

test('a claim is verified only from string fields: any other type answers 400 naming the field', async () => {
  const server = await serve(requestListener)
  try {
    const cases: [Record<string, unknown>, string][] = [
      [{ agentId: 7, message: 'm', signature: 's', address: WALLET }, 'agentId must be a string'],
      [{ agentId: 'agent_claim', message: {}, signature: [], address: 5 }, 'message, signature and address must be strings'],
      [{ agentId: 'agent_claim', message: 'm', signature: 's', address: [WALLET] }, 'address must be a string'],
    ]
    for (const [body, error] of cases) {
      const reply = await post(server.port, '/api/agents/claim/verify', body, SESSION)
      assert.equal(reply.status, 400, JSON.stringify(body))
      assert.deepEqual(reply.json, { error }, JSON.stringify(body))
    }
    // With strings the route reads the claim as before: this one names no record.
    const unknown = await post(server.port, '/api/agents/claim/verify', { agentId: 'agent_claim', message: 'm', signature: 's', address: WALLET }, SESSION)
    assert.equal(unknown.status, 404)
    assert.deepEqual(unknown.json, { error: 'Unknown agent' })
  } finally {
    await server.close()
  }
})

test('a hosted manifest nested past the limit is refused with 400 and registers nothing, and one at the limit registers', async () => {
  // The route fetches the manifest itself; here fetch serves whatever `served` holds.
  let served = ''
  const realRequest = publicTransport.request
  publicTransport.request = async () => new Response(served, { status: 200, headers: { 'content-type': 'application/json' } })
  const server = await serve(requestListener)
  try {
    // Public, so the URL filter lets it through, and not an explorer page, so no chain is read.
    const url = 'https://example.com/agent.json'
    const before = state.agents.length
    served = `{"name":"Hosted too deep","extensions":${nested(MAX_JSON_DEPTH)}}`
    const tooDeep = await post(server.port, '/api/agents/register-url', { url }, SESSION)
    assert.equal(tooDeep.status, 400, tooDeep.body.slice(0, 200))
    assert.equal(
      tooDeep.json?.error,
      `manifest fetch failed: the document is nested too deeply to be a manifest (JSON nested deeper than ${MAX_JSON_DEPTH} levels is not accepted)`,
    )
    assert.equal(state.agents.length, before, 'nothing was registered')

    served = `{"name":"Hosted at the limit","extensions":${nested(MAX_JSON_DEPTH - 1)}}`
    const atLimit = await post(server.port, '/api/agents/register-url', { url }, SESSION)
    assert.equal(atLimit.status, 201, atLimit.body.slice(0, 200))
    assert.equal(state.agents.length, before + 1)
    assert.equal(state.agents.at(-1)?.name, 'Hosted at the limit')
    const text = await written(state)
    assert.equal(text.includes('[[['), false, 'no nested value is in the state')
  } finally {
    publicTransport.request = realRequest
    await server.close()
  }
})

test('a txContext sent in the query is read within the nesting limit, and past it is no context', async () => {
  // The free preview, with the tool itself stood in so the input the route built can be read.
  const inputOf = async (txContext: string) => {
    let seen: unknown
    const res = {
      setHeader: () => undefined,
      writeHead() {
        return this
      },
      end: () => undefined,
    }
    const url = new URL(`http://localhost/api/x402/gateway/tools/trust_preview?agentId=agent_1&txContext=${encodeURIComponent(txContext)}`)
    const ctx: RouteCtx = { req: { method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } } as never, res: res as never, url, caller: null, callerId: undefined }
    const handled = await handleX402GatewayRoutes(ctx, {
      freeTool: async (input) => {
        seen = input.txContext
        return { tool: 'trust_preview' }
      },
    })
    assert.equal(handled, true)
    return seen
  }
  assert.deepEqual(await inputOf('{"amountUsd":25,"payee":"0xabc"}'), { amountUsd: 25, payee: '0xabc' })
  assert.deepEqual(await inputOf(`{"route":${nested(MAX_JSON_DEPTH - 1)}}`), { route: JSON.parse(nested(MAX_JSON_DEPTH - 1)) })
  assert.equal(await inputOf(`{"route":${nested(MAX_JSON_DEPTH)}}`), null)
  // Text that is not JSON was no context before, and still is.
  assert.equal(await inputOf('{"amountUsd":'), null)
})

test('a search word that is a name every object has is a word like any other', async () => {
  const server = await serve(requestListener)
  try {
    createAgent({ name: 'Constructor of reports', description: 'builds a report', category: 'Other', capabilities: ['Reports'], permissions: {}, owner: OWNER })
    for (const q of ['constructor', 'cheap constructor', '__proto__', 'toString valueOf hasOwnProperty']) {
      const reply = await send(server.port, `/api/marketplace/semantic-search?q=${encodeURIComponent(q)}`)
      assert.equal(reply.status, 200, `${q}: ${reply.body.slice(0, 200)}`)
      assert.ok(Array.isArray(reply.json?.agents), q)
    }
    await stillServing(server.port)
  } finally {
    await server.close()
  }
})
