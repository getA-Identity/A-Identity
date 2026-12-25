/**
 * What a request can put in the state document is a typed value of bounded size.
 *
 * The state is one document, written whole on every save. A value stored out of a request body
 * exactly as it was sent can be of any type and any size the body limit allows, and the next
 * save then carries it, or cannot be written at all. Each test here hands a platform function
 * the kind of input a request body can hold (the wrong type, or more than the field's bound),
 * and checks what is stored, that a refusal stores nothing, and that the state still writes.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { __resetPlatformStateForTests, dailySpent, type State } from './core.js'
import { createAgent, MAX_WALLET_ADDRESS_CHARS } from './agents.js'
import {
  createInstruction, rejectInstruction,
  INSTRUCTION_MEMO_MAX, INSTRUCTION_PAYEE_MAX, INSTRUCTION_TYPE_MAX,
} from './instructions.js'
import { checkAgentAction, listAgentAudits, platformTraction, recordAuditOutcome } from './guardrail.js'
import { markImportedAgent, MAX_IMPORTED_TOKEN_URI_CHARS } from './kya.js'
import {
  attestCirclePolicy, bandsFromPolicy, startCirclePolicyChallenge,
  CIRCLE_ATTEST_MESSAGE_MAX, CIRCLE_ATTEST_SIGNATURE_MAX,
} from './circle-policy.js'
import { buildAuditEntry } from '../policy/index.js'
import { flushStateDurably } from '../storage.js'
import { MAX_JSON_DEPTH } from '../lib/json-text.js'

const OWNER = 'owner@stored-input.test'
const WALLET = `0x${'a1'.repeat(20)}`
const PAYEE = `0x${'b2'.repeat(20)}`

/** A value of each wrong type a JSON body can hold in place of a string. */
const NOT_STRINGS: unknown[] = [5, true, { text: 'memo' }, ['memo'], [[['memo']]]]

function seedAgent(extra: Partial<Parameters<typeof createAgent>[0]> = {}) {
  return createAgent({ name: 'Stored input', description: 'a test agent', category: 'Other', capabilities: ['Payments'], permissions: {}, owner: OWNER, ...extra })
}

/** Write the state through the real write path into a stand-in pool, and hand back the text written. */
async function written(state: State): Promise<string> {
  let text = ''
  const result = await flushStateDurably(state, async () => ({
    query: async (_sql: string, params: unknown[]) => {
      text = params[1] as string
      return { rows: [] }
    },
  }))
  assert.deepEqual(result, { ok: true }, 'the state is written')
  return text
}

test('an instruction stores its type, payee and memo only as strings within their bounds', async () => {
  const state = __resetPlatformStateForTests()
  const agent = seedAgent()
  const base = { agentId: agent.id, type: 'payment' as const, amountUsd: 0.5, payee: PAYEE, caller: OWNER }
  const activityBefore = agent.activity.length
  // The numbers themselves, so moving a bound is a change somebody makes here too. A payee's is
  // agent:// and a name of full length.
  assert.deepEqual([INSTRUCTION_TYPE_MAX, INSTRUCTION_PAYEE_MAX, INSTRUCTION_MEMO_MAX], [40, 208, 500])

  const refused: [Record<string, unknown>, string][] = [
    ...NOT_STRINGS.map((v): [Record<string, unknown>, string] => [{ memo: v }, `memo must be a string of at most ${INSTRUCTION_MEMO_MAX} characters`]),
    ...NOT_STRINGS.map((v): [Record<string, unknown>, string] => [{ payee: v }, `payee must be a string of 1 to ${INSTRUCTION_PAYEE_MAX} characters`]),
    ...NOT_STRINGS.map((v): [Record<string, unknown>, string] => [{ type: v }, `type must be a string of 1 to ${INSTRUCTION_TYPE_MAX} characters`]),
    [{ memo: 'm'.repeat(INSTRUCTION_MEMO_MAX + 1) }, `memo must be a string of at most ${INSTRUCTION_MEMO_MAX} characters`],
    [{ payee: 'p'.repeat(INSTRUCTION_PAYEE_MAX + 1) }, `payee must be a string of 1 to ${INSTRUCTION_PAYEE_MAX} characters`],
    [{ payee: '' }, `payee must be a string of 1 to ${INSTRUCTION_PAYEE_MAX} characters`],
    [{ type: 't'.repeat(INSTRUCTION_TYPE_MAX + 1) }, `type must be a string of 1 to ${INSTRUCTION_TYPE_MAX} characters`],
    [{ type: '' }, `type must be a string of 1 to ${INSTRUCTION_TYPE_MAX} characters`],
  ]
  for (const [fields, error] of refused) {
    assert.deepEqual(createInstruction({ ...base, ...fields } as never), { error }, JSON.stringify(fields).slice(0, 80))
  }
  // A refusal stores nothing, counts nothing against the day and writes no activity line.
  assert.equal(state.instructions.length, 0)
  assert.equal(dailySpent(agent), 0)
  assert.equal(agent.activity.length, activityBefore)

  // At the bounds, and the ways a memo is left out, an instruction is created as before.
  const atBounds = createInstruction({ ...base, type: 't'.repeat(40), payee: 'p'.repeat(208), memo: 'm'.repeat(500) } as never)
  assert.ok(!('error' in atBounds), JSON.stringify(atBounds).slice(0, 120))
  assert.deepEqual([atBounds.type.length, atBounds.payee.length, atBounds.memo.length], [40, 208, 500], 'and stored whole')
  const noMemo = createInstruction(base)
  const nullMemo = createInstruction({ ...base, memo: null } as never)
  // A type outside the four the console sends is still a type: scripts in this repository send 'pay'.
  const scripted = createInstruction({ ...base, type: 'pay', payee: 'agent://provider', memo: 'Invoice NW-1041' } as never)
  for (const ix of [noMemo, nullMemo, scripted]) assert.ok(!('error' in ix))
  assert.equal((noMemo as { memo: string }).memo, '')
  assert.equal((nullMemo as { memo: string }).memo, '')
  assert.equal((scripted as { type: string }).type, 'pay')
  assert.equal(state.instructions.length, 4)

  const text = await written(state)
  assert.equal((JSON.parse(text) as State).instructions.length, 4)
})

