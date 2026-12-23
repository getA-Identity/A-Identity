/**
 * The Baret pre-sign check in front of every Stellar transaction the bridge sends (baret.ts): what
 * Baret is asked, that it reads each transaction before it is signed and that the same
 * transaction goes out, that a refusal or no usable answer stops the send with nothing reaching
 * Horizon, that a transaction other than the one meant is refused before Baret is asked, and
 * that the only way past Baret is a missing key, said in one line.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as algosdk from 'algosdk'
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder, type xdr } from '@stellar/stellar-base'
import { analyzeWithBaret, baretConfig, baretPolicy, BaretRefused, baretRetryable, baretStatusLine, BaretUnavailable, checkStellarSend, preSignCheck, StellarSendMismatch, type BaretConfig, type StellarSend } from './baret.js'
import { loadState, runBack, runIn, type Ctx } from './bridge.js'
import { buildXlmPayment } from './stellar.js'
import { ALGOD, BARET, HORIZON, world } from './world.fixture.js'

/** A placeholder. No real Baret key is ever written into a test. */
const KEY = 'baret_test_placeholder_not_a_key'
const ON: BaretConfig = { apiKey: KEY, url: BARET }
const OFF_LINE = 'Baret pre-sign check is off: BARET_API_KEY is not set, so this transaction goes out without it.'
const PAY_POLICY = { blockAccountMerge: true, blockSignerChanges: true, blockMasterKeyRemoval: true, blockSetOptions: true }
const MERGE_POLICY = { blockAccountMerge: false, blockSignerChanges: true, blockMasterKeyRemoval: true, blockSetOptions: true }

function setup(baret: BaretConfig = ON) {
  const dir = mkdtempSync(join(tmpdir(), 'aid-baret-'))
  const a = algosdk.generateAccount()
  const s = Keypair.random()
  const lines: string[] = []
  const w = world()
  const ctx: Ctx = {
    algorand: { version: 1, network: 'algorand-mainnet', address: a.addr.toString(), mnemonic: algosdk.secretKeyToMnemonic(a.sk), createdAt: '', purpose: '' },
    stellar: { version: 1, network: 'stellar-pubnet', address: s.publicKey(), secret: s.secret(), createdAt: '', purpose: '' },
    statePath: join(dir, 'state.json'),
    algod: ALGOD,
    horizon: HORIZON,
    fetchImpl: w.fetchImpl,
    out: (l) => lines.push(l),
    now: () => 0,
    sleep: async () => {},
    baret,
  }
  return { ctx, w, lines }
}

type Decoded = { hash(): Buffer; signatures: xdr.DecoratedSignature[]; operations: { type: string; destination?: string }[] }
const decode = (env: string) => TransactionBuilder.fromXDR(env, Networks.PUBLIC) as unknown as Decoded
const hashOf = (env: string) => decode(env).hash().toString('hex')

test('a safe verdict: Baret reads each payment before it is signed, then that same transaction goes out', async () => {
  const { ctx, w, lines } = setup()
  w.xlm.set(ctx.stellar.address, 60)
  assert.equal(await runIn(ctx), true)

  assert.equal(w.submitted.length, 2, 'the XLM into the ALGO shift, then into the USDC shift')
  assert.deepEqual(w.order, ['baret', 'horizon', 'baret', 'horizon'], 'Baret answers before each transaction is sent')
  for (const [i, call] of w.baret.calls.entries()) {
    assert.equal(call.url, `${BARET}/v1/analyze`)
    assert.equal(call.redirect, 'error', 'no other host can answer for Baret through a redirect')
    assert.equal(call.headers.get('authorization'), `Bearer ${KEY}`)
    assert.equal(call.headers.get('content-type'), 'application/json')
    assert.deepEqual(Object.keys(call.body).sort(), ['integratorRequestId', 'network', 'policy', 'transactionXdr', 'userWallet'])
    assert.equal(call.body.network, 'pubnet')
    assert.equal(call.body.userWallet, ctx.stellar.address, 'the one-time wallet is the wallet at risk')
    assert.equal(call.body.integratorRequestId, 'a-identity-trust-mcp:buy')
    assert.deepEqual(call.body.policy, PAY_POLICY)
    const asked = String(call.body.transactionXdr)
    assert.equal(decode(asked).signatures.length, 0, 'Baret gets the transaction before it is signed')
    assert.equal(decode(w.submitted[i]).signatures.length, 1, 'Horizon gets it signed')
    assert.equal(hashOf(asked), hashOf(w.submitted[i]), 'and it is the same transaction')
  }
  assert.equal(lines.filter((l) => l === 'Baret pre-sign check: safe to send.').length, 2)
  assert.ok(!lines.includes(OFF_LINE))
  assert.ok(!lines.join('\n').includes(KEY), 'the key is never printed')
})

