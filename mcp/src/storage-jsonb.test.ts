/**
 * The state is written as text a jsonb column accepts.
 *
 * Postgres refuses two things JSON.stringify writes: the escape for U+0000 and the escape for
 * half of a surrogate pair (checked against Postgres 15 with the statement writeState runs:
 * SQLSTATE 22P05 and 22P02). The state is one document, so one such character in any stored
 * string would fail that write and every write after it. A request can carry either, and so
 * can our own code: every bounded field is cut at a fixed length, and a cut that lands inside
 * an emoji leaves half a pair. These pin what jsonbText changes, what it leaves alone, and
 * that the write path uses it. No database is involved: the pool here is a stand-in that
 * refuses what Postgres refuses.
 *
 * The logs kept one row at a time follow the same rule wherever text that nothing of ours
 * holds to a shape can reach a row: the resource a facilitator settle request names (the
 * EIP-3009 and Stellar logs), the payer a Celo payment names, and the reason a reverted
 * payment carries, which is the called contract's own text (the flow log). One such
 * character there costs one row, not the whole log. Each of those rows still matters on its
 * own (a settlement that happened, a fee that was spent, a flow that cannot close without
 * it), so the second half of this file holds each of those writes to the rule.
 *
 * The EIP-3009 door has since begun to refuse such a resource, because a /settle sent again is
 * compared with the stored copy (jsonbHoldsExactly, pinned at the end of this file, is what it
 * asks). Its row write stays held to the rule behind that door.
 *
 * The last three tests hold every write to the rule at once, by reading storage.ts: every
 * parameter of a statement that Postgres reads as a document is handed a jsonbText call, and
 * none is handed JSON.stringify text. The second of them shows what the scan reports, form by
 * form, on changed copies of the source held in memory. The third holds the other files to
 * sending no statement of their own.
 *
 * What stays out of reach of a scan of the source, so that nobody reads more into it:
 *  - what a jsonbText call is given (text that is already JSON would be written as a string),
 *    and a function of another meaning declared under the name jsonbText or longQuery;
 *  - a statement that reaches the database without a call of a method named query: another
 *    method of the driver, a name put together while the program runs, or a pool handed to
 *    code outside mcp/src;
 *  - in the other files, a query method kept under another name before it is called (in
 *    storage.ts that is reported);
 *  - a column whose type does not say json or jsonb where the table is created (a domain over
 *    jsonb), and a table this process does not create;
 *  - a parameter Postgres reads as a document by inference alone, in a place other than an
 *    assignment to a document column or a bare comparison with one (the argument of a
 *    function, for example);
 *  - anything a regular expression in storage.ts with a quote or a lone bracket in it would
 *    do to the reading of the file: the scan then reports that the file does not close.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { encodeErrorResult } from 'viem'
import {
  flushStateDurably,
  jsonbHoldsExactly,
  jsonbText,
  persistCeloSettlement,
  persistStellarSettlement,
  persistVtpFlow,
  persistX402Settlement,
  resolveX402Settlement,
  updateVtpFlow,
  type CeloSettlementRecord,
  type StellarSettlementRecord,
  type VtpFlowPatch,
  type VtpFlowRecord,
  type VtpStoreIo,
  type X402SettlementRecord,
} from './storage.js'
import { __resetPlatformStateForTests } from './platform/core.js'
import { createAgent } from './platform/agents.js'
import { fakeVtpPool } from './verify-then-pay/fake-pg.js'
import { revertReasonOf } from './verify-then-pay/receipt.js'

const NUL = String.fromCharCode(0)
const HIGH = String.fromCharCode(0xd83d)
const LOW = String.fromCharCode(0xde00)
const WHOLE = HIGH + LOW
const REPLACED = String.fromCharCode(0xfffd)
const BACKSLASH = String.fromCharCode(0x5c)

/** Every string in a parsed document, keys included. */
function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, out)
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k)
      stringsIn(v, out)
    }
  }
  return out
}

/** True when every surrogate in the string has its partner (encodeURIComponent refuses one that has none). */
function wellFormed(s: string): boolean {
  try {
    encodeURIComponent(s)
    return true
  } catch {
    return false
  }
}

/** What a jsonb column does with JSON text: refuses U+0000 and half a surrogate pair anywhere in it. */
function jsonbAccepts(text: string): boolean {
  return stringsIn(JSON.parse(text)).every((s) => !s.includes(NUL) && wellFormed(s))
}

/** A pool whose one query stores the text, or throws as Postgres does for text it refuses. */
function standInPool() {
  const written: string[] = []
  return {
    written,
    getPool: async () => ({
      query: async (_sql: string, params: unknown[]) => {
        const text = params[1] as string
        if (!jsonbAccepts(text)) throw new Error('invalid input syntax for type json')
        written.push(text)
        return { rows: [] }
      },
    }),
  }
}

test('U+0000 and half a surrogate pair are written as U+FFFD, in values and in keys', () => {
  const cases: [unknown, unknown][] = [
    [{ memo: `a${NUL}b` }, { memo: `a${REPLACED}b` }],
    [{ memo: `${NUL}${NUL}` }, { memo: `${REPLACED}${REPLACED}` }],
    [{ text: `cut ${HIGH}` }, { text: `cut ${REPLACED}` }],
    [{ text: `${LOW} cut` }, { text: `${REPLACED} cut` }],
    // The pair the wrong way round is two halves, not a pair.
    [{ text: `${LOW}${HIGH}` }, { text: `${REPLACED}${REPLACED}` }],
    [{ [`key${NUL}`]: 1, [`k${HIGH}`]: 2 }, { [`key${REPLACED}`]: 1, [`k${REPLACED}`]: 2 }],
    [[`a${NUL}`, [`${HIGH}b`, { deep: [`c${LOW}`] }]], [`a${REPLACED}`, [`${REPLACED}b`, { deep: [`c${REPLACED}`] }]]],
    // A backslash in the text, then the character: the backslash is kept and the character replaced.
    [{ text: `${BACKSLASH}${NUL}` }, { text: `${BACKSLASH}${REPLACED}` }],
    [{ text: `${BACKSLASH}${BACKSLASH}${HIGH}` }, { text: `${BACKSLASH}${BACKSLASH}${REPLACED}` }],
  ]
  for (const [value, expected] of cases) {
    const text = jsonbText(value)
    assert.deepEqual(JSON.parse(text), expected)
    assert.ok(jsonbAccepts(text), text)
    assert.equal(jsonbAccepts(JSON.stringify(value)), false, 'the case is one a jsonb column refuses as JSON.stringify writes it')
  }
})