test('a reject reason that is not a string is refused before the instruction changes', async () => {
  const state = __resetPlatformStateForTests()
  const agent = seedAgent()
  const held = createInstruction({ agentId: agent.id, type: 'payment', amountUsd: 5, payee: PAYEE, caller: OWNER })
  assert.ok(!('error' in held))
  assert.equal(held.status, 'pending_approval')
  const noteBefore = held.policyNote

  for (const reason of NOT_STRINGS) {
    assert.deepEqual(await rejectInstruction(held.id, OWNER, reason as never), { error: 'reason must be a string' })
    assert.equal(state.instructions[0].status, 'pending_approval')
    assert.equal(state.instructions[0].policyNote, noteBefore)
  }
  // A string reason is kept, cut at 200 characters as before; none at all is the default note.
  const rejected = await rejectInstruction(held.id, OWNER, `  ${'r'.repeat(300)}  `)
  assert.ok(!('error' in rejected))
  assert.equal(rejected.status, 'rejected')
  assert.equal(rejected.policyNote, 'r'.repeat(200))
  const second = createInstruction({ agentId: agent.id, type: 'payment', amountUsd: 5, payee: PAYEE, caller: OWNER })
  assert.ok(!('error' in second))
  const plain = await rejectInstruction(second.id, OWNER, null as never)
  assert.ok(!('error' in plain))
  assert.equal(plain.policyNote, 'Rejected by a human.')
  await written(state)
})

