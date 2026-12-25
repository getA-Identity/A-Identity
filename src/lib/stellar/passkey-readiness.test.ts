/**
 * The real-money side of /stellar: the readiness list is read as it came and never guessed, and
 * every button that sends something waits for the box. These are the rules the page rests on, so
 * they are held here, where they can run.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  READY_WORDS,
  REAL_MONEY_ACK,
  REAL_MONEY_POINTS,
  plainStep,
  readinessHeadline,
  readinessOf,
  realMoneyHeld,
} from './passkey-readiness.ts'

/** The five parts the service lists (ReadinessStepId in mcp/src/stellar/stellar-passkey.ts). */
const IDS = ['relayKey', 'operatorKey', 'accountCodeCurrent', 'verifierReachable', 'budgetStorePersistent']
const step = (id: string, ready: boolean) => ({ id, label: id, ready, note: `the service's sentence for ${id}` })
const answer = (ready: Record<string, boolean>) => ({
  everyStepReady: Object.values(ready).every(Boolean),
  summary: 'the summary',
  steps: Object.entries(ready).map(([id, r]) => step(id, r)),
})
const all = (ready: boolean) => Object.fromEntries(IDS.map((id) => [id, ready]))

test('an answer without a readiness list is read as not listed, never as ready', () => {
  for (const nothing of [undefined, null, 'ready', 7, [], {}]) {
    const view = readinessOf(nothing)
    assert.deepEqual(view, { steps: [], every: null, summary: null })
    assert.equal(readinessHeadline(view, true).tone, 'muted')
    assert.equal(readinessHeadline(view, true).chip, 'not listed')
  }
  // A verdict with no parts under it is not taken on trust either.
  const bare = readinessOf({ everyStepReady: true, steps: [] })
  assert.equal(readinessHeadline(bare, true).chip, 'not listed')
})

test('a part without an id or a yes-or-no is left out, and the rest is read as it came', () => {
  const view = readinessOf({ everyStepReady: false, summary: 's', steps: [step('relayKey', false), { id: 'x' }, { ready: true }, null, 'no', { id: 'y', ready: 'yes' }] })
  assert.deepEqual(view.steps.map((s) => s.id), ['relayKey'])
  assert.equal(view.every, false)
  assert.equal(view.summary, 's')
  assert.equal(view.steps[0].note, "the service's sentence for relayKey")
})

test('nothing is called ready while the answer is being read, or when the service did not answer', () => {
  const ready = readinessOf(answer(all(true)))
  assert.equal(readinessHeadline(ready, null).chip, 'reading')
  assert.equal(readinessHeadline(ready, false).chip, 'no answer')
  for (const answered of [null, false]) {
    const head = readinessHeadline(ready, answered)
    assert.equal(head.tone, 'muted')
    assert.match(head.says ?? '', /nothing here is called ready/)
  }
})

test('everything ready is said only when the service says so and no part waits', () => {
  assert.deepEqual(readinessHeadline(readinessOf(answer(all(true))), true), { tone: 'ok', chip: 'everything ready', says: null })
  // The verdict and the list disagree: the list wins, because a waiting part is on the page.
  const split = readinessOf({ ...answer({ ...all(true), relayKey: false }), everyStepReady: true })
  assert.equal(readinessHeadline(split, true).tone, 'warn')
  assert.equal(readinessHeadline(split, true).chip, '1 waiting')
})

test('while our two own parts wait the page says prepared, not sent; another waiting part is not called ours', () => {
  const ours = readinessHeadline(readinessOf(answer({ ...all(true), relayKey: false, operatorKey: false })), true)
  assert.equal(ours.chip, '2 waiting')
  assert.match(ours.says ?? '', /show what they would have sent\. Nothing is sent\./)
  const other = readinessHeadline(readinessOf(answer({ ...all(true), relayKey: false, verifierReachable: false })), true)
  assert.equal(other.chip, '2 waiting')
  assert.match(other.says ?? '', /read the steps below as not ready/)
  assert.doesNotMatch(other.says ?? '', /ours to switch on/)
})

test('every part the service lists has plain words for both answers, and an unknown part keeps the service\'s own', () => {
  assert.deepEqual(Object.keys(READY_WORDS).sort(), [...IDS].sort())
  for (const id of IDS) {
    const yes = plainStep(step(id, true))
    const no = plainStep(step(id, false))
    assert.ok(yes.known && no.known)
    assert.equal(yes.what, no.what)
    assert.notEqual(yes.says, no.says, `${id} says the same ready and waiting`)
  }
  // The two parts that wait on us say that nothing is sent, in so many words.
  assert.match(plainStep(step('relayKey', false)).says, /checked and not sent/)
  assert.match(plainStep(step('operatorKey', false)).says, /checked and not sent/)
  assert.deepEqual(plainStep({ id: 'new', label: 'A new part', ready: false, note: 'Its own sentence.' }), { what: 'A new part', says: 'Its own sentence.', known: false })
})