test('everything else is written exactly as JSON.stringify writes it', () => {
  const values: unknown[] = [
    { name: 'plain text', n: 1, ok: true, none: null, list: [1, 'two', { three: 3 }] },
    { text: `a whole pair ${WHOLE} is one character`, more: `${WHOLE}${WHOLE}` },
    // Text that only spells an escape out, with a real backslash in front of it.
    { text: `${BACKSLASH}u0000`, also: `${BACKSLASH}ud83d`, path: `C:${BACKSLASH}udata${BACKSLASH}users` },
    { text: `${BACKSLASH}${BACKSLASH}u0000 and ${BACKSLASH}${BACKSLASH}ude00` },
    // Other control characters and the last code points of the plane are accepted as written.
    { text: `tab\tnewline\n bell${String.fromCharCode(1)} unit${String.fromCharCode(0x1f)} del${String.fromCharCode(0x7f)}` },
    { text: `${String.fromCharCode(0xfffe)}${String.fromCharCode(0xffff)}${REPLACED}` },
    { [`${BACKSLASH}u0000`]: `quote " and backslash ${BACKSLASH}` },
    [], {}, 'text', 0, null,
  ]
  for (const value of values) {
    assert.equal(jsonbText(value), JSON.stringify(value))
    assert.deepEqual(JSON.parse(jsonbText(value)), value)
  }
  // A value JSON has no text for is not written at all: the write fails and the stored row stays.
  for (const none of [undefined, () => 1, Symbol('none')]) assert.throws(() => jsonbText(none), TypeError)
})

test('a state holding such text is written, where the same state as plain JSON text would be refused', async () => {
  const state = {
    agents: [{ id: 'agent_1', name: `Agent ${HIGH}`, activity: [{ at: '2026-01-01T00:00:00.000Z', text: `note${NUL}` }] }],
    instructions: [{ id: 'ix_1', memo: `${LOW}`, payee: '0x' + '1'.repeat(40) }],
  }
  // The stand-in refuses this state as JSON.stringify writes it, as the database does.
  const plain = standInPool()
  await assert.rejects(async () => (await plain.getPool()).query('', ['platform', JSON.stringify(state)]))

  const pool = standInPool()
  assert.deepEqual(await flushStateDurably(state, pool.getPool), { ok: true })
  assert.equal(pool.written.length, 1)
  assert.deepEqual(JSON.parse(pool.written[0]), {
    agents: [{ id: 'agent_1', name: `Agent ${REPLACED}`, activity: [{ at: '2026-01-01T00:00:00.000Z', text: `note${REPLACED}` }] }],
    instructions: [{ id: 'ix_1', memo: REPLACED, payee: '0x' + '1'.repeat(40) }],
  })
  // What is in memory is not changed by writing it.
  assert.equal(state.agents[0].name, `Agent ${HIGH}`)
  assert.equal(state.instructions[0].memo, LOW)
  // And the next write goes through as well.
  assert.deepEqual(await flushStateDurably({ ...state, agents: [] }, pool.getPool), { ok: true })
  assert.equal(pool.written.length, 2)
})

test('a description cut inside an emoji by its own length bound is stored, and the state is still written', async () => {
  const live = __resetPlatformStateForTests()
  // 4,999 letters and one emoji: the 5,000-character bound keeps the first half of the pair.
  const agent = createAgent({
    name: 'Cut at the bound',
    description: 'a'.repeat(4999) + WHOLE,
    category: 'Other',
    capabilities: [],
    permissions: {},
    owner: 'owner@storage-jsonb.test',
  })
  assert.equal(agent.description.length, 5000)
  assert.equal(wellFormed(agent.description), false, 'the cut left half a pair, which is what this test is about')

  const pool = standInPool()
  assert.deepEqual(await flushStateDurably(live, pool.getPool), { ok: true })
  const stored = JSON.parse(pool.written[0]) as { agents: { description: string }[] }
  assert.equal(stored.agents[0].description, 'a'.repeat(4999) + REPLACED)
  __resetPlatformStateForTests()
})

// -- the logs kept one row at a time --------------------------------------------------

const AT = '2026-12-01T10:00:00.000Z'
const LATER = '2026-12-01T10:00:05.000Z'
const hex = (byte: string, bytes: number) => '0x' + byte.repeat(bytes)

/**
 * A pool for a log kept one row at a time. It keeps the JSON text a statement carries (a row,
 * or a patch merged into one), refuses that text as a jsonb column does, and leaves the answer
 * to `inner`.
 */
function rowPool(inner: (sql: string, params: unknown[]) => Promise<unknown> = async () => ({ rows: [], rowCount: 1 })) {
  const written: string[] = []
  const pool = {
    query: async (sql: string, params: unknown[] = []) => {
      const text = params.find((p): p is string => typeof p === 'string' && p.startsWith('{'))
      if (text !== undefined) {
        if (!jsonbAccepts(text)) throw new Error('invalid input syntax for type json')
        written.push(text)
      }
      return inner(sql, params)
    },
  }
  return { written, getPool: async () => pool }
}

/** The stand-in refuses the value as JSON.stringify writes it, which is what makes each case below one the database refuses. */
async function refusedAsPlainText(value: unknown): Promise<void> {
  const pool = await rowPool().getPool()
  await assert.rejects(pool.query('INSERT', [JSON.stringify(value)]), /invalid input syntax for type json/)
}

test('a Celo settlement whose payer or transaction text holds such a character is still recorded', async () => {
  // The payer is the `from` the payment named and the hash is the facilitator's answer. The
  // row is written after the money moved, so a row the database refuses is a paid call the
  // log never shows.
  const rec: CeloSettlementRecord = {
    ts: AT,
    tool: 'verify_agent',
    amountUsd: 0.01,
    payer: `${hex('a1', 20)}${NUL}`,
    tx: `${hex('c1', 32)}${HIGH}`,
    network: 'eip155:test',
    facilitatorCredits: 12,
  }
  await refusedAsPlainText(rec)

  const pool = rowPool()
  await persistCeloSettlement(rec, pool.getPool)
  assert.equal(pool.written.length, 1, 'the paid call is on the log')
  assert.deepEqual(JSON.parse(pool.written[0]), { ...rec, payer: `${hex('a1', 20)}${REPLACED}`, tx: `${hex('c1', 32)}${REPLACED}` })
  // A row without such text is written exactly as before.
  const plain = { ...rec, payer: hex('a1', 20), tx: hex('c1', 32) }
  await persistCeloSettlement(plain, pool.getPool)
  assert.equal(pool.written[1], JSON.stringify(plain))
})