test('a registration stores bounded text, sanitized permissions and a string wallet, whatever the body held', async () => {
  const state = __resetPlatformStateForTests()
  const nested = [[[{ deep: ['value'] }]]]
  const agent = createAgent({
    name: 'n'.repeat(900),
    description: nested,
    category: { label: 'Other' },
    capabilities: [...Array.from({ length: 80 }, (_, i) => `capability ${i}`), 'c'.repeat(900)],
    permissions: {
      dailyCapUsd: 'unlimited',
      autoApproveUnderUsd: nested,
      payeeAllowlist: [PAYEE, 7, nested, 'x'.repeat(900)],
      agentToAgent: null,
      agentToHuman: { yes: true },
      frozen: 1,
    },
    walletAddress: [WALLET],
    owner: OWNER,
  } as never)

  // The record and the copy published with it hold the same bounded text.
  assert.equal(agent.name, 'n'.repeat(200))
  assert.equal(agent.description, '')
  assert.equal(agent.category, '')
  assert.equal(agent.capabilities.length, 50)
  assert.deepEqual(agent.passport.registrationJson, {
    name: 'n'.repeat(200),
    description: '',
    category: '',
    capabilities: agent.capabilities,
    chain: agent.passport.registrationJson.chain,
    registeredAt: agent.passport.registrationJson.registeredAt,
  })
  // A number that is not one keeps the default, a list keeps only its strings (cut at 100
  // characters), a flag is a boolean, and null still means "not given".
  assert.deepEqual(agent.permissions, {
    dailyCapUsd: 50,
    autoApproveUnderUsd: 1,
    payeeAllowlist: [PAYEE, 'x'.repeat(100)],
    agentToAgent: true,
    agentToHuman: true,
    frozen: true,
  })
  assert.equal(agent.walletAddress, null)

  // Numbers are clamped into the range an update is clamped into.
  const clamped = seedAgent({ permissions: { dailyCapUsd: 5e9, autoApproveUnderUsd: -3 } })
  assert.equal(clamped.permissions.dailyCapUsd, 1_000_000)
  assert.equal(clamped.permissions.autoApproveUnderUsd, 0)
  // What a real registration sends is stored exactly as sent.
  const sent = { dailyCapUsd: 1000, autoApproveUnderUsd: 500, payeeAllowlist: [PAYEE], agentToAgent: true, agentToHuman: false, frozen: false }
  const real = seedAgent({ permissions: sent, walletAddress: WALLET })
  assert.deepEqual(real.permissions, sent)
  assert.equal(real.walletAddress, WALLET)
  assert.deepEqual(real.passport.registrationJson.capabilities, ['Payments'])
  // A wallet longer than any address form is no wallet; permissions that are not an object are none.
  assert.equal(seedAgent({ walletAddress: 'w'.repeat(MAX_WALLET_ADDRESS_CHARS + 1) }).walletAddress, null)
  assert.equal(seedAgent({ walletAddress: 'w'.repeat(MAX_WALLET_ADDRESS_CHARS) }).walletAddress, 'w'.repeat(MAX_WALLET_ADDRESS_CHARS))
  assert.deepEqual(seedAgent({ permissions: 'all' as never }).permissions, seedAgent().permissions)

  // The whole state, with the first registration in it, is a few kilobytes of JSON.
  const text = await written(state)
  assert.ok(text.length < 40_000, `the state is ${text.length} characters`)
  assert.equal(text.includes('deep'), false, 'nothing of the nested values was stored')
})

test('an audit row records a short string for the kind and a finite number for the amount', () => {
  const decision = {
    verdict: 'DENY' as const, surface: 'trade' as const, kind: 'order' as const, reasons: ['refused'], codes: ['INTENT_MALFORMED'],
    policyId: 'pol_1', policyVersion: 1, unverifiable: false, checkedAt: '2026-01-01T00:00:00.000Z',
  }
  const row = (intent: unknown) => buildAuditEntry({ id: 'aud_1', ts: '2026-01-01T00:00:00.000Z', agentId: 'agent_1', intent: intent as never, decision: decision as never }).intent

  assert.deepEqual(row({ kind: 'order', notionalUsd: 25 }), { kind: 'order', notionalUsd: 25 })
  assert.deepEqual(row({ kind: 'k'.repeat(900), notionalUsd: 0 }), { kind: 'k'.repeat(32), notionalUsd: 0 })
  for (const kind of NOT_STRINGS) assert.deepEqual(row({ kind, notionalUsd: 1 }), { kind: 'unknown', notionalUsd: 1 })
  assert.deepEqual(row({ notionalUsd: 1 }), { kind: 'unknown', notionalUsd: 1 })
  for (const notionalUsd of ['25', { usd: 25 }, [25], null, undefined, Number.POSITIVE_INFINITY, Number.NaN]) {
    assert.deepEqual(row({ kind: 'order', notionalUsd }), { kind: 'order', notionalUsd: 0 })
  }
  // An intent that is not an object at all still makes a row.
  assert.deepEqual(row('order'), { kind: 'unknown', notionalUsd: 0 })
})

