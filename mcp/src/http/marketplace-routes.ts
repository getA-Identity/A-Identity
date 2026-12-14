/**
 * Marketplace route group (split from http.ts): showcase, leaderboard, follow,
 * feedback, semantic search, catalog, task lifecycle (hire/deliver/release/dispute),
 * open tasks + bids, and the v1 manifest/register API. Handlers return true when the
 * request was handled; order within this file mirrors the original http.ts order.
 */
import {
  marketplace, marketplaceLeaderboard, followAgent, agentFeedback, addAgentFeedback,
  consumeSemanticQuota, semanticSearchAgents, marketplaceCatalog, hireAgent, deliverTask,
  releaseTask, disputeTask, getTask, listOpenTasks, postOpenTask, bidOnTask, acceptBid,
  listTasksForAgent, listTasksForClient, agentManifest, registerExternalAgent,
  listPlatformAgents,
} from '../platform.js'
import {
  accountTier, agentQuotaComplaint, batchRegisterComplaint, feedbackComplaint, MAX_BATCH_REGISTER,
} from '../marketplace.js'
import { chargeAgentCreate, type VolumeCharge } from '../rate-budget.js'
import { errStatus, readBody, sendJson, validAmount, type RouteCtx } from './shared.js'
import { clientIpFromXff } from '../client-ip.js'

