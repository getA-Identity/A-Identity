#!/usr/bin/env node
/**
 * A-Identity MCP server - HTTP entry (Streamable HTTP + REST companion).
 *
 * Routes are split into ./http/ modules (auth, public, arc, agent, guardrail,
 * instruction, marketplace); each handler returns true when it handled the request.
 * This file keeps CORS, rate limiting, sessions, the /mcp transport, and startup.
 */
import http from 'node:http'
import { URL } from 'node:url'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { buildServer } from './server.js'
import {
  agentManifest,
  reputationForQuery,
  checkAgentAction,
  deliverTask,
  getAgentActionPolicy,
  getTask,
  hireAgent,
  initState,
  listAgentAudits,
  marketplaceCatalog,
  recordAuditOutcome,
  registerAgentFromManifest,
  releaseTask,
  updateAgentActionPolicy,
} from './platform.js'
import { verifyToken, isVerified } from './auth/session.js'
import { clientIpFromXff, clientIpDiagnostic } from './client-ip.js'
import { jsonRpcMessageCount, rateBudget, rateLimited } from './rate-budget.js'
import { oauthEnabled, verifyAccessToken } from './auth/oauth.js'
import { RequestBodyError, SESSION_COOKIE, mcpCallerFor, parseCookies, publicAgents, readBody, sendJson, type RouteCtx } from './http/shared.js'
import { handleAuthRoutes } from './http/auth-routes.js'
import { handlePublicRoutes } from './http/public-routes.js'
import { applyCeloToolCors, handleCeloRoutes } from './http/celo-routes.js'
import { handleX402ThreeKRoutes } from './http/x402-3009-routes.js'
import { handleX402StellarRoutes } from './http/x402-stellar-routes.js'
import { handleX402AlgorandRoutes } from './http/x402-algorand-routes.js'
import { handleAlgorandCheckRoutes } from './http/algorand-check-routes.js'
import { handleEvmPayCheckRoutes } from './http/evm-pay-check-routes.js'
import { handleNearCheckRoutes } from './http/near-check-routes.js'
import { handleNearX402Routes } from './http/near-x402-routes.js'
import { handleX402GatewayRoutes, requestOrigin } from './http/x402-gateway-routes.js'
import { handleVerifyThenPayRoutes, verifyThenPayMcpHooks } from './http/verify-then-pay-routes.js'
import { handleCctpRoutes } from './http/cctp-routes.js'
import { handleChainRoutes } from './http/chain-routes.js'
import { handleArcRoutes } from './http/arc-routes.js'
import { handleArcSeasonRoutes } from './http/arc-season-routes.js'
import { handleStellarVaultRoutes } from './http/stellar-vault-routes.js'
import { handleStellarEvidenceRoutes } from './http/stellar-evidence-routes.js'
import { handleStellarPasskeyRoutes } from './http/stellar-passkey-routes.js'
import { handleSoroswapRoutes } from './http/soroswap-routes.js'
import { handleAgentRoutes } from './http/agent-routes.js'
import { handleGuardrailRoutes } from './http/guardrail-routes.js'
import { handleInstructionRoutes } from './http/instruction-routes.js'
import { handleMarketplaceRoutes } from './http/marketplace-routes.js'
import { mcpNonPostResponse } from './http/mcp-info.js'
import { exitOnUncaughtException, guardRequestListener, isUnparseableInput, logUnhandledRejection } from './http/guard.js'
import { createShutdown, trackInFlight } from './http/shutdown.js'
import { bootRead, flushState, handOverShutdown } from './storage.js'
import { startVaultSweep } from './arc-vault-sweep.js'
import { startNearMarketWorker } from './near-market/worker.js'
import { startHouseWorker } from './house-worker/worker.js'

// Render/most hosts inject PORT; fall back to our own var, then the local default.
const PORT = Number(process.env.PORT ?? process.env.A_IDENTITY_HTTP_PORT ?? 3399)

// CORS: an explicit allowlist (comma-separated origins in ALLOWED_ORIGINS) locks the
// API to known frontends in production; unset -> '*' for local Vite dev. Prod uses a
// same-origin Vercel proxy, so setting ALLOWED_ORIGINS to the site's origin(s) means
// only the real app can call the API cross-origin.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim().toLowerCase())
  .filter(Boolean)