test('a checked action leaves a bounded row and a bounded activity line, and the refused total stays a number', async () => {
  const state = __resetPlatformStateForTests()
  const agent = seedAgent()
  const long = 'w'.repeat(5000)

  // The kind is not one the surface has, so the engine refuses it and its reason quotes the kind.
  const longKind = checkAgentAction(agent.id, { surface: 'trade', intent: { kind: long, notionalUsd: 10 } } as never, OWNER)
  assert.ok(!('error' in longKind))
  assert.equal(longKind.decision.verdict, 'DENY')
  // The same with values of the wrong type in both required fields, and a surface that is not one.
  const wrongTypes = checkAgentAction(agent.id, { surface: 'trade', intent: { kind: { nested: [long] }, notionalUsd: [long] } } as never, OWNER)
  const noSurface = checkAgentAction(agent.id, { surface: long, intent: { kind: 'order', notionalUsd: 'ten' } } as never, OWNER)
  assert.ok(!('error' in wrongTypes) && !('error' in noSurface))

  const rows = state.audits[agent.id]
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map((r) => r.intent), [
    { kind: 'w'.repeat(32), notionalUsd: 10 },
    { kind: 'unknown', notionalUsd: 0 },
    { kind: 'order', notionalUsd: 0 },
  ])
  for (const r of rows) assert.ok(JSON.stringify(r).length < 2000, `a row is ${JSON.stringify(r).length} characters`)
  // Each refusal wrote one activity line, built from the row, so no line carries the request's text at length.
  const lines = agent.activity.filter((a) => a.text.startsWith('Policy DENY'))
  assert.equal(lines.length, 3)
  for (const line of lines) assert.ok(line.text.length <= 400, `an activity line is ${line.text.length} characters`)
  // The owner's total of refused USD is a sum of numbers (10 from the first row), and so is the public one.
  const log = listAgentAudits(agent.id, {}, OWNER)
  assert.ok(!('error' in log))
  assert.equal(log.summary.blockedNotionalUsd, 10)
  assert.equal(platformTraction().protectedNotionalUsd, 10)

  const text = await written(state)
  assert.ok(text.length < 20_000, `the state is ${text.length} characters`)
})

test('an evidence reference that is not a string is refused before the audit row changes', () => {
  const state = __resetPlatformStateForTests()
  const agent = seedAgent()
  const checked = checkAgentAction(agent.id, { surface: 'trade', intent: { kind: 'order', notionalUsd: 1, symbol: 'AAPL', side: 'buy' }, snapshot: { todayNotionalUsd: 0, positions: [] } } as never, OWNER)
  assert.ok(!('error' in checked))
  const row = state.audits[agent.id][0]
  const before = { outcome: row.outcome, outcomeAt: row.outcomeAt, evidenceRef: row.evidenceRef }

  for (const ref of NOT_STRINGS) {
    assert.deepEqual(recordAuditOutcome(agent.id, checked.auditId, 'abandoned', OWNER, ref as never), { error: 'evidenceRef must be a string' })
    assert.deepEqual({ outcome: row.outcome, outcomeAt: row.outcomeAt, evidenceRef: row.evidenceRef }, before)
  }
  const recorded = recordAuditOutcome(agent.id, checked.auditId, 'abandoned', OWNER, 'e'.repeat(900))
  assert.ok(!('error' in recorded))
  assert.equal(recorded.audit.outcome, 'abandoned')
  assert.equal(recorded.audit.evidenceRef, 'e'.repeat(200))
  // No reference at all is still a recorded outcome.
  assert.ok(!('error' in recordAuditOutcome(agent.id, checked.auditId, 'abandoned', OWNER)))
  assert.ok(!('error' in recordAuditOutcome(agent.id, checked.auditId, 'abandoned', OWNER, null as never)))
})

test('an imported record keeps a tokenURI within the bound and leaves a longer one out', () => {
  __resetPlatformStateForTests()
  const from = { chain: 'base', tokenId: '7', registry: `0x${'c3'.repeat(20)}`, owner: PAYEE, at: '2026-01-01T00:00:00.000Z' }
  const atBound = `https://agent.example/${'m'.repeat(MAX_IMPORTED_TOKEN_URI_CHARS - 22)}`
  assert.equal(atBound.length, MAX_IMPORTED_TOKEN_URI_CHARS)

  const kept = seedAgent()
  assert.deepEqual(markImportedAgent(kept.id, { ...from, tokenUri: atBound }), { kya: 'unclaimed' })
  assert.deepEqual(kept.importedFrom, { ...from, tokenUri: atBound })

  const leftOut = seedAgent()
  assert.deepEqual(markImportedAgent(leftOut.id, { ...from, tokenUri: `${atBound}x` }), { kya: 'unclaimed' })
  assert.deepEqual(leftOut.importedFrom, from)
  assert.equal('tokenUri' in (leftOut.importedFrom ?? {}), false)

  const none = seedAgent()
  markImportedAgent(none.id, from)
  assert.deepEqual(none.importedFrom, from)
})