export async function handleMarketplaceRoutes(ctx: RouteCtx): Promise<boolean> {
  const { req, res, url, callerId } = ctx

  // ── Platform: marketplace (Agent House) ──────────────────────────────────────
  if (req.method === 'GET' && url.pathname === '/api/marketplace') {
    const includeAll = url.searchParams.get('all') === '1'
    // ?category=trading|spend lists only agents who published a badge AND have been checked
    // on that surface (Phase 5.2).
    sendJson(
      res,
      200,
      // A signed-in caller's follow state comes from the session, not from a tag they can
      // type; the query param stays as the fallback for anonymous browsing.
      marketplace(callerId ?? url.searchParams.get('viewer') ?? undefined, includeAll, url.searchParams.get('category') ?? undefined),
    )
    return true
  }
  // The ranked view of the same showcase (public read): one composite score per agent, so
  // the UI never re-derives ranking client-side and drifts from what the server would say.
  if (req.method === 'GET' && url.pathname === '/api/marketplace/leaderboard') {
    sendJson(res, 200, marketplaceLeaderboard())
    return true
  }
  if (req.method === 'POST' && url.pathname === '/api/follow') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; follower?: string } | null
    if (!body?.agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    // The follower is the session, never a string the client picked. A client-supplied name
    // let one caller push unlimited distinct followers onto any agent, and `followers` is a
    // weighted term in the leaderboard's rankScore. `body.follower` is accepted and ignored
    // so older clients keep working.
    if (!callerId) { sendJson(res, 403, { error: 'Forbidden' }); return true }
    const r = followAgent(body.agentId, callerId)
    sendJson(res, 'error' in r ? 404 : 200, r)
    return true
  }

  // ── Agent feedback: 1-10 user ratings, one entry per rater per agent ─────────
  if (req.method === 'GET' && url.pathname === '/api/marketplace/feedback') {
    const agentId = url.searchParams.get('agentId')
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const r = agentFeedback(agentId)
    sendJson(res, 'error' in r ? 404 : 200, r)
    return true
  }
  // POST rides the global mutation gate above: guests are already 401/403 here, and the
  // `feedback` rate budget bounds the burst before this handler is ever reached.
  if (req.method === 'POST' && url.pathname === '/api/marketplace/feedback') {
    const body = (await readBody(req).catch(() => null)) as { agentId?: string; score?: number; comment?: string } | null
    if (!body?.agentId || body.score == null) { sendJson(res, 400, { error: 'agentId and score required' }); return true }
    // The per-rater floor, run BEFORE the row is written, from the same pure rule the
    // tests exercise. feed.ts already replaces a rater's previous row rather than stacking
    // it, so nobody can pump an average; what it does NOT stop is the rewrite itself, and
    // every rewrite still appends an activity line and rewrites the whole state document.
    // This is where that loop is refused.
    const prior = agentFeedback(body.agentId)
    if ('error' in prior) { sendJson(res, 404, prior); return true }
    // The rater's own previous entry, read from the agent's most recent ratings. Stated
    // rather than implied: agentFeedback returns the newest 50, so a rater whose row has
    // been pushed past that window reads as new. That takes 50 MORE RECENT ratings from
    // other accounts on the same agent, which is not something one spammer can arrange for
    // themselves, and the rate budget bounds the burst either way.
    const mine = prior.entries.find((e) => e.rater === callerId)
    const complaint = feedbackComplaint({ score: body.score, comment: body.comment }, { lastAt: mine?.at }, Date.now())
    if (complaint) { sendJson(res, 400, { error: complaint }); return true }
    const r = addAgentFeedback(body.agentId, callerId!, body.score, body.comment)
    sendJson(res, 'error' in r ? ('Unknown agent' === r.error ? 404 : 400) : 200, r)
    return true
  }

  // ── Semantic marketplace search: free daily quota, then a hard 402 ───────────
  if (req.method === 'GET' && url.pathname === '/api/marketplace/semantic-search') {
    const q = url.searchParams.get('q') ?? ''
    if (!q.trim()) { sendJson(res, 400, { error: 'q required' }); return true }
    // Metered per signed-in caller, and per IP otherwise. The `viewer` tag used to sit in
    // this key, which meant the free tier could be reset by editing a query parameter: the
    // IP fallback the comment relied on was never reached for an anonymous caller.
    // The IP is the client's own, read through the proxy hops the way the rate limiter reads
    // it. The socket's address is the proxy in front of us, which every visitor shares, so
    // keying on it handed all of them one free tier between them.
    const meterKey = callerId ?? (clientIpFromXff(req.headers['x-forwarded-for'], req.socket.remoteAddress) || 'anon')
    const quota = consumeSemanticQuota(meterKey)
    if (!quota.ok) {
      sendJson(res, 402, {
        error: 'Free semantic searches used up for today.',
        remaining: 0,
        resetsAt: quota.resetsAt,
        premium: {
          via: 'x402',
          note: 'Metered semantic search is available as a paid x402 service on the A-Identity ASP (OKX.AI agent #6271); standard search stays free here.',
          priceUsd: 0.01,
        },
      })
      return true
    }
    const r = semanticSearchAgents(q, url.searchParams.get('viewer') ?? undefined)
    sendJson(res, 200, { ...r, remaining: quota.remaining, resetsAt: quota.resetsAt })
    return true
  }

  // ── Marketplace tasks: hire a verified worker; escrow settles on release ─────
  // Public service catalog (the card grid): verified agents' services + ratings.
  if (req.method === 'GET' && url.pathname === '/api/marketplace/catalog') {
    sendJson(res, 200, marketplaceCatalog())
    return true
  }
  // Hire a verified agent for a service -> creates a task (escrow committed). Verified-only.
  if (req.method === 'POST' && url.pathname === '/api/marketplace/hire') {
    const body = (await readBody(req).catch(() => null)) as
      | { agentId?: string; service?: string; priceUsd?: number; description?: string; deadlineHours?: number }
      | null
    if (!body?.agentId || !body?.service) { sendJson(res, 400, { error: 'agentId and service required' }); return true }
    if (!validAmount(body.priceUsd, 1000)) { sendJson(res, 400, { error: 'priceUsd must be a finite number between 0 and 1000' }); return true }
    const t = await hireAgent({
      agentId: body.agentId, service: body.service, priceUsd: body.priceUsd,
      description: body.description, deadlineHours: body.deadlineHours, client: callerId,
    })
    sendJson(res, 'error' in t ? errStatus(t.error) : 201, t)
    return true
  }
  // The hired worker delivers a result. funded -> delivered.
  if (req.method === 'POST' && url.pathname === '/api/marketplace/deliver') {
    const body = (await readBody(req).catch(() => null)) as { taskId?: string; deliverable?: string } | null
    if (!body?.taskId) { sendJson(res, 400, { error: 'taskId required' }); return true }
    const t = deliverTask(body.taskId, typeof body.deliverable === 'string' ? body.deliverable : '', callerId)
    sendJson(res, 'error' in t ? errStatus(t.error) : 200, t)
    return true
  }
  // The client releases the escrow (real ERC-8183 settlement) + optional review.
  if (req.method === 'POST' && url.pathname === '/api/marketplace/release') {
    const body = (await readBody(req).catch(() => null)) as { taskId?: string; rating?: number; review?: string } | null
    if (!body?.taskId) { sendJson(res, 400, { error: 'taskId required' }); return true }
    const t = await releaseTask(body.taskId, { rating: body.rating, review: body.review }, callerId)
    sendJson(res, 'error' in t ? errStatus(t.error) : 200, t)
    return true
  }
  // The client disputes -> real ERC-8183 refund to the client.
  if (req.method === 'POST' && url.pathname === '/api/marketplace/dispute') {
    const body = (await readBody(req).catch(() => null)) as { taskId?: string; reason?: string } | null
    if (!body?.taskId) { sendJson(res, 400, { error: 'taskId required' }); return true }
    const t = await disputeTask(body.taskId, typeof body.reason === 'string' ? body.reason : 'disputed', callerId)
    sendJson(res, 'error' in t ? errStatus(t.error) : 200, t)
    return true
  }
  // One task (party-scoped: the client or the hired agent's owner).
  if (req.method === 'GET' && url.pathname === '/api/marketplace/task') {
    const taskId = url.searchParams.get('taskId') ?? ''
    if (!taskId) { sendJson(res, 400, { error: 'taskId required' }); return true }
    const t = getTask(taskId, callerId)
    sendJson(res, 'error' in t ? errStatus(t.error) : 200, t)
    return true
  }
  // Open tasks (post -> bid -> accept). Public list of open tasks awaiting bids.
  if (req.method === 'GET' && url.pathname === '/api/marketplace/open-tasks') {
    sendJson(res, 200, listOpenTasks())
    return true
  }
  // A client posts an open task (no worker chosen yet). Verified-only.
  if (req.method === 'POST' && url.pathname === '/api/marketplace/post-task') {
    const body = (await readBody(req).catch(() => null)) as { service?: string; budgetUsd?: number; description?: string; deadlineHours?: number } | null
    if (!body?.service) { sendJson(res, 400, { error: 'service required' }); return true }
    if (!validAmount(body.budgetUsd, 1000)) { sendJson(res, 400, { error: 'budgetUsd must be a finite number between 0 and 1000' }); return true }
    const t = postOpenTask({ service: body.service, budgetUsd: body.budgetUsd, description: body.description, deadlineHours: body.deadlineHours, client: callerId })
    sendJson(res, 'error' in t ? errStatus(t.error) : 201, t)
    return true
  }
  // A verified agent bids on an open task (bidder = the agent owner).
  if (req.method === 'POST' && url.pathname === '/api/marketplace/bid') {
    const body = (await readBody(req).catch(() => null)) as { taskId?: string; agentId?: string; priceUsd?: number } | null
    if (!body?.taskId || !body?.agentId) { sendJson(res, 400, { error: 'taskId and agentId required' }); return true }
    if (!validAmount(body.priceUsd, 1000)) { sendJson(res, 400, { error: 'priceUsd must be a finite number between 0 and 1000' }); return true }
    const t = bidOnTask(body.taskId, { agentId: body.agentId, priceUsd: body.priceUsd }, callerId)
    sendJson(res, 'error' in t ? errStatus(t.error) : 200, t)
    return true
  }
  // The client accepts a bid -> task assigned + escrow committed.
  if (req.method === 'POST' && url.pathname === '/api/marketplace/accept-bid') {
    const body = (await readBody(req).catch(() => null)) as { taskId?: string; agentId?: string } | null
    if (!body?.taskId || !body?.agentId) { sendJson(res, 400, { error: 'taskId and agentId required' }); return true }
    const t = await acceptBid(body.taskId, body.agentId, callerId)
    sendJson(res, 'error' in t ? errStatus(t.error) : 200, t)
    return true
  }
  // Tasks: an owned agent's jobs (?agentId=, owner-only) or the caller's own hires.
  if (req.method === 'GET' && url.pathname === '/api/marketplace/tasks') {
    const agentId = url.searchParams.get('agentId') ?? undefined
    if (agentId) {
      const r = listTasksForAgent(agentId, callerId)
      if ('error' in r) { sendJson(res, errStatus(r.error), r); return true }
      sendJson(res, 200, { tasks: r })
    } else {
      sendJson(res, 200, { tasks: listTasksForClient(callerId) })
    }
    return true
  }

  // ── Open ecosystem: per-agent manifest (AMP Discover) + external self-register ──
  // Public manifest an external project / SDK reads to find + hire an agent.
  if (req.method === 'GET' && url.pathname === '/api/v1/agents/manifest') {
    const agentId = url.searchParams.get('agentId') ?? ''
    if (!agentId) { sendJson(res, 400, { error: 'agentId required' }); return true }
    const m = agentManifest(agentId)
    sendJson(res, 'error' in m ? errStatus(m.error) : 200, m)
    return true
  }
  // An external framework's agent self-registers (verified session; owner = caller). Returns
  // the created agent, its manifest, and a KYA challenge to prove wallet control next.
  if (req.method === 'POST' && url.pathname === '/api/v1/agents/register') {
    const body = (await readBody(req).catch(() => null)) as {
      name?: string; description?: string; category?: string
      capabilities?: string[]; services?: { name: string; priceUsd: number; unit: string }[]
      walletAddress?: string; endpoint?: string
    } | null
    if (!body?.name) { sendJson(res, 400, { error: 'name required' }); return true }
    // typeof first: the pattern alone would also pass a one-element array holding an address.
    if (body.walletAddress && (typeof body.walletAddress !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(body.walletAddress))) {
      sendJson(res, 400, { error: 'walletAddress must be a 0x address' }); return true
    }
    // The same per-owner ceiling POST /api/agents enforces, from the same pure rule, because
    // this is the same row through a second door. One limit stated once (agentQuotaComplaint
    // in ../marketplace.js) so the registration paths cannot drift apart, read at the
    // account's tier so an allowlisted operator is not held to a person's ceiling.
    const tier = accountTier(callerId)
    const quota = callerId ? agentQuotaComplaint(listPlatformAgents().filter((a) => a.owner === callerId).length, tier) : null
    if (quota) { sendJson(res, 400, { error: quota }); return true }
    // And one row charged to the shared row ledger, the same one the batch door below
    // charges, so a caller gets the same number of agents per minute whichever door it uses.
    if (callerId) {
      const room = chargeAgentCreate(callerId, tier)
      if (!room.ok) { sendRowLimit(res, room); return true }
    }
    const r = await registerExternalAgent({
      name: body.name, description: body.description, category: body.category,
      capabilities: body.capabilities, services: body.services,
      walletAddress: body.walletAddress, endpoint: body.endpoint, owner: callerId,
    })
    sendJson(res, 'error' in r ? errStatus(r.error) : 201, r)
    return true
  }
  // Bulk self-registration: one request, many manifests, PARTIAL SUCCESS BY DESIGN.
  //
  // Registering one agent per request means a fleet arrives one round trip at a time. This
  // door removes the round trips and changes nothing else: every row runs the same quota,
  // charges the same row budget, and is reported on its own line. All-or-nothing would
  // throw away forty-nine good registrations over one typo, and silently skipping the bad
  // rows would hand back a 201 that lied about what exists, so each row gets a verdict.
  if (req.method === 'POST' && url.pathname === '/api/v1/agents/register/batch') {
    const body = (await readBody(req).catch(() => null)) as { agents?: unknown } | null
    const rows = Array.isArray(body?.agents) ? (body.agents as unknown[]) : null
    if (!rows) {
      sendJson(res, 400, { error: 'agents required: an array of manifests, each shaped like the body of POST /api/v1/agents/register', limit: MAX_BATCH_REGISTER })
      return true
    }
    // An oversized batch is refused WHOLE, never trimmed to fit. A truncating batch answers
    // "register these 200" with a 200-OK that registered 50 and never says which 150 are
    // missing, which is the silent failure this endpoint exists to avoid.
    const size = batchRegisterComplaint(rows.length)
    if (size) { sendJson(res, 400, { error: size, sent: rows.length, limit: MAX_BATCH_REGISTER, registered: 0 }); return true }
    const tier = accountTier(callerId)
    const results: { index: number; ok: boolean; name?: string; agentId?: string; manifestUrl?: string; error?: string }[] = []
    // Once the row ledger is spent, every remaining row gets the same honest refusal
    // without charging the bucket again: the count is a budget, not a punishment counter.
    let spent: VolumeCharge | null = null
    // Sequential on purpose: the quota below is recounted per row, so the run has to see
    // its own writes. A parallel run would let a batch overshoot the ceiling by its width.
    for (let index = 0; index < rows.length; index++) {
      const m = (rows[index] ?? {}) as {
        name?: string; description?: string; category?: string
        capabilities?: string[]; services?: { name: string; priceUsd: number; unit: string }[]
        walletAddress?: string; endpoint?: string
      }
      const name = typeof m.name === 'string' ? m.name.trim() : ''
      if (!name) { results.push({ index, ok: false, error: 'name required' }); continue }
      if (m.walletAddress && (typeof m.walletAddress !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(m.walletAddress))) {
        results.push({ index, ok: false, name, error: 'walletAddress must be a 0x address' }); continue
      }
      // The same ceiling, from the same pure rule, recounted as the batch writes rows: when
      // the account fills up mid-batch the rest are refused rather than let through.
      const quota = callerId ? agentQuotaComplaint(listPlatformAgents().filter((a) => a.owner === callerId).length, tier) : null
      if (quota) { results.push({ index, ok: false, name, error: quota }); continue }
      if (callerId) {
        const room: VolumeCharge = spent ?? chargeAgentCreate(callerId, tier)
        if (!room.ok) {
          spent = room
          results.push({ index, ok: false, name, error: `Rate limit: this account may register ${room.max} agents per minute. Send the rest after ${new Date(room.resetAt).toISOString()}.` })
          continue
        }
      }
      const r = await registerExternalAgent({
        name, description: m.description, category: m.category,
        capabilities: m.capabilities, services: m.services,
        walletAddress: m.walletAddress, endpoint: m.endpoint, owner: callerId,
      })
      if ('error' in r) { results.push({ index, ok: false, name, error: r.error }); continue }
      results.push({ index, ok: true, name, agentId: r.agent.id, manifestUrl: r.manifestUrl })
    }
    const registered = results.filter((r) => r.ok).length
    // 201 when at least one row created something, 200 when none did. The counts are the
    // headline because a caller has to be able to tell a full success from a partial one
    // without walking the array.
    sendJson(res, registered > 0 ? 201 : 200, {
      requested: rows.length,
      registered,
      rejected: rows.length - registered,
      results,
    })
    return true
  }

  return false
}

/** A single write refused by the shared row ledger: 429, a real Retry-After, and no row. */
function sendRowLimit(res: RouteCtx['res'], room: VolumeCharge): void {
  res.setHeader('Retry-After', String(Math.max(1, Math.ceil((room.resetAt - Date.now()) / 1000))))
  sendJson(res, 429, {
    error: `Too many agents registered too quickly: this account may create ${room.max} per minute. Nothing was registered; try again after the window resets.`,
    resetAt: new Date(room.resetAt).toISOString(),
  })
}