test('with real money every send waits for the box; with test money it is never asked', () => {
  assert.equal(realMoneyHeld(true, false), true)
  assert.equal(realMoneyHeld(true, true), false)
  assert.equal(realMoneyHeld(false, false), false)
  assert.equal(realMoneyHeld(false, true), false)
})

test('the statement keeps its five points, and what is ticked names the network, the money, the audit and the risk', () => {
  assert.deepEqual(REAL_MONEY_POINTS.map((p) => p.key), ['usdc', 'audit', 'owner', 'caps', 'fees'])
  const said = (key: string) => REAL_MONEY_POINTS.find((p) => p.key === key)?.says ?? ''
  assert.match(said('usdc'), /Circle issues it and can freeze a USDC balance/)
  assert.match(said('audit'), /Nobody outside A-Identity has audited the vault/)
  assert.match(said('audit'), /code by OpenZeppelin, which we did not write/)
  assert.match(said('owner'), /permanent/)
  assert.match(said('caps'), /You cannot raise them from this page/)
  assert.match(said('fees'), /every receipt names the account that paid/)
  for (const word of [/real Stellar network/, /money is real/, /nobody outside A-Identity has audited the vault/, /at my own risk/]) assert.match(REAL_MONEY_ACK, word)
})

test('on /stellar everything that sends goes through the hold, a returning owner included, and only the box lifts it', () => {
  // A source-text test: the page cannot be loaded here. What shipped in the old look: only the
  // account button and the vault button waited for the box, so an owner who signed in again
  // ("I already have one") or whose vault this browser gave back could sign a limit, approve a
  // receiver, pay, freeze, take money out and add a device with real money, without ever ticking it.
  const page = readFileSync(new URL('../../routes/Stellar.tsx', import.meta.url), 'utf8')
  const through = (name: string) => page.match(new RegExp(`const ${name} = \\([^)]*\\) =>\\s+(run|send)\\(`))?.[1]
  for (const sends of ['createAccount', 'retryDeploy', 'deployVault', 'setLimit', 'signAllowlist', 'pay']) assert.equal(through(sends), 'send', `${sends} no longer waits for the real-money box`)
  // These three send nothing: a sign-in, a sign-out and a check.
  for (const reads of ['signIn', 'signOut', 'checkPayee']) assert.equal(through(reads), 'run', reads)
  assert.equal([...page.matchAll(/=>\s+run\(/g)].length, 3, 'a new action calls run() directly; decide whether it sends something')
  assert.match(page, /const send = \(card: string, fn: \(\) => Promise<void>\) => \{\s+if \(held\) \{\s+fail\(card, REAL_MONEY_HOLD\)\s+return Promise\.resolve\(\)\s+\}\s+return run\(card, fn\)/)
  assert.match(page, /const held = realMoneyHeld\(info\.realMoney, moneyAck\)/)
  // The two parts that sign on their own are held too, and refuse on their own when they are.
  assert.match(page, /<OwnerActions[^>]*?disabled=\{held\}/s)
  assert.match(page, /<AddDevice[^>]*?disabled=\{busy !== null \|\| blocked \|\| held\}/s)
  const owner = readFileSync(new URL('../../components/stellar/OwnerActions.tsx', import.meta.url), 'utf8')
  assert.match(owner, /const act = async \(.*\) => \{\s+if \(disabled\) return/)
  const device = readFileSync(new URL('../../components/stellar/AddDevice.tsx', import.meta.url), 'utf8')
  assert.match(device, /const run = async \(\) => \{\s+if \(disabled\) return/)
  // The tick is set by the box alone: it is not stored, and a restored vault does not set it.
  assert.equal([...page.matchAll(/setMoneyAck/g)].length, 2, 'something other than the box sets the real-money tick')
  assert.match(page, /<RealMoneyNotice[^>]*accepted=\{moneyAck\} onAccept=\{setMoneyAck\}/)
  assert.doesNotMatch(page, /localStorage[^\n]*moneyAck|moneyAck[^\n]*localStorage/)
  // Real money only, and before the steps.
  assert.match(page, /\{info\.realMoney && \(\s+<div[^>]*>\s+<ReadyList[^>]*status=\{status\} answered=\{statusRead \? status !== null : null\} \/>\s+<RealMoneyNotice/)
  assert.ok(page.indexOf('<RealMoneyNotice') < page.indexOf('<Band id="steps"'), 'the box moved below the steps')
})