test('a Circle policy attestation refuses a message or signature that is not a string or is over its bound', async () => {
  __resetPlatformStateForTests()
  const agent = seedAgent({ walletAddress: WALLET })
  const policy = JSON.stringify({ walletId: 'w', blockchain: 'BASE', policies: [] })
  const challenge = startCirclePolicyChallenge(agent.id, policy, OWNER)
  assert.ok(!('error' in challenge))
  assert.ok(challenge.message.length < CIRCLE_ATTEST_MESSAGE_MAX / 2, `the message to sign is ${challenge.message.length} characters`)
  const signature = `0x${'d4'.repeat(65)}`

  for (const v of NOT_STRINGS) {
    assert.deepEqual(await attestCirclePolicy(agent.id, policy, v as never, signature, OWNER), { error: 'message and signature must be strings' })
    assert.deepEqual(await attestCirclePolicy(agent.id, policy, challenge.message, v as never, OWNER), { error: 'message and signature must be strings' })
  }
  assert.deepEqual([CIRCLE_ATTEST_MESSAGE_MAX, CIRCLE_ATTEST_SIGNATURE_MAX], [1000, 16_384])
  const tooLong = {
    message: { error: 'message is longer than 1000 characters; sign the challenge message unchanged' },
    signature: { error: 'signature is longer than 16384 characters' },
  }
  const messageOf = (length: number) => challenge.message.padEnd(length)
  const signatureOf = (length: number) => `0x${'d4'.repeat(length)}`.slice(0, length)
  for (const length of [1001, 5000]) assert.deepEqual(await attestCirclePolicy(agent.id, policy, messageOf(length), signature, OWNER), tooLong.message)
  for (const length of [16_385, 40_000]) assert.deepEqual(await attestCirclePolicy(agent.id, policy, challenge.message, signatureOf(length), OWNER), tooLong.signature)
  assert.equal(agent.circlePolicyAttestation, undefined, 'nothing was attested')
  // At both bounds the attestation is taken and kept as sent. The wallet is a contract here, whose
  // signatures have no one length, and its answer is stood in, so no chain is read.
  const atBounds = await attestCirclePolicy(agent.id, policy, messageOf(1000), signatureOf(16_384), OWNER, { deps: { checkContract: async () => true } })
  assert.ok(!('error' in atBounds), JSON.stringify(atBounds))
  assert.deepEqual([atBounds.attestation.message.length, atBounds.attestation.signature.length], [1000, 16_384])

  // The chain label of the pasted policy is one short word, or it is not taken as a label.
  assert.equal(bandsFromPolicy({ blockchain: 'base', policies: [] }).circleChain, 'BASE')
  assert.equal(bandsFromPolicy({ blockchain: 'b'.repeat(40), policies: [] }).circleChain, 'B'.repeat(40))
  assert.equal(bandsFromPolicy({ blockchain: 'b'.repeat(41), policies: [] }).circleChain, undefined)
})

test('a pasted Circle policy is read within the nesting limit, and one nested deeper is not taken as a policy', async () => {
  const state = __resetPlatformStateForTests()
  const agent = seedAgent({ walletAddress: WALLET })
  // The CLI's document, `levels` deep in all: the document, its list of policies and the rule
  // are three levels, and the rule's address list is nested for the rest.
  const pasted = (levels: number) =>
    `{"walletId":"w","blockchain":"BASE","policies":[{"ruleType":"RECIPIENT_ALLOWLIST","addresses":${'['.repeat(levels - 3)}${']'.repeat(levels - 3)}}]}`

  const refused = startCirclePolicyChallenge(agent.id, pasted(MAX_JSON_DEPTH + 1), OWNER)
  assert.deepEqual(refused, { error: 'policy must be JSON: paste the output of circle wallet limit --output json unchanged' })
  // No challenge was issued for it, so there is nothing to attest against.
  const attest = await attestCirclePolicy(agent.id, pasted(MAX_JSON_DEPTH + 1), 'a message', `0x${'d4'.repeat(65)}`, OWNER)
  assert.deepEqual(attest, { error: 'Stale or missing challenge; request a new one' })
  assert.equal(agent.circlePolicyAttestation, undefined, 'nothing was attested')

  const atLimit = startCirclePolicyChallenge(agent.id, pasted(MAX_JSON_DEPTH), OWNER)
  assert.ok(!('error' in atLimit), 'a document at the limit is read')
  assert.equal(atLimit.bands.parsed, true)
  assert.equal(atLimit.circleChain, 'BASE')
  await written(state)
})