test('an EIP-3009 settlement row whose resource holds such a character is written, and so is a later answer for it', async () => {
  // The resource of a row a facilitator settle made is whatever that request named. The engine
  // writes this row before it sends and does not send without it.
  const row: X402SettlementRecord = {
    ts: AT,
    outcome: 'ambiguous',
    tool: 'facilitator',
    resource: `https://seller.example/report${NUL}?part=${LOW}`,
    network: 'eip155:test',
    asset: hex('e5', 20),
    assetSymbol: 'TEST',
    assetDecimals: 6,
    value: '21000',
    amountUsd: 0.021,
    baseUsd: 0.005,
    feeUsd: 0.016,
    payer: hex('a1', 20),
    payTo: hex('b2', 20),
    authNonce: hex('99', 32),
    tx: hex('c1', 32),
  }
  await refusedAsPlainText(row)

  const pool = rowPool()
  assert.deepEqual(await persistX402Settlement(row, pool.getPool), { ok: true })
  assert.deepEqual(JSON.parse(pool.written[0]), { ...row, resource: `https://seller.example/report${REPLACED}?part=${REPLACED}` })
  const plain = { ...row, resource: 'https://seller.example/report?part=1' }
  assert.deepEqual(await persistX402Settlement(plain, pool.getPool), { ok: true })
  assert.equal(pool.written[1], JSON.stringify(plain))

  // What is merged into a row later is times, amounts and outcome words the server makes, so
  // no request text reaches a patch today. It is written by the same rule all the same, so
  // the table has one rule and a field added later cannot be the write the column refuses.
  const answer = { outcome: 'settled' as const, reconciledAt: `${LATER}${NUL}` }
  await refusedAsPlainText(answer)
  assert.deepEqual(await resolveX402Settlement(hex('c1', 32), answer, pool.getPool), { ok: true, updated: true })
  assert.deepEqual(JSON.parse(pool.written[2]), { outcome: 'settled', reconciledAt: `${LATER}${REPLACED}` })
})

test('a Stellar settlement row whose resource holds such a character is still recorded, with the fee it spent', async () => {
  // Written after the broadcast, and the daily fee budget is the sum of the fees on these
  // rows: a row the database refuses is a fee the budget never counts.
  const row: StellarSettlementRecord = {
    ts: AT,
    outcome: 'settled',
    tool: 'facilitator',
    resource: `https://seller.example/report${HIGH}?part=${NUL}`,
    network: 'stellar:test',
    asset: 'C' + 'A'.repeat(55),
    assetSymbol: 'TEST',
    assetDecimals: 7,
    value: '210000',
    amountUsd: 0.021,
    baseUsd: 0.005,
    payer: 'C' + 'B'.repeat(55),
    payTo: 'G' + 'C'.repeat(55),
    tx: 'ab'.repeat(32),
    ledger: 123,
    broadcaster: 'self',
    confirmedBy: 'soroban-rpc',
    feeStroops: '34035',
  }
  await refusedAsPlainText(row)

  const pool = rowPool()
  await persistStellarSettlement(row, pool.getPool)
  assert.equal(pool.written.length, 1, 'the settlement is on the log')
  assert.deepEqual(JSON.parse(pool.written[0]), { ...row, resource: `https://seller.example/report${REPLACED}?part=${REPLACED}` })
  const plain = { ...row, resource: 'https://seller.example/report?part=1' }
  await persistStellarSettlement(plain, pool.getPool)
  assert.equal(pool.written[1], JSON.stringify(plain))
})

function openFlow(flowId: string, over: Partial<VtpFlowRecord> = {}): VtpFlowRecord {
  return {
    v: 1,
    flowId,
    network: 'eip155:test',
    createdAt: AT,
    updatedAt: AT,
    vault: hex('a1', 20),
    owner: hex('b2', 20),
    operator: hex('c3', 20),
    payee: hex('d4', 20),
    payeeAgentId: null,
    asset: hex('e5', 20),
    amount: '250000',
    amountUsd: 0.25,
    check: { authNonce: flowId, transferId: null, gatewayOutcome: 'credited', payer: hex('c3', 20), value: '5000', tool: 'risk_check', checkedAt: AT, checkedAtBlock: '90', verdictBlock: '100' },
    verdict: null,
    payOnWarn: false,
    prepared: null,
    outcome: 'pending',
    detail: 'agent_will_pay',
    ...over,
  }
}

/** The patch a receipt read writes for a payment that reverted on something other than a vault policy rule. */
function revertedWith(txHash: string, revertReason: string): VtpFlowPatch {
  return {
    outcome: 'failed',
    detail: 'reverted_not_policy',
    updatedAt: LATER,
    payment: {
      txHash,
      blockNumber: '101',
      minedAt: LATER,
      status: 'reverted',
      revertReason,
      byOwner: false,
      from: hex('c3', 20),
      to: hex('a1', 20),
      gasUsed: '90341',
      effectiveGasPrice: '20100000000',
      costUsdc: '0.001816',
      readBackAt: LATER,
      readBackFrom: 'rpc.example',
      explorerUrl: 'https://explorer.example/tx/' + txHash,
    },
  }
}

test('a flow whose reverted payment carries such a reason is closed, and a flow row is written by the same rule', async () => {
  // What the receipt reader keeps of a revert is the called contract's own text, cut at 200
  // characters, and the contract is whichever one the request named as its vault. A patch the
  // database refuses leaves the flow open, however many times its receipt is posted again.
  const message = [{ type: 'error', name: 'Error', inputs: [{ name: 'message', type: 'string' }] }] as const
  const reasonOf = (text: string) => revertReasonOf({ reverted: true, data: encodeErrorResult({ abi: message, errorName: 'Error', args: [text] }), message: 'execution reverted' })
  const withNul = reasonOf(`limit${NUL}reached`)
  // The reason starts with 7 characters of our own, so 192 letters put an emoji across the cut.
  const cut = reasonOf('a'.repeat(192) + WHOLE + 'tail')
  assert.equal(withNul, `Error: limit${NUL}reached`)
  assert.equal(cut.length, 200)
  assert.equal(wellFormed(cut), false, 'the cut left half a pair, which is what this test is about')

  const fake = fakeVtpPool()
  const pool = rowPool(fake.query)
  const io: VtpStoreIo = { getPool: pool.getPool }
  const cases: [string, string, string, string][] = [
    [hex('ab', 32), hex('c1', 32), withNul, `Error: limit${REPLACED}reached`],
    [hex('cd', 32), hex('c2', 32), cut, 'Error: ' + 'a'.repeat(192) + REPLACED],
  ]
  for (const [flowId, tx, reason, stored] of cases) {
    assert.deepEqual(await persistVtpFlow(openFlow(flowId), io), { ok: true, inserted: true })
    const patch = revertedWith(tx, reason)
    await refusedAsPlainText(patch)
    const closed = await updateVtpFlow(flowId, patch, ['pending', 'awaiting_human'], io)
    assert.equal(closed.ok && closed.updated, true, 'the flow is closed with its payment')
    const row = fake.rows.get(flowId)
    assert.deepEqual([row?.outcome, row?.detail, row?.payment?.txHash, row?.payment?.revertReason], ['failed', 'reverted_not_policy', tx, stored])
  }

  // A row is inserted only as a reservation of fields held to a shape, so no such text reaches
  // an insert today. It is written by the same rule all the same, as the patch is.
  const opened = openFlow(hex('ef', 32), { check: { ...openFlow(hex('ef', 32)).check, transferId: `transfer${NUL}` } })
  await refusedAsPlainText(opened)
  assert.deepEqual(await persistVtpFlow(opened, io), { ok: true, inserted: true })
  assert.equal(fake.rows.get(hex('ef', 32))?.check.transferId, `transfer${REPLACED}`)
})

// -- what the column keeps exactly, and the rule for every write ----------------------