/** Resolve the Access-Control-Allow-Origin value for a request's Origin header. Echoes the
 *  caller's origin so credentialed (cookie) requests are allowed. With no allowlist (dev) it
 *  echoes whatever origin called - safe because the session cookie is SameSite=Lax, so it is
 *  never sent on a cross-site fetch from another origin. */
function resolveCorsOrigin(origin: string | undefined): string {
  if (ALLOWED_ORIGINS.length === 0) return origin ?? '*'
  if (origin && ALLOWED_ORIGINS.includes(origin.toLowerCase())) return origin
  return ALLOWED_ORIGINS[0] // a safe default so preflights still get a concrete allowed origin
}

// ── basic per-IP rate limiting (in-memory, per-process) ──────────────────────────
// The buckets and the limiter live in rate-budget.ts, so the MCP hooks below charge the
// same buckets the routes do.

// The reasoning, and the proxy count, now live in client-ip.ts so the ASP gateway cannot
// answer this question differently. It did: `trust proxy: true` there handed back the
// leftmost, attacker-supplied entry.
function clientIpOf(req: http.IncomingMessage): string {
  return clientIpFromXff(req.headers['x-forwarded-for'], req.socket.remoteAddress)
}

/**
 * One request, start to finish. node:http calls it through requestListener below, inside the
 * guard in http/guard.ts, so anything it throws or rejects with (a target new URL cannot
 * parse, a failure outside the route groups) is answered there, 400 or 500, and never leaves
 * the listener.
 */