test('an unsafe verdict: nothing reaches Horizon, the error names the reasons and the codes, and a later run starts afresh', async () => {
  const { ctx, w } = setup()
  w.baret.answer = {
    status: 200,
    body: {
      safe: false,
      reasons: ['The transaction would fail'],
      riskFindings: [
        { code: 'SIMULATION_FAILED', severity: 'high', message: 'op_underfunded' },
        { code: 'EXCESSIVE_BASE_FEE', severity: 'medium', message: 'fee' },
      ],
      meta: { network: 'pubnet' },
    },
  }
  w.xlm.set(ctx.stellar.address, 60)
  await assert.rejects(
    () => runIn(ctx),
    (e: unknown) => {
      assert.ok(e instanceof BaretRefused)
      assert.deepEqual(e.codes, ['SIMULATION_FAILED', 'EXCESSIVE_BASE_FEE'])
      assert.deepEqual(e.reasons, ['The transaction would fail'])
      assert.equal(e.message, 'Baret refused this transaction, so it was not sent: The transaction would fail. Finding codes: SIMULATION_FAILED, EXCESSIVE_BASE_FEE.')
      return true
    },
  )
  assert.equal(w.submitted.length, 0, 'nothing reached Horizon')
  const st = loadState(ctx.statePath)
  assert.ok(st.fundIn.algo, 'the exchange was set up')
  assert.equal(st.fundIn.algo!.tx, undefined, 'but no transaction was recorded as sent')

  w.baret.answer = { status: 200, body: { safe: true, reasons: [], riskFindings: [] } }
  assert.equal(await runIn(ctx), true, 'once Baret says safe, the next run sends')
  assert.equal(w.submitted.length, 2)
})

test('a transaction Baret could not judge is refused too, and the message says which it was', async () => {
  const { ctx, w } = setup()
  w.baret.answer = { status: 200, body: { safe: false, reasons: ['Not enough data to judge'], riskFindings: [{ code: 'LOW_CONFIDENCE_INCOMPLETE_DATA', severity: 'high', message: 'x' }] } }
  w.xlm.set(ctx.stellar.address, 60)
  await assert.rejects(
    () => runIn(ctx),
    (e: unknown) =>
      e instanceof BaretRefused &&
      e.message === 'Baret could not judge this transaction, so it was not sent: Not enough data to judge. Finding codes: LOW_CONFIDENCE_INCOMPLETE_DATA. Run the same command again later.',
  )
  assert.equal(w.submitted.length, 0)
})