test('jsonbHoldsExactly is false for exactly the text jsonbText would change, and true for all other text', () => {
  const kept = [
    '',
    'plain text',
    '/api/facilitator/settle',
    `caf${String.fromCharCode(0xe9)} na${String.fromCharCode(0xef)}ve`,
    WHOLE,
    `a whole pair ${WHOLE} in the middle`,
    // The replacement character itself is ordinary text, and so is text that spells an escape out.
    REPLACED,
    `${BACKSLASH}u0000 and ${BACKSLASH}ud83d`,
    'tab\tnewline\n',
  ]
  for (const text of kept) {
    assert.equal(jsonbHoldsExactly(text), true, JSON.stringify(text))
    assert.equal(JSON.parse(jsonbText(text)), text)
  }
  const changed = [NUL, `a${NUL}b`, HIGH, LOW, `cut ${HIGH}`, `${LOW} cut`, `${LOW}${HIGH}`, `${WHOLE}${HIGH}`, `${BACKSLASH}${NUL}`]
  for (const text of changed) {
    assert.equal(jsonbHoldsExactly(text), false, JSON.stringify(text))
    assert.notEqual(JSON.parse(jsonbText(text)), text)
    assert.equal(jsonbAccepts(JSON.stringify(text)), false, 'the case is one a jsonb column refuses as JSON.stringify writes it')
  }
  // Over every UTF-16 code unit on its own: false for U+0000 and for each half of a pair, the
  // 2,049 units a jsonb column cannot hold, and true for the other 63,487.
  let refused = 0
  for (let unit = 0; unit <= 0xffff; unit++) {
    const text = String.fromCharCode(unit)
    const holds = jsonbHoldsExactly(text)
    assert.equal(holds, unit !== 0 && wellFormed(text), `U+${unit.toString(16)}`)
    if (!holds) refused += 1
  }
  assert.equal(refused, 2049)
})

/** storage.ts as written. This file runs from dist/, so the source is one folder over. */
const STORAGE_SOURCE = fileURLToPath(new URL('../src/storage.ts', import.meta.url))

const OPENERS = '([{'
const CLOSERS = ')]}'

/**
 * The source with the inside of every comment, quoted string and template turned into spaces,
 * so that what is left is code and every offset still points at the same character. The code
 * inside a template's ${...} stays, because it is code. A regular expression is read as code:
 * storage.ts has one, with no quote in it and its brackets in pairs. One that held a quote or a
 * lone bracket would leave the scan with text that does not close, which it reports.
 */
function codeOnly(source: string): { code: string; closed: boolean } {
  const out = source.split('')
  const blank = (i: number) => {
    if (i < out.length && out[i] !== '\n') out[i] = ' '
  }
  // What the reader is inside, innermost last: code at the top, the text of a template, the
  // code of one of its substitutions, or a brace opened inside such a substitution.
  const inside: ('code' | 'template' | 'substitution' | 'brace')[] = ['code']
  let i = 0
  while (i < source.length) {
    const c = source[i]
    const top = inside[inside.length - 1]
    if (top === 'template') {
      if (c === BACKSLASH) {
        blank(i)
        blank(i + 1)
        i += 2
      } else if (c === '`') {
        inside.pop()
        i += 1
      } else if (c === '$' && source[i + 1] === '{') {
        inside.push('substitution')
        i += 2
      } else {
        blank(i)
        i += 1
      }
    } else if (c === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') blank(i++)
    } else if (c === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2)
      const stop = end === -1 ? source.length : end + 2
      while (i < stop) blank(i++)
    } else if (c === "'" || c === '"') {
      i += 1
      while (i < source.length && source[i] !== c && source[i] !== '\n') {
        if (source[i] === BACKSLASH) blank(i++)
        blank(i++)
      }
      i += 1
    } else if (c === '`') {
      inside.push('template')
      i += 1
    } else {
      if (top !== 'code' && c === '{') inside.push('brace')
      else if (top !== 'code' && c === '}') inside.pop()
      i += 1
    }
  }
  return { code: out.join(''), closed: inside.length === 1 }
}

/** Where the bracket opened at `open` closes, in code with nothing quoted left in it. -1: nowhere. */
function closerOf(code: string, open: number): number {
  let depth = 0
  for (let i = open; i < code.length; i++) {
    if (OPENERS.includes(code[i])) depth += 1
    else if (CLOSERS.includes(code[i]) && --depth === 0) return i
  }
  return -1
}

/** code[from, to) cut at its commas that are inside no bracket, as [start, end) pairs. */
function piecesOf(code: string, from: number, to: number): [number, number][] {
  const pieces: [number, number][] = []
  let depth = 0
  let start = from
  for (let i = from; i < to; i++) {
    if (OPENERS.includes(code[i])) depth += 1
    else if (CLOSERS.includes(code[i])) depth -= 1
    else if (code[i] === ',' && depth === 0) {
      pieces.push([start, i])
      start = i + 1
    }
  }
  pieces.push([start, to])
  return pieces
}

/**
 * A statement as the scan compares it: quoted text emptied, names unquoted, lower case, and a
 * space left only between two words. 'INSERT  INTO "t" (data) VALUES ($1)' and
 * 'insert into t(data)values($1)' read the same, so neither case nor spacing nor quotes hide
 * a statement from the rules below.
 */
function sqlShape(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "'") {
      i += 1
      while (i < text.length && (text[i] !== "'" || text[i + 1] === "'")) i += text[i] === "'" ? 2 : 1
      out += "''"
    } else if (c !== '"') {
      out += c
    }
  }
  return out
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/ (?=[^\w$])|(?<=[^\w$]) /g, '')
}

/** The parameter numbers ($1 is 1) a piece of a statement names. */
const parametersIn = (sql: string) => [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]))

/** The statements a scan reads. Any other first word is reported, so a new kind is added here on purpose. */
const STATEMENT_KIND = /^(create table|create index|create unique index|select|insert into|update|delete from)\b/

type StorageScan = {
  /** Every rule that does not hold, in words. Empty when storage.ts follows all of them. */
  problems: string[]
  /** Every column that holds a document, as table.column, sorted. */
  documentColumns: string[]
  /** How many query calls were read. */
  calls: number
  /** The changes of a document column that hand over no parameter for it, as the scan reads them. */
  changesWithoutDocument: string[]
  /** The functions holding a statement that is not one literal, sorted. */
  assembledIn: string[]
}

/**
 * Read one copy of storage.ts and hold every query call in it to the rules. Nothing runs: the
 * text is read, so the same function can be handed a changed copy to show what it reports.
 * `assembled` names the functions allowed to hold a statement that is not one literal.
 */