export async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  // CORS: '*' for local dev, or the request's origin when it's on the ALLOWED_ORIGINS
  // allowlist (production lockdown). Vary: Origin keeps caches per-origin correct.
  const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined
  const corsOrigin = resolveCorsOrigin(reqOrigin)
  res.setHeader('Access-Control-Allow-Origin', corsOrigin)
  res.setHeader('Vary', 'Origin')
  // Allow the browser to send/receive the HttpOnly session cookie. Credentials can't be
  // combined with '*', so only enable them when echoing a concrete origin.
  if (corsOrigin !== '*') res.setHeader('Access-Control-Allow-Credentials', 'true')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  // Includes the x402 payment headers (X-Payment*, PAYMENT-SIGNATURE); without them a
  // cross-origin caller's redemption preflight is blocked and shows as "Failed to fetch".
  // X-Client-Name and X-Client-Version ride on every smart-account-kit relay POST, so a
  // cross-origin dev page (vite on one port, this server on another) needs them too.
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Payment, X-Payment-Nonce, X-Payment-Payer, X-Payment-Sig, PAYMENT-SIGNATURE, mcp-session-id, mcp-protocol-version, X-Client-Name, X-Client-Version',
  )
  // The x402 v2 challenge and receipt travel in response headers, which a browser hides from
  // cross-origin script unless they are exposed; the body carries the same object, the
  // headers are what v2 clients read first.
  res.setHeader('Access-Control-Expose-Headers', 'PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE')
  // The Celo paid tools, and their preflight, answer any origin with no credentials: an x402
  // buyer there is any agent or page, and its credential is the signed payment header, never a
  // cookie. Every other route keeps the allowlist above. The path is cut from the raw target
  // with no URL parse, so nothing here can throw.
  applyCeloToolCors((req.url ?? '/').split('?')[0], res)

  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return }

  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)

  // Rate-limit sensitive/expensive endpoints per client IP before doing any work.
  const budget = rateBudget(req.method ?? 'GET', url.pathname)
  if (budget && rateLimited(`${clientIpOf(req)}:${budget.bucket}`, budget.max, budget.windowMs)) {
    res.setHeader('Retry-After', String(Math.ceil(budget.windowMs / 1000)))
    sendJson(res, 429, { error: 'Too many requests. Slow down and try again in a minute.' })
    return
  }

  // Why the rate limiter above does not fire in production, answered by the only party who
  // can see it. Serves the SHAPE of this request's X-Forwarded-For and a hash of the value
  // the rule picked, never an address. See clientIpDiagnostic.
  if (req.method === 'GET' && url.pathname === '/api/diag/client-ip') {
    sendJson(res, 200, clientIpDiagnostic(req.headers['x-forwarded-for'], req.socket.remoteAddress))
    return
  }

  // Session identity from the HttpOnly cookie, or a Bearer token (the in-memory fallback).
  const authHeader = req.headers.authorization
  const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null
  const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE] ?? null
  let caller = verifyToken(bearer ?? cookieToken)

  // An OAuth access token is the second thing a Bearer header can be, and it is how
  // MCP clients (Claude, Cursor, ChatGPT connectors) sign in to a remote server.
  // Tried only AFTER our own HMAC token fails, so this is purely additive: existing
  // sessions take the same path they always did, and with OAUTH_ISSUER unset the
  // call below returns null immediately. The authorization server verified the
  // email, so the caller counts as 'email'-verified, the same standing a magic-link
  // login produces. It grants ownership of that email's agents and nothing more:
  // spending limits live on-chain and are not a function of how you signed in.
  if (!caller && bearer && oauthEnabled()) {
    const claims = await verifyAccessToken(bearer)
    if (claims?.email) caller = { subject: claims.email.trim().toLowerCase(), method: 'email' }
  }

  // The subject string used for ownership checks (email or wallet address), taken from a
  // VERIFIED session only. A guest token carries whatever email its bearer typed, so its
  // subject proves nothing: read as an identity, a guest named after someone else's email or
  // address passed every owner-only read (that account's agents, limits, vault, hosted wallet
  // and payment history). Writes were already refused. A guest is still known through
  // `caller`, and owns nothing, which is the same rule mcpCallerFor applies to POST /mcp.
  const callerId = mcpCallerFor(caller)

  const ctx: RouteCtx = { req, res, url, caller, callerId }

  if (await handleAuthRoutes(ctx)) return

  // Guard: every other mutating /api endpoint requires a VERIFIED session. No token
  // -> 401. A guest (unverified email) token -> 403: guests are browse-only, so a
  // token minted for an arbitrary email can never act as an agent's owner.
  // /api/celo/tools/* is exempt because it is PAYMENT-gated, not session-gated: the
  // caller is an anonymous buyer agent whose authorization is the settled USDC payment
  // (402 -> pay -> facilitator verify+settle). The rail is fail-closed (501) when
  // unconfigured and serves read-only trust tools, so the exemption never frees a write.
  // /api/x402/tools/* and /api/facilitator/* are exempt for the same reason: the caller's
  // authorization is a signed payment, not a session. Both are fail-closed (501) when the
  // rail is unconfigured, and /api/facilitator/settle is additionally payTo-allowlisted
  // because we pay the gas there.
  // /api/x402/gateway/* is exempt on the same terms as the EIP-3009 tools: the credential
  // is a signed Gateway authorization, the rail is fail-closed (501) when unconfigured,
  // and it serves read-only trust tools. We broadcast nothing there, so no allowlist.
  // Two verify-then-pay POSTs share the prefix, and neither signs or broadcasts anything
  // either. POST /api/x402/gateway/verify-then-pay is payment-gated like the tools: its
  // free part only reads Arc Mainnet and answers a refusal or the 402, and its paid part is
  // the same Gateway authorization settled through the same rail. POST
  // /api/x402/gateway/flows/:flowId/receipt takes no payment and no session. The caller hands
  // it two things, a flow id and a transaction hash, and neither is taken on its word: flow
  // ids are public, so the server decides by itself which open flow a payment answers (the
  // latest check on the same vault, payee and amount before the payment's block) and refuses
  // the receipt on any other, and it moves that flow only after it read the receipt from every
  // RPC itself and the receipt proved the payment the flow prepared, mined after the block its
  // verdict came back in. A transaction proves one flow at most, and a flow that ended stays
  // ended. All four verify-then-pay routes are rate-budgeted (vtp, vtp-flow-read,
  // vtp-vault-flows, vtp-receipt), and the two MCP tools are charged to the vtp and vtp-receipt
  // buckets per call.
  // /api/x402/stellar/* is exempt on similar but not identical terms, and the difference is
  // worth stating rather than glossing. On the soroban-auth scheme the credential is a signed
  // authorization entry, exactly like the EVM rails. On the `settled` scheme the credential is
  // a transaction hash the buyer already paid for, which is public once it lands: whoever
  // presents it first is served, and that path is restricted to CONTRACT payers so it is only
  // reachable by agents whose spending a contract already bounded. Both are fail-closed (501)
  // when the rail is unconfigured, and settle is payTo-allowlisted because we pay the fee.
  // /api/stellar/passkey/* is exempt on different terms, and they are worth stating because
  // no payment gates it either. The public /stellar demo has no A-Identity login: the owner is
  // a passkey the browser holds, not a session we issued. It serves BOTH Stellar networks
  // (an unnamed request is testnet, so reaching pubnet is always asked for by name). What
  // stands in for the gate is that every endpoint there is rate-budgeted and fails closed:
  // the relay decodes the XDR and forwards only a smart-account deploy against the registry's
  // wasm hash, an owner call on a demo vault (our signer operates it, and its live owner is a
  // smart account running the registry's account wasm), or a smart account adding one
  // WebAuthn signer to itself. The deploy first reads the owner account's signers off the
  // ledger and requires exactly the passkey the browser named. Deploy and agent-pay spend the
  // operator key only under per-network caps (testnet 10 / 2 / 1 USD, pubnet dust, with a
  // shared daily seed ceiling), agent-pay refuses the recorded flagship vaults by id, and the
  // allowlist plan writes nothing. Nothing there can reach a session's agents.
  const isMutation =
    req.method === 'POST' && url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/') &&
    !url.pathname.startsWith('/api/celo/tools/') &&
    !url.pathname.startsWith('/api/stellar/passkey/') &&
    !url.pathname.startsWith('/api/x402/stellar/') &&
    !url.pathname.startsWith('/api/x402/algorand/') &&
    !url.pathname.startsWith('/api/x402/gateway/') &&
    // Site feedback is anonymous by design: bounded by the site-feedback bucket, it sends one email and touches nothing else.
    url.pathname !== '/api/feedback' &&
    // Owner-held vault admission: bounded by the arc-vault-admit bucket, it signs nothing and records only what it read from the chain.
    url.pathname !== '/api/arc/vaults' &&
    !url.pathname.startsWith('/api/x402/tools/') && !url.pathname.startsWith('/api/facilitator/')
  if (isMutation && !caller) {
    sendJson(res, 401, { error: 'Authentication required. Sign in with a wallet or an email link.' })
    return
  }
  if (isMutation && !isVerified(caller)) {
    sendJson(res, 403, {
      error:
        'Verified sign-in required. Guest sessions are read-only. Sign in with your wallet or an emailed magic link to act.',
    })
    return
  }

  // Every route group runs inside this guard. Before the listener had a guard of its own
  // (http/guard.ts), a throw anywhere in a handler became an unhandled rejection and Node
  // EXITED THE PROCESS: one request took the whole backend down for everyone. That guard now
  // catches whatever this one does not; this one stays because it answers a failed route with
  // its reason, which is what an agent calling our API can act on. A route that fails should
  // cost that request, not the service.
  try {
    if (await handlePublicRoutes(ctx)) return
    if (await handleCeloRoutes(ctx)) return
    // Before the EIP-3009 group on purpose: /api/x402/stellar/* sits under /api/x402/,
    // and that group's tool regex would otherwise swallow a Stellar path.
    if (await handleX402StellarRoutes(ctx)) return
    // Same precedence reason as Stellar: /api/x402/algorand/* sits under /api/x402/.
    if (await handleX402AlgorandRoutes(ctx)) return
    if (await handleAlgorandCheckRoutes(ctx)) return
    if (await handleEvmPayCheckRoutes(ctx)) return
    // The free NEAR testnet verdict: one GET under its own prefix, the same engine as the NEAR SDK.
    if (await handleNearCheckRoutes(ctx)) return
    // The same verdict sold over x402 exact on near:testnet: one GET, 503 with no challenge until
    // its relayer is configured (near-x402/).
    if (await handleNearX402Routes(ctx)) return
    // verify-then-pay sits under the Gateway rail's prefix, so it is asked first; it answers
    // only its own three paths.
    if (await handleVerifyThenPayRoutes(ctx)) return
    // Same again: /api/x402/gateway/* sits under /api/x402/.
    if (await handleX402GatewayRoutes(ctx)) return
    if (await handleCctpRoutes(ctx)) return
    if (await handleX402ThreeKRoutes(ctx)) return
    if (await handleChainRoutes(ctx)) return
    // The Arc Acceleration Season report and the owner-held vault list it counts.
    if (await handleArcSeasonRoutes(ctx)) return
    if (await handleArcRoutes(ctx)) return
    // Before the agent group, which owns /api/agents/vault: these are the Soroban half of
    // the same story and sit under their own prefix, so the order is about keeping the two
    // vault surfaces visibly separate rather than about a path collision.
    if (await handleStellarVaultRoutes(ctx)) return
    // One public GET, /api/stellar/tx/:hash: a transaction decoded into what it proves.
    if (await handleStellarEvidenceRoutes(ctx)) return
    // The passkey demo: its own prefix under /api/stellar/, no overlap with the vault pair.
    if (await handleStellarPasskeyRoutes(ctx)) return
    // Soroswap: one public GET, a simulated price and nothing signed.
    if (await handleSoroswapRoutes(ctx)) return
    if (await handleAgentRoutes(ctx)) return
    if (await handleGuardrailRoutes(ctx)) return
    if (await handleInstructionRoutes(ctx)) return
    if (await handleMarketplaceRoutes(ctx)) return
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    // A body that could not be read as JSON is the request's to fix, not a failure of the
    // route: 400 with the parser's reason, the answer the guard gives for the same thing.
    // Several routes read their body with no catch of their own and land here.
    if (err instanceof RequestBodyError && !res.headersSent) {
      sendJson(res, 400, { error: 'the request could not be parsed', reason })
      return
    }
    console.error(`[http] ${req.method} ${url.pathname} failed:`, err)
    if (!res.headersSent) {
      // The reason is included on purpose: this is our own API, the caller is usually an
      // agent, and "something went wrong" gives it nothing to act on. Nothing secret is in
      // these messages, and a stack trace is not sent.
      sendJson(res, 500, { error: 'request failed', reason })
    } else {
      res.end()
    }
    return
  }

  // ── POST /mcp (MCP Streamable HTTP) ──────────────────────────────────────────
  if (req.method === 'POST' && url.pathname === '/mcp') {
    try {
      let body: unknown
      try {
        body = await readBody(req)
      } catch (err) {
        // A body that cannot be parsed is the caller's to fix, and JSON-RPC has a code for it:
        // -32700 (parse error), answered 400. Only the read of the body is answered this way;
        // anything that fails after it is ours, and is the -32603 below.
        if (!isUnparseableInput(err)) throw err
        sendJson(res, 400, { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null })
        return
      }
      // The POST was charged one mcp token above. A JSON-RPC batch runs every message in it, at
      // once, so the rest of the batch is charged here, before any of it runs.
      const extra = jsonRpcMessageCount(body) - 1
      if (budget && extra > 0 && rateLimited(`${clientIpOf(req)}:${budget.bucket}`, budget.max, budget.windowMs, extra)) {
        res.setHeader('Retry-After', String(Math.ceil(budget.windowMs / 1000)))
        sendJson(res, 429, {
          jsonrpc: '2.0',
          error: { code: -32000, message: `Too many requests: a JSON-RPC batch is charged one request per message, and this one would pass ${budget.max} a minute. Send fewer messages per batch, or one per request.` },
          id: null,
        })
        return
      }
      // Bake the request's VERIFIED caller into every hook below that writes or reads an
      // owner's records. A guest or no token -> mcpCaller is undefined, and each of those hooks
      // answers Forbidden inside platform.ts: hire, deliver, check and release, the five owner
      // tools, and register, which refuses a missing caller itself (it used to create a record
      // with no owner here). MCP never bypasses the verified-session gate. The verify-then-pay
      // pair is the one exception, on purpose and on the same terms as its REST routes: the
      // check is bought with a Gateway payment and the receipt records only what the chain proves.
      // Derived through mcpCallerFor, never from callerId: a guest token carries a subject too.
      const mcpCaller = mcpCallerFor(caller)
      const mcp = buildServer({
        listAgents: publicAgents,
        getReputation: (id) => reputationForQuery(id),
        marketplace: {
          catalog: () => marketplaceCatalog(),
          manifest: (agentId) => agentManifest(agentId),
          hire: (input) => hireAgent({ ...input, client: mcpCaller }),
          deliver: (taskId, deliverable) => deliverTask(taskId, deliverable, mcpCaller),
          checkTask: (taskId) => getTask(taskId, mcpCaller),
          release: (taskId, opts) => releaseTask(taskId, opts, mcpCaller),
        },
        // Same per-request caller, same ownership gate in platform.ts. Without a verified
        // session mcpCaller is undefined and every one of these returns Forbidden.
        policy: {
          getPolicy: (agentId) => getAgentActionPolicy(agentId, mcpCaller),
          setPolicy: (agentId, policy) => updateAgentActionPolicy(agentId, policy, mcpCaller),
          check: (agentId, input) => checkAgentAction(agentId, input as never, mcpCaller),
          auditLog: (agentId, opts) => listAgentAudits(agentId, opts, mcpCaller),
          recordOutcome: (agentId, auditId, outcome, evidenceRef) =>
            recordAuditOutcome(agentId, auditId, outcome as never, mcpCaller, evidenceRef),
          register: (manifest) => registerAgentFromManifest(manifest as never, mcpCaller),
        },
        // No caller is baked in: the paid half is gated by the Gateway payment argument, the
        // receipt half records only what the chain proves, and neither signs anything. Each
        // call is charged to its route's bucket (vtp, vtp-receipt) for this client's address,
        // so MCP is not a way around them.
        verifyThenPay: verifyThenPayMcpHooks({ ip: clientIpOf(req), origin: requestOrigin(ctx) }),
      })
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      })
      res.on('close', () => { transport.close(); void mcp.close() })
      await mcp.connect(transport)
      await transport.handleRequest(req, res, body)
    } catch (err) {
      console.error('[a-identity-mcp] request error:', err)
      if (!res.headersSent) {
        sendJson(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null })
      }
    }
    return
  }

  // ── GET / DELETE /mcp: describe the endpoint, or 405 for an SSE or session request ──
  if (url.pathname === '/mcp') {
    const info = mcpNonPostResponse(req.method ?? 'GET', req.headers.accept)
    if (info) {
      res.writeHead(info.status, { ...info.headers, 'Content-Length': Buffer.byteLength(info.body) })
      res.end(req.method === 'HEAD' ? undefined : info.body)
      return
    }
  }

  sendJson(res, 404, { error: 'not found' })
}