type Fault = { name: string; set: (w: ReturnType<typeof world>) => void; why: RegExp; advice?: RegExp }
const faults: Fault[] = [
  { name: 'is down', set: (w) => void (w.baret.down = true), why: /\(the request failed: fetch failed\)/ },
  { name: 'answers 500', set: (w) => void (w.baret.answer = { status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'boom' } } }), why: /\(Baret answered HTTP 500 INTERNAL_ERROR\)/ },
  { name: 'answers 502', set: (w) => void (w.baret.answer = { status: 502, body: { error: { code: 'RPC_ERROR', message: 'horizon' } } }), why: /\(Baret answered HTTP 502 RPC_ERROR\)/ },
  {
    name: 'refuses the key',
    set: (w) => void (w.baret.answer = { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'bad key' } } }),
    why: /\(Baret did not accept the key in BARET_API_KEY \(HTTP 401\)\), so nothing was sent\. Make a new key with the command in the trust-mcp README/,
    advice: /Or unset BARET_API_KEY to send without the Baret check\.$/,
  },
  {
    name: 'is a server for another network',
    set: (w) => void (w.baret.answer = { status: 400, body: { error: { code: 'WRONG_NETWORK', message: 'testnet', details: { serverNetwork: 'testnet' } } } }),
    why: /\(the Baret server at BARET_API_URL is not a Stellar mainnet server \(HTTP 400 WRONG_NETWORK\)\)/,
    advice: /Point BARET_API_URL at Baret's mainnet server, or unset it\.$/,
  },
  {
    name: 'rate limits the key',
    set: (w) => void (w.baret.answer = { status: 429, body: { error: { code: 'RATE_LIMITED', message: 'slow down', details: { retryAfterSeconds: 12 } } } }),
    why: /\(Baret is limiting requests from this key for 12 s \(HTTP 429\)\)/,
  },
  { name: 'answers with no verdict', set: (w) => void (w.baret.answer = { status: 200, body: { reasons: ['?'] } }), why: /\(its answer had no verdict\)/ },
  { name: 'answers safe as a string', set: (w) => void (w.baret.answer = { status: 200, body: { safe: 'false' } }), why: /\(its answer had no verdict\)/ },
  { name: 'answers 201', set: (w) => void (w.baret.answer = { status: 201, body: { safe: true } }), why: /\(Baret answered HTTP 201\)/ },
  {
    name: 'answers 413',
    set: (w) => void (w.baret.answer = { status: 413, body: { error: { code: 'PAYLOAD_TOO_LARGE', message: 'big' } } }),
    why: /\(Baret answered HTTP 413 PAYLOAD_TOO_LARGE\)/,
    advice: /Running it again will not help: check BARET_API_KEY and BARET_API_URL, or unset BARET_API_KEY to send without the Baret check\.$/,
  },
  {
    name: 'puts control characters and a long text in its answer',
    set: (w) => void (w.baret.answer = { status: 500, body: { error: { code: 'BAD\u001b[2Kcode', message: 'x' } } }),
    why: /\(Baret answered HTTP 500\)/,
  },
  { name: 'answers with a list', set: (w) => void (w.baret.answer = { status: 200, body: [{ safe: true }] }), why: /\(its answer was not a JSON object\)/ },
  { name: 'answers for testnet', set: (w) => void (w.baret.answer = { status: 200, body: { safe: true, meta: { network: 'testnet' } } }), why: /\(it answered for testnet, not for mainnet\)/ },
]

for (const f of faults) {
  test(`Baret ${f.name}: fail closed, nothing reaches Horizon`, async () => {
    const { ctx, w, lines } = setup()
    f.set(w)
    w.xlm.set(ctx.stellar.address, 60)
    await assert.rejects(
      () => runIn(ctx),
      (e: unknown) => {
        assert.ok(e instanceof BaretUnavailable, String(e))
        assert.match(e.message, /^The Baret pre-sign check could not be completed \(/)
        assert.match(e.message, f.why)
        assert.match(e.message, f.advice ?? /so nothing was sent\. Run the same command again to retry\.$/)
        assert.ok(!e.message.includes(KEY), 'the key is never in a message')
        return true
      },
    )
    assert.equal(w.submitted.length, 0, 'nothing reached Horizon')
    assert.equal(w.baret.calls.length, 1)
    assert.equal(loadState(ctx.statePath).fundIn.algo!.tx, undefined)
    assert.ok(!lines.join('\n').includes(KEY))
  })
}

test('no answer within the time limit, before the headers or in the middle of the body: fail closed', async () => {
  for (const stall of ['hang', 'hangBody'] as const) {
    const { ctx, w } = setup({ ...ON, timeoutMs: 25 })
    w.baret[stall] = true
    w.xlm.set(ctx.stellar.address, 60)
    await assert.rejects(() => runIn(ctx), /could not be completed \(no answer within 25 ms\), so nothing was sent/, stall)
    assert.equal(w.submitted.length, 0)
  }
})

test('the key never travels in the clear, never through a line break into a message, and an odd URL is refused', async () => {
  const cases: [BaretConfig, RegExp][] = [
    [{ apiKey: 'baret_PART1\nPART2', url: BARET }, /BARET_API_KEY holds a character a key cannot have, such as a space or a line break\), so nothing was sent\. Set BARET_API_KEY again, on one line, or unset it\.$/],
    [{ apiKey: KEY, url: 'http://baret.test' }, /BARET_API_URL does not start with https:\/\/, and the key must not travel in the clear\), so nothing was sent\. Fix BARET_API_URL, or unset it\.$/],
    [{ apiKey: KEY, url: 'not a url' }, /BARET_API_URL is not a web address\)/],
  ]
  for (const [baret, why] of cases) {
    const { ctx, w, lines } = setup(baret)
    w.xlm.set(ctx.stellar.address, 60)
    await assert.rejects(
      () => runIn(ctx),
      (e: unknown) => e instanceof BaretUnavailable && why.test(e.message) && !/PART1|PART2/.test(e.message) && !e.retryable,
    )
    assert.equal(w.baret.calls.length, 0, 'nothing was asked of anyone')
    assert.equal(w.submitted.length, 0)
    assert.ok(!/PART1|PART2/.test(lines.join('\n')))
  }
})