function scanStorage(source: string, assembled: readonly string[]): StorageScan {
  const problems: string[] = []
  const { code, closed } = codeOnly(source)
  const lineOf = (at: number) => source.slice(0, at).split('\n').length
  const shown = (from: number, to: number) => source.slice(Math.max(0, from), to).trim().replace(/\s+/g, ' ').slice(0, 110)
  let depth = 0
  for (const c of code) depth += OPENERS.includes(c) ? 1 : CLOSERS.includes(c) ? -1 : 0
  if (!closed || depth !== 0) problems.push('the file does not read as code that closes, so nothing in it can be held to a rule')

  /** The text of one literal (a quoted string, or a template with no substitution), or null. */
  const literal = (from: number, to: number): string | null => {
    const shape = /^(['"`])\s*\1$/.exec(code.slice(from, to).trim())
    if (!shape) return null
    const text = source.slice(from, to).trim()
    return text.slice(1, -1)
  }
  /** The function a place in the file is in: the last one declared at the start of a line above it. */
  const functionAt = (at: number): { name: string; exported: boolean; open: number } | null => {
    let found: { name: string; exported: boolean; open: number } | null = null
    for (const m of code.slice(0, at).matchAll(/(?:^|\n)(export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/g)) {
      found = { name: m[2], exported: Boolean(m[1]), open: m.index + m[0].length - 1 }
    }
    return found
  }
  /**
   * Every text an identifier inside a template can hold, read from the source: a constant
   * declared once at the start of a line as one literal, or a parameter of the function the
   * call is in, whose callers are all in this file and each hand over one literal.
   */
  const textsOf = (name: string, at: number): string[] | string => {
    const constant = [...code.matchAll(new RegExp(`(?:^|\\n)const ${name}\\s*=`, 'g'))]
    if (constant.length === 1) {
      const from = constant[0].index + constant[0][0].length
      const text = literal(from, code.indexOf('\n', from))
      return text === null ? `${name} is not one literal` : [text]
    }
    const fn = functionAt(at)
    if (!fn) return `${name} is neither a constant of this file nor a parameter`
    const parameters = piecesOf(code, fn.open + 1, closerOf(code, fn.open)).map(([a, b]) => /^\s*(\w+)/.exec(code.slice(a, b))?.[1])
    const position = parameters.indexOf(name)
    if (position === -1) return `${name} is neither a constant of this file nor a parameter of ${fn.name}`
    if (fn.exported) return `${fn.name} is exported, so a caller outside this file can hand over any text as ${name}`
    const texts: string[] = []
    for (const m of code.matchAll(new RegExp(`\\b${fn.name}\\b(\\s*\\()?`, 'g'))) {
      const open = m.index + m[0].length - 1
      if (open === fn.open) continue
      if (!m[1]) return `${fn.name} is named without being called at line ${lineOf(m.index)}, so its callers cannot all be read`
      const handed = piecesOf(code, open + 1, closerOf(code, open))[position]
      const text = handed ? literal(handed[0], handed[1]) : null
      if (text === null) return `${fn.name} is handed ${name} as something other than one literal at line ${lineOf(m.index)}`
      texts.push(text)
    }
    return texts.length ? texts : `${fn.name} has no caller in this file`
  }

  // 1. The method is only ever called in place: never kept under another name.
  for (const m of code.matchAll(/\bquery\b/g)) {
    if (code[m.index - 1] !== '.' || !/^\s*\(/.test(code.slice(m.index + 5))) {
      problems.push(`line ${lineOf(m.index)}: a query method is named without being called in place: ${shown(m.index - 20, m.index + 40)}`)
    }
  }
  for (const m of source.matchAll(/\[\s*(['"`])query\1\s*\]/g)) problems.push(`line ${lineOf(m.index)}: a query method is reached by its name as text`)

  // 2. Every call: its statement is one literal, or the call is in a function on the named list.
  type Call = { line: number; texts: string[]; from: number; to: number; parameters: [number, number] | null }
  const calls: Call[] = []
  const assembledIn = new Set<string>()
  let longTexts = 0
  for (const m of code.matchAll(/\.query\s*\(/g)) {
    const open = m.index + m[0].length - 1
    const close = closerOf(code, open)
    const line = lineOf(open)
    if (close === -1) {
      problems.push(`line ${line}: a query call does not close`)
      continue
    }
    const pieces = piecesOf(code, open + 1, close).filter(([a, b]) => code.slice(a, b).trim() !== '')
    const first = pieces[0]
    if (!first) {
      problems.push(`line ${line}: a query call with no statement`)
      continue
    }
    const call: Call = { line, texts: [], from: open, to: close + 1, parameters: pieces[1] ?? null }
    const firstCode = code.slice(first[0], first[1])
    const long = /^\s*longQuery\s*\(/.exec(firstCode)
    const inner: [number, number] = long ? [first[0] + long[0].length, closerOf(code, first[0] + long[0].length - 1)] : first
    if (long) longTexts += 1
    const text = literal(inner[0], inner[1])
    if (text !== null && (!long || code.slice(inner[1] + 1, first[1]).trim() === '')) {
      call.texts.push(text)
    } else {
      const fn = functionAt(open)
      const template = /^\s*`/.test(firstCode) && code.slice(first[0], first[1]).trim().endsWith('`')
      if (long || !template || !fn || !assembled.includes(fn.name)) {
        problems.push(`line ${line}: a statement that is not one literal, in a function that is not on the named list: ${shown(first[0], first[1])}`)
        continue
      }
      assembledIn.add(fn.name)
      // The template, with every text each ${...} can hold put in its place.
      let variants = ['']
      const start = first[0] + firstCode.indexOf('`') + 1
      const end = first[0] + firstCode.lastIndexOf('`')
      let at = start
      let unread = false
      while (at < end) {
        const next = code.indexOf('${', at)
        const stop = next === -1 || next >= end ? end : next
        // Between two substitutions a template holds text and nothing else: anything left in
        // the code there means the argument is more than one template.
        if (code.slice(at, stop).trim() !== '') {
          problems.push(`line ${line}: a statement that is more than one template: ${shown(first[0], first[1])}`)
          unread = true
          break
        }
        variants = variants.map((v) => v + source.slice(at, stop))
        if (stop === end) break
        const closes = closerOf(code, next + 1)
        const name = code.slice(next + 2, closes).trim()
        const texts = /^\w+$/.test(name) ? textsOf(name, open) : `\${${name}} is more than a name`
        if (typeof texts === 'string') {
          problems.push(`line ${line}: a statement is assembled from text the scan cannot read: ${texts}`)
          unread = true
          break
        }
        variants = variants.flatMap((v) => texts.map((t) => v + t))
        at = closes + 1
      }
      if (unread) continue
      call.texts.push(...variants)
    }
    calls.push(call)
  }
  for (const name of assembled) {
    if (!assembledIn.has(name)) problems.push(`the named list holds ${name}, which has no assembled statement`)
  }
  const longUses = [...code.matchAll(/\blongQuery\b/g)].length
  if (longUses !== longTexts + 1) problems.push(`longQuery is named ${longUses} times: once where it is declared and ${longTexts} times around the text of a call, and somewhere else besides`)

  // 3. The statements themselves. First the tables and which of their columns hold a document.
  type Statement = { call: Call; shape: string; kind: string }
  const statements: Statement[] = []
  const columnsOf = new Map<string, { all: string[]; documents: string[] }>()
  for (const call of calls) {
    for (const text of call.texts) {
      const shape = sqlShape(text)
      const where = `line ${call.line}: ${shape.slice(0, 90)}`
      if (text.includes(BACKSLASH)) problems.push(`${where}: the text of a statement holds an escape, which can spell a word the scan does not see`)
      if (/;|--|\/\*/.test(shape)) problems.push(`${where}: more than one statement in one text, or a comment inside it`)
      if (/\$(?!\d)/.test(shape)) problems.push(`${where}: a $ that is not a numbered parameter`)
      const kind = STATEMENT_KIND.exec(shape)?.[1]
      if (!kind) {
        problems.push(`${where}: a kind of statement the scan does not read`)
        continue
      }
      statements.push({ call, shape, kind })
      if (kind !== 'create table') continue
      const made = /^create table (?:if not exists )?(?:\w+\.)?(\w+)\((.*)\)$/.exec(shape)
      if (!made) {
        problems.push(`${where}: a CREATE TABLE the scan cannot read`)
        continue
      }
      const columns = piecesOf(made[2], 0, made[2].length)
        .map(([a, b]) => made[2].slice(a, b).split(' '))
        .filter((words) => !['primary', 'unique', 'check', 'foreign', 'constraint', 'exclude', 'like'].includes(words[0]))
      const read = { all: columns.map((w) => w[0]), documents: columns.filter((w) => /^jsonb?\b/.test(w[1] ?? '')).map((w) => w[0]) }
      const before = columnsOf.get(made[1])
      if (before && before.all.join() + '|' + before.documents.join() !== read.all.join() + '|' + read.documents.join()) {
        problems.push(`${where}: ${made[1]} is created with other columns elsewhere in the file`)
      }
      columnsOf.set(made[1], read)
    }
  }

  // 4. Which parameters of a statement Postgres reads as a document, and what the call hands over for each.
  const changesWithoutDocument: string[] = []
  for (const { call, shape, kind } of statements) {
    const where = `line ${call.line}: ${shape.slice(0, 90)}`
    const documents = new Set<number>()
    for (const m of shape.matchAll(/\$(\d+)::jsonb?\b|cast\(\$(\d+) as jsonb?\b/g)) documents.add(Number(m[1] ?? m[2]))
    let table: string | null = null
    let assignments = ''
    if (kind === 'insert into') {
      const into = /^insert into (?:\w+\.)?(\w+)(?:\(([^()]*)\))? ?values(?=\()/.exec(shape)
      if (!into) {
        problems.push(`${where}: an INSERT the scan cannot read`)
        continue
      }
      table = into[1]
      const known = columnsOf.get(table)
      const columns = into[2] ? into[2].split(',') : (known?.all ?? [])
      let open = into[0].length
      for (;;) {
        const close = closerOf(shape, open)
        const values = piecesOf(shape, open + 1, close).map(([a, b]) => shape.slice(a, b))
        if (close === -1 || values.length !== columns.length) {
          problems.push(`${where}: an INSERT whose values do not line up with its columns`)
          break
        }
        columns.forEach((column, i) => {
          if (known?.documents.includes(column)) parametersIn(values[i]).forEach((n) => documents.add(n))
        })
        assignments = shape.slice(close + 1)
        if (!assignments.startsWith(',(')) break
        open = close + 2
      }
    } else if (kind === 'update') {
      const target = /^update (?:only )?(?:\w+\.)?(\w+) (?=set )/.exec(shape)
      if (!target) {
        problems.push(`${where}: an UPDATE the scan cannot read`)
        continue
      }
      table = target[1]
      assignments = shape.slice(target[0].length)
    }
    if (table !== null && !columnsOf.has(table)) {
      problems.push(`${where}: it writes ${table}, a table this file does not create, so its columns are not known`)
      continue
    }
    // What is assigned to a document column, in an UPDATE or after ON CONFLICT ... DO UPDATE.
    const set = /\bset /.exec(assignments)
    if (table !== null && set) {
      const rest = assignments.slice(set.index + set[0].length)
      let end = rest.length
      let nested = 0
      for (let i = 0; i < rest.length; i++) {
        if (OPENERS.includes(rest[i])) nested += 1
        else if (CLOSERS.includes(rest[i])) nested -= 1
        else if (nested === 0 && /^\b(?:where|returning)\b/.test(rest.slice(i)) && !/\w/.test(rest[i - 1] ?? '')) {
          end = i
          break
        }
      }
      for (const [a, b] of piecesOf(rest, 0, end)) {
        const assignment = rest.slice(a, b).trim()
        const column = assignment.slice(0, assignment.indexOf('=')).replace(/^\w+\./, '')
        if (!/^\w+$/.test(column)) problems.push(`${where}: an assignment the scan cannot read: ${assignment.slice(0, 60)}`)
        if (!columnsOf.get(table)?.documents.includes(column)) continue
        const handed = parametersIn(assignment.slice(assignment.indexOf('=') + 1))
        handed.forEach((n) => documents.add(n))
        if (handed.length === 0) changesWithoutDocument.push(`${table}: ${assignment}`)
      }
    }
    // A document column compared with a bare parameter: Postgres reads that parameter as a document too.
    for (const [name, columns] of columnsOf) {
      if (!new RegExp(`\\b${name}\\b`).test(shape)) continue
      for (const column of columns.documents) {
        const compared = new RegExp(`(?<![\\w.>])${column}(?:@>|<@|=|<>|!=|\\|\\|)\\$(\\d+)|\\$(\\d+)(?:@>|<@|=|<>|!=|\\|\\|)${column}\\b(?!->|#>)`, 'g')
        for (const m of shape.matchAll(compared)) documents.add(Number(m[1] ?? m[2]))
      }
    }

    const wholeCall = code.slice(call.from, call.to)
    const wraps = [...wholeCall.matchAll(/\bjsonbText\s*\(/g)].length
    if (wholeCall.includes('JSON.stringify(')) problems.push(`${where}: the call is handed JSON.stringify text`)
    if (wraps !== documents.size) {
      problems.push(`${where}: ${documents.size} of its parameters are read as a document and the call holds ${wraps} jsonbText calls`)
    }
    if (documents.size === 0) continue
    const span = call.parameters
    const list = span ? code.slice(span[0], span[1]) : ''
    const listOpen = span && /^\s*\[/.test(list) ? span[0] + list.indexOf('[') : -1
    const listClose = listOpen === -1 ? -1 : closerOf(code, listOpen)
    if (!span || listClose === -1 || code.slice(listClose + 1, span[1]).trim() !== '') {
      problems.push(`${where}: its parameters are not a list written in the call, so what is handed over as the document cannot be read`)
      continue
    }
    const elements = piecesOf(code, listOpen + 1, listClose).filter(([a, b]) => code.slice(a, b).trim() !== '')
    for (const n of documents) {
      const element = elements[n - 1]
      const elementCode = element ? code.slice(element[0], element[1]).trim() : ''
      if (!element || elements.slice(0, n).some(([a, b]) => code.slice(a, b).trim().startsWith('...'))) {
        problems.push(`${where}: parameter $${n} is read as a document and its place in the list cannot be read`)
      } else if (!/^jsonbText\s*\(/.test(elementCode) || closerOf(elementCode, elementCode.indexOf('(')) !== elementCode.length - 1) {
        problems.push(`${where}: parameter $${n} is read as a document and is handed ${shown(element[0], element[1])}, not a jsonbText call`)
      }
    }
  }

  // 5. JSON.stringify is left in two kinds of place. One is inside jsonbText itself. The other
  // is the text of a file write, the fallback when there is no database: a file takes any JSON
  // text, and reading it back gives exactly what was written, so nothing is replaced there.
  const start = source.indexOf('export function jsonbText(')
  const end = source.indexOf('\n}\n', start)
  if (start === -1 || end <= start) problems.push('jsonbText is not declared where the scan looks for it')
  const uses = [...source.matchAll(/JSON\.stringify\(/g)].map((m) => m.index)
  if (uses.filter((i) => i > start && i < end).length !== 1) problems.push('jsonbText does not call JSON.stringify exactly once')
  for (const i of uses.filter((u) => u < start || u > end)) {
    const lineStart = source.lastIndexOf('\n', i) + 1
    if (!/\bwriteFileSync\(\w+, $/.test(source.slice(lineStart, i))) {
      problems.push(`line ${lineOf(i)}: a JSON.stringify outside jsonbText that is not the text of a file write: ${shown(lineStart, source.indexOf('\n', i))}`)
    }
  }

  const documentColumns = [...columnsOf].flatMap(([name, columns]) => columns.documents.map((column) => `${name}.${column}`)).sort()
  return { problems, documentColumns, calls: calls.length, changesWithoutDocument, assembledIn: [...assembledIn].sort() }
}

/**
 * The statements that are not one literal, by the function each is in, with the reason its
 * text is still fixed. The scan does not take the reason on trust: it reads what each ${...}
 * can hold from this same file and holds every resulting statement to the rules of a literal.
 */
const ASSEMBLED_STATEMENTS: Record<string, string> = {
  updateX402Rows:
    'One UPDATE serves three callers. Its WHERE is the shared row match (SAME_TX, one literal constant) and a guard that each caller hands over as one literal; the function is not exported, so the scan reads all three.',
  releaseX402SettlementClaim: 'Its WHERE begins with the same shared row match (SAME_TX); the rest of the statement is written in place.',
}
const ASSEMBLED_IN = Object.keys(ASSEMBLED_STATEMENTS)

test('every statement in storage.ts that writes a jsonb table carries jsonbText text, and none is handed JSON.stringify text (read from source)', () => {
  // This test reads the source of storage.ts; it runs nothing. Each store's behavior is the
  // same by construction: jsonbText returns the text JSON.stringify returns whenever there is
  // nothing to replace (pinned above), so the rule is held here once, for every write.
  //
  // What the scan holds, for every call of a query method in the file:
  //  - the statement is one literal (a quoted string or a template with no substitution, bare
  //    or inside longQuery), or the call is in a function ASSEMBLED_STATEMENTS names;
  //  - the statement is read whatever its case, spacing, schema or quoting, and is one of the
  //    kinds the scan knows;
  //  - every parameter Postgres reads as a document (the value of a json or jsonb column of
  //    any name in an INSERT, what is assigned to one, a ::jsonb cast, a bare comparison with
  //    one) is handed a jsonbText call, in that parameter's place in a list written in the
  //    call, and the call holds as many jsonbText calls as it has such parameters.
  const scan = scanStorage(readFileSync(STORAGE_SOURCE, 'utf8'), ASSEMBLED_IN)
  assert.deepEqual(scan.problems, [])

  // The columns that hold a document, taken from the statements that create the tables. A new
  // one is added here on purpose.
  assert.deepEqual(scan.documentColumns, [
    'algorand_settlements.data',
    'app_state.data',
    'arc_admitted_vaults.data',
    'celo_settlements.data',
    'gateway_settlements.data',
    'passkey_budgets.data',
    'stellar_settlements.data',
    'vtp_flows.data',
    'x402_settlements.data',
  ])
  // The one statement that changes a jsonb row and carries no document: it takes a key out
  // (the claim on a settlement's call), so there is no text of ours in it to hold to the rule.
  assert.deepEqual(scan.changesWithoutDocument, ["x402_settlements: data=data-''"])
  assert.deepEqual(scan.assembledIn, [...ASSEMBLED_IN].sort())
  for (const [name, reason] of Object.entries(ASSEMBLED_STATEMENTS)) assert.ok(reason.length > 40, `${name} is on the list without a reason`)
  assert.ok(scan.calls >= 60, `the scan read ${scan.calls} query calls; storage.ts held 60 when this was written`)
})

test('the scan reports a write that hands a document over without jsonbText, in each form a reader of the source can see', () => {
  // Each row changes a copy of the source held in memory and names what the scan must say. The
  // file itself is never written. The first fourteen are the forms a reviewer added by hand.
  const source = readFileSync(STORAGE_SOURCE, 'utf8')
  const INSERT = "      await p.query('INSERT INTO gateway_settlements (data) VALUES ($1)', [jsonbText(rec)])"
  const STATE = "['platform', jsonbText(data)]"
  const GUARD = `"data->>'outcome' = 'ambiguous'"`
  for (const anchor of [INSERT, STATE, GUARD]) assert.equal(source.split(anchor).length, 2, `storage.ts no longer holds exactly one: ${anchor}`)
  const after = (lines: string) => source.replace(INSERT, `${INSERT}\n${lines}`)
  const raw = (statement: string, parameters = '[rec]') => after(`      await p.query(${statement}, ${parameters})`)
  const EXTRA = "      await p.query('CREATE TABLE IF NOT EXISTS extra_log (id bigserial PRIMARY KEY, data jsonb NOT NULL, meta jsonb)')\n"
  const notJsonbText = /read as a document and is handed .*, not a jsonbText call/
  const notOneLiteral = /a statement that is not one literal, in a function that is not on the named list/

  const forms: [string, string, RegExp][] = [
    ['JSON.stringify inside the call', raw("'INSERT INTO gateway_settlements (data) VALUES ($1)'", '[JSON.stringify(rec)]'), /the call is handed JSON.stringify text/],
    ['JSON.stringify text in a variable', after("      const text = JSON.stringify(rec)\n      await p.query('INSERT INTO gateway_settlements (data) VALUES ($1)', [text])"), notJsonbText],
    ['the object itself', raw("'INSERT INTO gateway_settlements (data) VALUES ($1)'"), notJsonbText],
    ['a new table with a jsonb column named data', after(`${EXTRA}      await p.query('INSERT INTO extra_log (data) VALUES ($1)', [rec])`), notJsonbText],
    ['a template with no substitution', raw('`INSERT INTO gateway_settlements (data) VALUES ($1)`'), notJsonbText],
    ['a query object', after("      await p.query({ text: 'INSERT INTO gateway_settlements (data) VALUES ($1)', values: [jsonbText(rec)] })"), notOneLiteral],
    ['the statement held in a variable', after("      const sql = 'INSERT INTO gateway_settlements (data) VALUES ($1)'\n      await p.query(sql, [jsonbText(rec)])"), notOneLiteral],
    ['a function around the call', after("      const run = (text: string, values: unknown[]) => p.query(text, values)\n      await run('INSERT INTO gateway_settlements (data) VALUES ($1)', [rec])"), notOneLiteral],
    ['lower-case keywords', raw("'insert into gateway_settlements (data) values ($1)'"), notJsonbText],
    ['two spaces after INTO', raw("'INSERT INTO  gateway_settlements (data) VALUES ($1)'"), notJsonbText],
    ['a table named with its schema', raw("'INSERT INTO public.gateway_settlements (data) VALUES ($1)'"), notJsonbText],
    ['a quoted table name', raw(`'INSERT INTO "gateway_settlements" ("data") VALUES ($1)'`), notJsonbText],
    [
      'a jsonb column that is not named data',
      after("      await p.query('CREATE TABLE IF NOT EXISTS other_log (id bigserial PRIMARY KEY, doc jsonb NOT NULL)')\n      await p.query('INSERT INTO other_log (doc) VALUES ($1)', [rec])"),
      notJsonbText,
    ],
    ['two documents, one of them without jsonbText', after(`${EXTRA}      await p.query('INSERT INTO extra_log (data, meta) VALUES ($1, $2)', [jsonbText(rec), rec])`), notJsonbText],
    // The state upsert, which goes through longQuery.
    ['the state upsert handed the state itself', source.replace(STATE, "['platform', data]"), notJsonbText],
    ['the state upsert handed JSON.stringify text', source.replace(STATE, "['platform', JSON.stringify(data)]"), /the call is handed JSON.stringify text/],
    ['longQuery around a variable', after("      const text = 'INSERT INTO gateway_settlements (data) VALUES ($1)'\n      await p.query(longQuery(text), [jsonbText(rec)])"), notOneLiteral],
    // The parameters.
    ['the parameters held in a variable', after("      const values = [rec]\n      await p.query('INSERT INTO gateway_settlements (data) VALUES ($1)', values)"), /its parameters are not a list written in the call/],
    ['a spread before the document', raw("'UPDATE gateway_settlements SET data = data || $2::jsonb WHERE id = $1'", '[...ids, rec]'), /its place in the list cannot be read/],
    ['jsonbText around the other parameter', raw(`"UPDATE gateway_settlements SET data = data || $2::jsonb WHERE data->>'authNonce' = $1"`, '[jsonbText(nonce), rec]'), notJsonbText],
    ['a second document in one assignment', raw("'UPDATE gateway_settlements SET data = data || $1::jsonb || $2 WHERE id = $3'", '[jsonbText(rec), rec, id]'), notJsonbText],
    ['a document compared in a WHERE', raw("'SELECT id FROM gateway_settlements WHERE data @> $1'"), notJsonbText],
    ['a document cast in a read', raw("'SELECT $1::jsonb AS doc'"), notJsonbText],
    ['a document for a column no list names', raw("'INSERT INTO gateway_settlements VALUES (DEFAULT, $1)'"), notJsonbText],
    ['a second row of values', raw("'INSERT INTO gateway_settlements (data) VALUES ($1), ($2)'", '[jsonbText(rec), rec]'), notJsonbText],
    ['ON CONFLICT ... DO UPDATE', raw("'INSERT INTO vtp_flows (flow_id, data) VALUES ($1, $2) ON CONFLICT (flow_id) DO UPDATE SET data = $3'", '[id, jsonbText(rec), rec]'), notJsonbText],
    // Statements the scan refuses to read rather than guess at.
    ['a statement of another kind', raw("'WITH moved AS (DELETE FROM gateway_settlements RETURNING data) INSERT INTO gateway_settlements (data) SELECT data FROM moved'", '[]'), /a kind of statement the scan does not read/],
    ['an INSERT from a SELECT', raw("'INSERT INTO gateway_settlements (data) SELECT $1'"), /an INSERT the scan cannot read/],
    ['two statements in one text', raw("'DELETE FROM spent_payments; INSERT INTO gateway_settlements (data) VALUES ($1)'"), /more than one statement in one text/],
    ['an escape inside the text', raw(`'INS${BACKSLASH}u0045RT INTO gateway_settlements (data) VALUES ($1)'`), /the text of a statement holds an escape/],
    ['a table this file does not create', raw("'INSERT INTO elsewhere (data) VALUES ($1)'"), /a table this file does not create/],
    // The method and the helpers under another name.
    ['the method kept under another name', after('      const send = p.query.bind(p)\n      await send("INSERT INTO gateway_settlements (data) VALUES ($1)", [rec])'), /a query method is named without being called in place/],
    ['the method reached by its name as text', after("      await p['query']('INSERT INTO gateway_settlements (data) VALUES ($1)', [rec])"), /a query method is reached by its name as text/],
    ['an assembled statement outside the named list', raw('`INSERT INTO ${TABLE} (data) VALUES ($1)`', '[jsonbText(rec)]'), notOneLiteral],
    // The named list is held to the rules too: what each ${...} can hold is read from the file.
    ['a guard that is not one literal', source.replace(GUARD, 'guardFor(resolution)'), /updateX402Rows is handed guardSql as something other than one literal/],
    ['a guard that holds a document of its own', source.replace(GUARD, '"data @> $3::jsonb"'), /parameter \$3 is read as a document and its place in the list cannot be read/],
    ['a name on the list with no assembled statement', source.replace('${SAME_TX} AND ${guardSql}', "lower(data->>'tx') = $1"), /the named list holds updateX402Rows, which has no assembled statement/],
  ]
  for (const [name, changed, expected] of forms) {
    assert.notEqual(changed, source, `${name}: the change did not apply`)
    const { problems } = scanStorage(changed, ASSEMBLED_IN)
    assert.ok(problems.some((p) => expected.test(p)), `${name}: the scan reported ${JSON.stringify(problems)}`)
  }
  // A statement written in another case, spacing and quoting with jsonbText in place is fine:
  // the scan reads it, and reports nothing.
  assert.deepEqual(scanStorage(raw(`'insert  into "public"."gateway_settlements" ( "data" ) values ( $1 )'`, '[jsonbText(rec)]'), ASSEMBLED_IN).problems, [])
})

test('no other source file under mcp/src calls a query method or names the pool, so the scan above reads every statement', () => {
  // The scan reads storage.ts. A statement sent from another file would be out of its sight,
  // so this holds the other half: the pool and its query method stay in storage.ts. The text
  // of each file is read as it is, comments included, so a match is always shown, never missed.
  const root = fileURLToPath(new URL('../src/', import.meta.url))
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  assert.ok(files.length > 50 && files.includes('storage.ts'), 'the walk found the source tree')
  for (const file of files) {
    if (file === 'storage.ts') continue
    const text = readFileSync(root + file, 'utf8')
    assert.ok(!/\.query\s*(?:\?\.)?\s*\(/.test(text), `${file} calls a query method: move the statement into storage.ts`)
    assert.ok(!/\bgetPool\b/.test(text), `${file} names getPool: the pool is handed to nothing outside storage.ts`)
  }
})