/** What node:http calls for every request: handleRequest inside the guard (http/guard.ts). */
export const requestListener = guardRequestListener(handleRequest)

const server = http.createServer(requestListener)

/**
 * A test sets this global before it imports this module, to serve requestListener on a port of
 * its own without loading state, listening on PORT, or starting the background workers. Nothing
 * else sets it, so a real start always boots.
 */
const LISTENER_ONLY = Symbol.for('a-identity.http.listener-only')
if (!(globalThis as Record<symbol, unknown>)[LISTENER_ONLY]) await boot()

async function boot(): Promise<void> {
  // Requests and connections are counted from before the server listens, so none goes uncounted
  // (http/shutdown.ts). Both ways out of this process below stop accepting through this.
  const inFlight = trackInFlight(server)

  // Registered once, before anything else runs. A rejection nobody handled is logged and the
  // server keeps serving; an exception that reached the top is logged, no new connection is
  // accepted, the state is flushed once, and the process exits 1 so the host starts a clean one
  // (http/guard.ts).
  process.on('unhandledRejection', logUnhandledRejection())
  process.on('uncaughtException', exitOnUncaughtException({ stopAccepting: () => inFlight.stopAccepting(), flush: flushState, exit: (code) => process.exit(code) }))

  // SIGTERM (a deploy replacing this instance): stop accepting connections, let the requests in
  // flight and the connections they are on finish for up to 20 s, wait up to 3 s for the work a
  // finished request left running, flush the state once within 5 s, and exit: 28 s, inside the
  // 30 s the host allows before SIGKILL (http/shutdown.ts). The storage module's own handler,
  // which flushed and exited at once, is handed over to this one, so the state is flushed
  // exactly once.
  handOverShutdown()
  const shutdown = createShutdown({ inFlight, flush: flushState, exit: (code) => process.exit(code) })
  process.on('SIGTERM', () => void shutdown())

  // Load persisted state (Postgres or JSON) before we start serving. A database that is still
  // waking gets a few tries before the boot gives up (storage.ts bootRead).
  await bootRead(() => initState())

  server.listen(PORT, () => {
    // The port the server is bound to, which is PORT unless PORT is 0 (any free port).
    const bound = server.address()
    console.error(`[a-identity-mcp] HTTP on http://localhost:${bound !== null && typeof bound === 'object' ? bound.port : PORT}`)
    console.error(`  POST /mcp               MCP JSON-RPC (tools/call, etc.)`)
    console.error(`  GET  /mcp               endpoint description (405 for an SSE request)`)
    console.error(`  GET  /health            liveness probe`)
    console.error(`  GET  /api/agent?q=...   resolve agent by id/address/domain`)
    console.error(`  GET  /api/reputation?id=... reputation score`)
    console.error(`  GET  /api/chains        supported chains`)
    console.error(`  GET  /api/arc           live Circle Arc testnet status`)
    console.error(`  GET  /api/arc/season    Arc Acceleration Season progress: each metric counted from the settlement logs, internal and external apart`)
    console.error(`  POST /api/arc/vaults    Admit an owner-held Arc Mainnet vault by its deploy transaction, or refuse with reasons (GET lists them)`)
    console.error(`  GET  /api/circle        Circle platform link (wallets, gateway, USDC)`)
    console.error(`  GET  /api/agents        list agents`)
    console.error(`  GET  /api/agents/action-policy   owner-gated action policy (free)`)
    console.error(`  POST /api/agents/action-policy   update the action policy (free, versioned)`)
    console.error(`  POST /api/agents/action-check    policy verdict for an intended action`)
    console.error(`  POST /api/agents/spend-preflight dry-run a USDC spend against the live policy (nothing created)`)
    console.error(`  GET  /api/agents/audit-log       decision trail (?since= &limit=)`)
    console.error(`  POST /api/agents/audit-log/outcome  record what happened after a verdict`)
    console.error(`  POST /api/agents/logo            set/replace/remove the profile image (owner-only)`)
    console.error(`  POST /api/agents/register         register an agent from a manifest (free, verified session)`)
    console.error(`  POST /api/agents/register-url     register from a hosted manifest URL (free, verified session)`)
    console.error(`  GET  /api/agents/badge           public guardrail badge (SVG or JSON, opt-in)`)
    console.error(`  GET  /api/traction               aggregate guardrail traction (public)`)
    console.error(`  GET  /api/stats                  platform-wide aggregates (public)`)
    console.error(`  GET  /api/guardrail-status       live engine self-check (503 if not enforcing)`)
    console.error(`  GET  /api/facilitator/supported  x402 discovery: what this facilitator settles`)
    console.error(`  POST /api/facilitator/verify     check a signed EIP-3009 payment (open, read-only)`)
    console.error(`  POST /api/facilitator/settle     broadcast it and pay the gas (allowlisted payTo)`)
    console.error(`  GET  /api/facilitator/proof      settlements, with the proven signing domain`)
    console.error(`  GET  /api/x402/tools/:name       price + calling contract; POST to pay and call`)
    console.error(`  GET  /api/near/check?account=   A-Identity's verdict on a NEAR testnet account, the NEAR SDK's engine, block-pinned (free, read-only)`)
    console.error(`  GET  /api/near/x402/check?account=   the same verdict, paid over x402 exact on near:testnet in Circle test USDC (503 until the relayer is configured)`)
    console.error(`  GET  /api/x402/stellar/status    the Soroban rail: config, broadcaster, readiness`)
    console.error(`  GET  /api/x402/stellar/proof     Stellar settlements, with who broadcast each one`)
    console.error(`  GET  /api/x402/stellar/facilitator/supported   what this facilitator settles on Stellar`)
    console.error(`  GET  /api/x402/stellar/tools/:name             price + what to sign; POST to pay and call`)
    console.error(`  GET  /api/x402/algorand/status   the AVM rail: config, facilitator, payTo opt-in`)
    console.error(`  GET  /api/x402/algorand/tools/:name            price + what to sign; POST to pay and call`)
    console.error(`  GET  /api/x402/gateway/status    the Circle Gateway batched rail: config, proven kind per chain`)
    console.error(`  GET  /api/x402/gateway/proof     Gateway-credited settlements, batch hashes once landed`)
    console.error(`  GET  /api/x402/gateway/openapi.json            OpenAPI for the paid tools (marketplace listing)`)
    console.error(`  GET  /api/x402/gateway/tools/:name             price + what to sign; POST (or GET) to pay and call`)
    console.error(`  POST /api/x402/gateway/verify-then-pay         free vault + payee checks, then risk_check through Gateway on Arc Mainnet; returns the vault call to sign (never signs)`)
    console.error(`  GET  /api/x402/gateway/flows?vault=0x...        the flows waiting for one vault's owner, bounded`)
    console.error(`  GET  /api/x402/gateway/flows/:flowId           one verify-then-pay flow, public by its check nonce`)
    console.error(`  POST /api/x402/gateway/flows/:flowId/receipt   {txHash}: the server reads the receipt from every RPC and records what it proves`)
    console.error(`  GET  /api/stellar/vaults         live Soroban spend vaults: policy, balance, archival TTL (public)`)
    console.error(`  GET  /api/stellar/vault/read     one vault by contract, live, stamped with ledger and time (public)`)
    console.error(`  GET  /api/stellar/vault/is-allowed  one payee against a vault's allowlist, live (public)`)
    console.error(`  POST /api/stellar/vault/prepare  build an owner call unsigned (verified session, owner-gated)`)
    console.error(`  POST /api/stellar/vault/submit   broadcast the envelope the owner signed (we never sign it)`)
    console.error(`  GET  /api/stellar/tx/:hash?network=  one transaction decoded: fee payer, call, result, auth signers (public, read-only)`)
    console.error(`  GET  /api/stellar/passkey/status?network=   what the passkey demo is configured with per network (pubnet or testnet, never a secret)`)
    console.error(`  POST /api/stellar/passkey/relay?network=    fee-sponsor a smart-account deploy, a passkey-signed owner call on a demo vault, or a device add, via OZ Channels (allowlisted XDR)`)
    console.error(`  POST /api/stellar/passkey/vault/deploy   deploy a vault owned by a verified one-passkey smart account, operator = this server (per-network caps)`)
    console.error(`  GET  /api/stellar/passkey/vault          one demo vault read live (owner, operator, frozen, balance)`)
    console.error(`  GET  /api/stellar/passkey/fee-payer      who paid a transaction's fee, read from the ledger (fee-bump outer source)`)
    console.error(`  POST /api/stellar/passkey/allowlist/plan risk_check a payee and map ALLOW/WARN/DENY onto the vault allowlist (writes nothing)`)
    console.error(`  POST /api/stellar/passkey/agent-pay      the agent side: pay() through a demo vault this server operates (per-network caps, never a flagship vault)`)
    console.error(`  GET  /api/stellar/soroswap/quote what a swap would return, simulated live off Soroswap's router (public, signs nothing)`)
    console.error(`  GET  /api/cctp/stellar/status    CCTP between Stellar and EVM: chains, Circle-verified contracts, signers`)
    console.error(`  POST /api/cctp/stellar/bridge    prepared-or-executed CCTP transfer (verified session, capped, testnet unless opted in)`)
    console.error(`  GET  /api/proof/rails            every published rail, plus the Gateway and facilitator logs split by network, internal apart from external`)
    console.error(`  GET  /api/proof/:rail            provenance ledger + a live re-read (see /api/proof/rails)`)
  })

  // Looks for countable vaults on the chain by itself: unref'd, and a failed round ends only that round.
  startVaultSweep()

  // The NEAR AI Agent Market worker (a-identity-guard on market.near.ai): polls for hires, answers
  // each with the NEAR verdict, or asks once and declines. Off, with one log line, unless
  // MARKET_NEAR_AI_TOKEN is set; unref'd, and a failed poll ends only that poll. One process per
  // token: on a deploy, Render sends SIGTERM to the instance being replaced, which stops polling at
  // once, while the new instance's first poll waits past the overlap (worker.ts).
  const nearMarket = startNearMarketWorker()
  if (nearMarket) process.once('SIGTERM', () => nearMarket.stop())

  // The house worker: delivers the marketplace hires of the worker agents this server operates
  // (HOUSE_WORKER_AGENT_IDS), one model call per task. Off, with one log line, unless that list
  // and a model credential are both set, and then a hire simply waits for its worker as before.
  // It runs in this process because the platform state is one document this process owns.
  const houseWorker = startHouseWorker()
  if (houseWorker) process.once('SIGTERM', () => houseWorker.stop())

  // Keep-alive: free-tier hosts (e.g. Render) idle-sleep after ~15 min without inbound
  // traffic. When RENDER_EXTERNAL_URL is present, ping our own public /health every 10
  // minutes so the service stays awake. No-op locally and in CI (the var is unset there).
  const keepAliveUrl = process.env.RENDER_EXTERNAL_URL
  if (keepAliveUrl) {
    setInterval(() => {
      fetch(`${keepAliveUrl}/health`).catch(() => {})
    }, 10 * 60 * 1000)
    console.error(`[a-identity-mcp] keep-alive self-ping every 10m -> ${keepAliveUrl}/health`)
  }
}