test('no key: Baret is not asked, one line per transaction says the check is off, and the payments go out', async () => {
  const { ctx, w, lines } = setup({})
  w.xlm.set(ctx.stellar.address, 60)
  assert.equal(await runIn(ctx), true)
  assert.equal(w.baret.calls.length, 0, 'Baret is not asked')
  assert.equal(w.submitted.length, 2)
  assert.equal(lines.filter((l) => l === OFF_LINE).length, 2)
})

test('the refund: Baret sees the merge into the address the user gave, with merges allowed', async () => {
  const { ctx, w, lines } = setup()
  w.xlm.set(ctx.stellar.address, 20)
  const home = Keypair.random().publicKey()
  w.xlm.set(home, 5)
  assert.equal(await runBack({ ...ctx, algorand: null }, home), true)

  assert.equal(w.baret.calls.length, 1)
  const call = w.baret.calls[0]
  assert.equal(call.body.integratorRequestId, 'a-identity-trust-mcp:refund')
  assert.equal(call.body.userWallet, ctx.stellar.address)
  assert.deepEqual(call.body.policy, MERGE_POLICY)
  const asked = String(call.body.transactionXdr)
  assert.deepEqual(decode(asked).operations.map((o) => [o.type, o.destination]), [['accountMerge', home]])
  assert.equal(decode(asked).signatures.length, 0, 'Baret gets the merge before it is signed')
  assert.equal(decode(w.submitted[0]).signatures.length, 1, 'Horizon gets it signed')
  assert.equal(hashOf(asked), hashOf(w.submitted[0]))
  assert.deepEqual(w.order, ['baret', 'horizon'])
  assert.ok(!w.xlm.has(ctx.stellar.address), 'the one-time wallet was merged away')
  assert.ok(lines.includes('Baret pre-sign check: safe to send.'))
})

test('a refund whose merge Baret refuses: the merge waits, nothing is sent or recorded, and the refund is not done', async () => {
  const { ctx, w, lines } = setup()
  w.baret.answer = { status: 200, body: { safe: false, reasons: ['The transaction would fail'], riskFindings: [{ code: 'SIMULATION_FAILED', severity: 'high', message: 'x' }] } }
  w.xlm.set(ctx.stellar.address, 20)
  const home = Keypair.random().publicKey()
  w.xlm.set(home, 5)
  assert.equal(await runBack({ ...ctx, algorand: null }, home), false)
  assert.equal(w.submitted.length, 0)
  assert.ok(w.xlm.has(ctx.stellar.address), 'the XLM is still in the one-time wallet')
  const back = loadState(ctx.statePath).back
  assert.equal(back?.merge?.hash, undefined)
  assert.notEqual(back?.done, true)
  assert.ok(lines.some((l) => /^The Stellar wallet's 20 XLM stays in it for now\. Baret refused this transaction/.test(l)))

  w.baret.answer = { status: 200, body: { safe: true, reasons: [], riskFindings: [] } }
  assert.equal(await runBack({ ...ctx, algorand: null }, home), true, 'the next run sends it once Baret says safe')
  assert.equal(w.submitted.length, 1)
})

test('Baret down during a refund: the USDC and the ALGO still go home, the merge waits for the next run', async () => {
  const { ctx, w, lines } = setup({})
  w.xlm.set(ctx.stellar.address, 60)
  assert.equal(await runIn(ctx), true, 'funded without the check')
  const home = Keypair.random().publicKey()
  w.xlm.set(home, 5)
  ctx.baret = ON
  w.baret.down = true
  const before = w.sends.length
  assert.equal(await runBack(ctx, home), false, 'not done while the merge waits')
  const after = w.sends.slice(before).map((s) => s.split(':')[0])
  assert.ok(after.includes('usdc') && after.includes('algo'), `the Algorand side went: ${after.join(', ')}`)
  assert.ok(!after.includes('merge'), 'the merge did not')
  assert.ok(w.xlm.has(ctx.stellar.address))
  assert.ok(lines.some((l) => /stays in it for now\. The Baret pre-sign check could not be completed \(the request failed: fetch failed\)/.test(l)))

  w.baret.down = false
  assert.equal(await runBack(ctx, home), true, 'the next run merges and finishes')
  assert.ok(!w.xlm.has(ctx.stellar.address), 'the Stellar wallet was merged away')
  assert.equal(loadState(ctx.statePath).back?.done, true)
})

test('a merge into any address but the one given for the refund is refused before Baret is asked, key or no key', async () => {
  const { ctx, w, lines } = setup()
  const given = Keypair.random().publicKey()
  const elsewhere = Keypair.random().publicKey()
  const { unsignedXdr } = buildXlmPayment(ctx.stellar, '100', { kind: 'merge', to: elsewhere })
  for (const baret of [ON, {}]) {
    await assert.rejects(
      () => preSignCheck(unsignedXdr, { kind: 'merge', from: ctx.stellar.address, to: given }, { baret, fetchImpl: w.fetchImpl, out: (l) => lines.push(l) }),
      (e: unknown) => e instanceof StellarSendMismatch && e.code === 'DESTINATION' && e.message.includes(given) && e.message.includes(elsewhere),
    )
  }
  assert.equal(w.baret.calls.length, 0, 'Baret was never asked')
  assert.ok(!lines.includes(OFF_LINE), 'nothing goes out, so nothing says it went out unchecked')
})

test('a payment that is not exactly the one recorded is refused before Baret is asked', () => {
  const from = Keypair.random().publicKey()
  const deposit = Keypair.random().publicKey()
  const want: StellarSend = { kind: 'pay', from, to: deposit, amountXlm: '12.5000000', memo: '4242' }
  const build = (ops: xdr.Operation[], source = from, o: { memo?: Memo; fee?: string; timeout?: number } = {}) => {
    const b = new TransactionBuilder(new Account(source, '100'), { fee: o.fee ?? '1000', networkPassphrase: Networks.PUBLIC })
    for (const op of ops) b.addOperation(op)
    return b.addMemo(o.memo ?? Memo.id('4242')).setTimeout(o.timeout ?? 300).build()
  }
  const pay = (to = deposit, amount = '12.5') => Operation.payment({ destination: to, asset: Asset.native(), amount })

  checkStellarSend(build([pay()]).toXDR(), want)

  const cases: [string, string][] = [
    [build([pay(), Operation.setOptions({ masterWeight: 0 })]).toXDR(), 'OPERATION_COUNT'],
    [build([Operation.setOptions({ signer: { ed25519PublicKey: Keypair.random().publicKey(), weight: 1 } })]).toXDR(), 'OPERATION_TYPE'],
    [build([Operation.accountMerge({ destination: deposit })]).toXDR(), 'OPERATION_TYPE'],
    [build([pay(Keypair.random().publicKey())]).toXDR(), 'DESTINATION'],
    [build([pay(deposit, '12.6')]).toXDR(), 'AMOUNT'],
    [build([Operation.payment({ destination: deposit, asset: new Asset('USDC', Keypair.random().publicKey()), amount: '12.5' })]).toXDR(), 'ASSET'],
    [build([Operation.payment({ destination: deposit, asset: Asset.native(), amount: '12.5', source: Keypair.random().publicKey() })]).toXDR(), 'OPERATION_SOURCE'],
    [build([pay()], Keypair.random().publicKey()).toXDR(), 'SOURCE'],
    [build([pay()], from, { memo: Memo.none() }).toXDR(), 'MEMO'],
    [build([pay()], from, { memo: Memo.id('4243') }).toXDR(), 'MEMO'],
    [build([pay()], from, { memo: Memo.text('4242') }).toXDR(), 'MEMO'],
    [build([pay()], from, { fee: '4294967295' }).toXDR(), 'FEE'],
    [build([pay()], from, { timeout: 0 }).toXDR(), 'TIME_LIMIT'],
    [build([pay()], from, { timeout: 3600 }).toXDR(), 'TIME_LIMIT'],
    [TransactionBuilder.buildFeeBumpTransaction(Keypair.random(), '2000', build([pay()]), Networks.PUBLIC).toXDR(), 'FEE_BUMP'],
    ['not a transaction', 'UNREADABLE'],
  ]
  for (const [env, code] of cases) {
    assert.throws(() => checkStellarSend(env, want), (e: unknown) => e instanceof StellarSendMismatch && e.code === code, code)
  }

  // The refund: one merge into the address given, from the one-time wallet, and nothing else.
  const home = Keypair.random().publicKey()
  const merge: StellarSend = { kind: 'merge', from, to: home }
  checkStellarSend(build([Operation.accountMerge({ destination: home })]).toXDR(), merge)
  const mergeCases: [string, string][] = [
    [build([Operation.payment({ destination: home, asset: Asset.native(), amount: '1' })]).toXDR(), 'OPERATION_TYPE'],
    [build([Operation.accountMerge({ destination: home }), Operation.setOptions({ masterWeight: 0 })]).toXDR(), 'OPERATION_COUNT'],
    [build([Operation.accountMerge({ destination: home })], Keypair.random().publicKey()).toXDR(), 'SOURCE'],
    [build([Operation.accountMerge({ destination: Keypair.random().publicKey() })]).toXDR(), 'DESTINATION'],
  ]
  for (const [env, code] of mergeCases) {
    assert.throws(() => checkStellarSend(env, merge), (e: unknown) => e instanceof StellarSendMismatch && e.code === code, `merge ${code}`)
  }
})

test('the default server and a URL with a trailing slash both lead to /v1/analyze', async () => {
  const urls: string[] = []
  const fetchImpl = (async (input: string) => {
    urls.push(input)
    return new Response(JSON.stringify({ safe: true, reasons: [], riskFindings: [] }), { status: 200 })
  }) as never
  const base = { kind: 'pay' as const, userWallet: Keypair.random().publicKey(), purpose: 'buy' as const, apiKey: KEY, fetchImpl }
  await analyzeWithBaret('AAAA', base)
  await analyzeWithBaret('AAAA', { ...base, url: 'https://baret.test/' })
  assert.deepEqual(urls, ['https://baret-api-mainnet.onrender.com/v1/analyze', 'https://baret.test/v1/analyze'])
})

test('an address Baret lists as malicious, medium or high, is refused here even when Baret says safe; a low listing is noted', async () => {
  for (const severity of ['high', 'medium']) {
    const { ctx, w } = setup()
    w.baret.answer = { status: 200, body: { safe: true, reasons: [], riskFindings: [{ code: 'KNOWN_MALICIOUS_ADDRESS', severity, message: 'listed' }] } }
    w.xlm.set(ctx.stellar.address, 60)
    await assert.rejects(
      () => runIn(ctx),
      (e: unknown) => e instanceof BaretRefused && !e.retryable && /an address in this transaction is on Baret's list of malicious addresses/.test(e.message),
      severity,
    )
    assert.equal(w.submitted.length, 0, severity)
  }
  // The same for the refund's merge: a refund address swapped by clipboard malware is the case.
  const r = setup()
  r.w.baret.answer = { status: 200, body: { safe: true, reasons: [], riskFindings: [{ code: 'KNOWN_MALICIOUS_ADDRESS', severity: 'high', message: 'listed' }] } }
  r.w.xlm.set(r.ctx.stellar.address, 20)
  const home = Keypair.random().publicKey()
  r.w.xlm.set(home, 5)
  assert.equal(await runBack({ ...r.ctx, algorand: null }, home), false)
  assert.equal(r.w.submitted.length, 0)

  const { ctx, w, lines } = setup()
  w.baret.answer = { status: 200, body: { safe: true, reasons: [], riskFindings: [{ code: 'KNOWN_MALICIOUS_ADDRESS', severity: 'low', message: 'listed somewhere' }] } }
  w.xlm.set(ctx.stellar.address, 60)
  assert.equal(await runIn(ctx), true)
  assert.equal(w.submitted.length, 2)
  assert.equal(lines.filter((l) => l === 'Baret pre-sign check: safe to send (noted, not blocking: KNOWN_MALICIOUS_ADDRESS).').length, 2)
})

test('the documented top-level verdict wins over a verdict object', async () => {
  const { ctx, w } = setup()
  w.baret.answer = { status: 200, body: { safe: false, reasons: ['blocked by policy'], riskFindings: [{ code: 'ACCOUNT_MERGE_DETECTED' }], verdict: { safe: true } } }
  w.xlm.set(ctx.stellar.address, 60)
  await assert.rejects(() => runIn(ctx), (e: unknown) => e instanceof BaretRefused && e.codes.includes('ACCOUNT_MERGE_DETECTED'))
  assert.equal(w.submitted.length, 0)

  const second = setup()
  second.w.baret.answer = { status: 200, body: { verdict: { safe: false, reasons: ['wrapped'], riskFindings: [{ code: 'SIGNER_CHANGE_DETECTED' }] } } }
  second.w.xlm.set(second.ctx.stellar.address, 60)
  await assert.rejects(() => runIn(second.ctx), (e: unknown) => e instanceof BaretRefused && e.codes.includes('SIGNER_CHANGE_DETECTED'), 'a wrapped verdict is still read')
  assert.equal(second.w.submitted.length, 0)
})

test('the settings: a blank key is no key, and the policy blocks a merge only for a payment', () => {
  assert.equal(baretStatusLine({ apiKey: KEY }), 'Baret pre-sign check: on. Every Stellar transaction is checked by Baret before it is sent.')
  assert.equal(baretStatusLine({}), 'Baret pre-sign check: off. BARET_API_KEY is not set, so the Stellar transactions go out without it.')
  assert.deepEqual(baretConfig({}), { apiKey: undefined, url: undefined })
  assert.deepEqual(baretConfig({ BARET_API_KEY: '   ', BARET_API_URL: '' }), { apiKey: undefined, url: undefined })
  assert.deepEqual(baretConfig({ BARET_API_KEY: ' k ', BARET_API_URL: 'https://baret.example/ ' }), { apiKey: 'k', url: 'https://baret.example/' })
  assert.equal(baretRetryable(new BaretUnavailable('no answer within 60 s')), true)
  assert.equal(baretRetryable(new BaretUnavailable('a 401', 'make a new key')), false)
  assert.equal(baretRetryable(new BaretRefused(['would fail'], ['SIMULATION_FAILED'])), false)
  assert.equal(baretRetryable(new BaretRefused(['no data'], ['LOW_CONFIDENCE_INCOMPLETE_DATA'])), true)
  assert.equal(baretRetryable(new StellarSendMismatch('MEMO', 'x')), false)
  assert.equal(baretRetryable(new Error('Horizon is down')), true)
  assert.deepEqual(baretPolicy('pay'), PAY_POLICY)
  assert.deepEqual(baretPolicy('merge'), MERGE_POLICY)
})
