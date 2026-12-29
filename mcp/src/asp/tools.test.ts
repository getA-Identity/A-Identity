/**
 * Unit tests for the ASP agent-id resolution helpers - pure, offline, deterministic.
 * These parse the `agentId` a caller passes into the four paid tools.
 */
import { after, describe, it, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  agentPassport, asTokenId, counterpartyCheck, guardrailCheck, isAddress, livenessTarget, onPlatformSignal, reputationScore, riskCheck,
  riskVerdictOnly, sameOperator, scoreBand, selfLinkedIdentity, selfLookupCandidates, trustPreview, verifyAgent,
} from './tools.js'
import { readX402Delivery } from '../x402-delivery.js'
import { recordAtAddress, recordProvesAddress, walletControlProven, type PlatformAgent } from '../platform.js'

// A minimal agent for the counterparty_check same-operator relationship signal.
const agent = (over: Partial<PlatformAgent>): PlatformAgent => ({ id: 'a', owner: undefined, walletAddress: null, ...over } as PlatformAgent)

test('asTokenId: plain number', () => {
  assert.equal(asTokenId('849980'), 849980n)
})

test('asTokenId: hash-prefixed token id', () => {
  assert.equal(asTokenId('#849980'), 849980n)
})

test('asTokenId: whitespace tolerated', () => {
  assert.equal(asTokenId('  #6271  '), 6271n)
})

test('asTokenId: non-numeric -> null', () => {
  assert.equal(asTokenId('meridian'), null)
  assert.equal(asTokenId('0x6a5f1b8e56a19d456b799c2fa00e513244f58ce6'), null)
  assert.equal(asTokenId('#12ab'), null)
  assert.equal(asTokenId(''), null)
})

test('isAddress: valid 20-byte hex address', () => {
  assert.equal(isAddress('0x6a5f1b8e56a19d456b799c2fa00e513244f58ce6'), true)
  assert.equal(isAddress('0x6A5F1b8e56A19D456b799C2fA00E513244F58Ce6'), true) // mixed case ok
})

test('isAddress: rejects non-addresses', () => {
  assert.equal(isAddress('0x123'), false) // too short
  assert.equal(isAddress('6a5f1b8e56a19d456b799c2fa00e513244f58ce6'), false) // no 0x
  assert.equal(isAddress('#849980'), false)
  assert.equal(isAddress('0xZZZZ1b8e56a19d456b799c2fa00e513244f58ce6'), false) // non-hex
})

test('sameOperator: same owner (case-insensitive) on distinct agents => true', () => {
  assert.equal(sameOperator(agent({ id: 'a', owner: '0xABC' }), agent({ id: 'b', owner: '0xabc' })), true)
})

test('sameOperator: shared settlement wallet => true', () => {
  assert.equal(sameOperator(agent({ id: 'a', walletAddress: '0xWALLET' }), agent({ id: 'b', walletAddress: '0xwallet' })), true)
})

test('sameOperator: different owners => false', () => {
  assert.equal(sameOperator(agent({ id: 'a', owner: '0xAAA' }), agent({ id: 'b', owner: '0xBBB' })), false)
})

test('sameOperator: the same agent id is not a self-deal counterparty', () => {
  assert.equal(sameOperator(agent({ id: 'a', owner: '0xABC' }), agent({ id: 'a', owner: '0xABC' })), false)
})

test('sameOperator: missing owner/wallet on either side => false (no false positive)', () => {
  assert.equal(sameOperator(agent({ id: 'a' }), agent({ id: 'b' })), false)
  assert.equal(sameOperator(null, agent({ id: 'b', owner: '0xABC' })), false)
})

test('livenessTarget: bare domain becomes https://<domain>/', () => {
  assert.equal(livenessTarget('agent.example.com', null), 'https://agent.example.com/')
})

test('livenessTarget: an http(s) domain value is used as-is', () => {
  assert.equal(livenessTarget('https://agent.example.com/api', null), 'https://agent.example.com/api')
})

test('livenessTarget: falls back to the registration URI when no domain', () => {
  assert.equal(livenessTarget('', 'https://cdn.example.com/agent.json'), 'https://cdn.example.com/agent.json')
  assert.equal(livenessTarget(null, 'https://cdn.example.com/agent.json'), 'https://cdn.example.com/agent.json')
})

test('livenessTarget: SSRF-unsafe targets yield null (never probed)', () => {
  assert.equal(livenessTarget('localhost', null), null)
  assert.equal(livenessTarget('192.168.1.10', null), null)
  assert.equal(livenessTarget('169.254.169.254', null), null)
  assert.equal(livenessTarget(null, 'ipfs://Qm123'), null)
  assert.equal(livenessTarget(null, 'http://127.0.0.1/x'), null)
})

test('livenessTarget: unsafe domain still falls back to a safe registration URI', () => {
  assert.equal(livenessTarget('localhost', 'https://cdn.example.com/agent.json'), 'https://cdn.example.com/agent.json')
})

test('livenessTarget: nothing registered yields null', () => {
  assert.equal(livenessTarget(null, null), null)
  assert.equal(livenessTarget('', ''), null)
})

test('scoreBand: bands align with the risk thresholds (DENY < 200, WARN 200-500)', () => {
  assert.equal(scoreBand(0), 'very-low')
  assert.equal(scoreBand(199), 'very-low')
  assert.equal(scoreBand(200), 'low')
  assert.equal(scoreBand(499), 'low')
  assert.equal(scoreBand(500), 'medium')
  assert.equal(scoreBand(699), 'medium')
  assert.equal(scoreBand(700), 'high')
  assert.equal(scoreBand(1000), 'high')
})

test('selfLookupCandidates: wallet first, then owner, then identity owner, then the query; lowercased, de-duplicated; linked mode only for a Celo identity with a known owner', () => {
  const out = selfLookupCandidates(
    agent({ walletAddress: '0x6A5F1b8e56A19D456b799C2fA00E513244F58Ce6', owner: '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }),
    { owner: '0x6a5f1b8e56a19d456b799c2fa00e513244f58ce6' },
    '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
  )
  assert.deepEqual(out, [
    '0x6a5f1b8e56a19d456b799c2fa00e513244f58ce6',
    '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  ])

  // selfLinkedIdentity: what Self's linked mode is read through (founder decision 2026-11-18).
  // A resolved Celo ERC-8004 identity on the anchor chain gives its token and lowercased owner.
  const owner = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  const celo = { chain: 'celo', tokenId: 10000, owner }
  assert.deepEqual(selfLinkedIdentity(celo, 'celo'), { chain: 'celo', tokenId: 10000n, owner: owner.toLowerCase() })
  assert.deepEqual(selfLinkedIdentity({ ...celo, chain: 'celo-sepolia' }, 'celo-sepolia'), { chain: 'celo-sepolia', tokenId: 10000n, owner: owner.toLowerCase() })
  // A partial identity is what an owner address resolves to when the RPC cannot list which token
  // it holds (Forno on Celo refuses getLogs from block 0). balanceOf proved its owner, so linked
  // mode is read through it, with no token id, and so with no agent wallet to read.
  const partial = { chain: 'celo', tokenId: 0, owner, partial: true }
  assert.deepEqual(selfLinkedIdentity(partial, 'celo'), { chain: 'celo', tokenId: null, owner: owner.toLowerCase() })
  assert.deepEqual(selfLinkedIdentity({ ...partial, chain: 'celo-sepolia' }, 'celo-sepolia'), { chain: 'celo-sepolia', tokenId: null, owner: owner.toLowerCase() })
  // Everything else is null, which leaves the lookup the agent-key lookup it always was: a chain
  // with no Self registry, a token of the same number on a chain other than the anchor, no
  // identity, and an owner that is not an EVM address, each for a partial identity as well.
  assert.equal(selfLinkedIdentity({ ...celo, chain: 'arc' }, 'arc'), null)
  assert.equal(selfLinkedIdentity({ ...celo, chain: 'rhchain' }, 'rhchain'), null)
  assert.equal(selfLinkedIdentity(celo, 'arc'), null)
  assert.equal(selfLinkedIdentity(null, 'celo'), null)
  assert.equal(selfLinkedIdentity({ ...celo, owner: 'GABC' }, 'celo'), null)
  assert.equal(selfLinkedIdentity({ ...celo, owner: null }, 'celo'), null)
  // An owner address resolves on the first identity chain where it holds a token, so an owner that
  // also holds one on Base, as AbaPay's owner does, resolves there and keeps the agent-key lookup:
  // the limit CLAUDE.md states, which only a founder decision would widen.
  assert.equal(selfLinkedIdentity({ ...partial, chain: 'base' }, 'base'), null)
  assert.equal(selfLinkedIdentity(partial, 'base'), null)
  assert.equal(selfLinkedIdentity({ ...partial, owner: 'GABC' }, 'celo'), null)
  assert.equal(selfLinkedIdentity({ ...partial, owner: null }, 'celo'), null)
})

test('selfLookupCandidates: non-addresses (ids, usernames, CAIP ids) are dropped, so an empty list means no lookup', () => {
  assert.deepEqual(selfLookupCandidates(agent({ owner: 'user_42', walletAddress: null }), null, '#6271'), [])
  assert.deepEqual(selfLookupCandidates(null, null, 'eip155:42220:0x6a5f1b8e56a19d456b799c2fa00e513244f58ce6'), [])
})

type Row = Parameters<typeof onPlatformSignal>[1][number]
const row = (over: Partial<Row>): Row => ({ onchainAgentId: undefined, chain: 'arc', walletAddress: null, kya: 'unverified', ...over } as Row)
const W = '0x' + 'a1'.repeat(20)
const W2 = '0x' + 'a2'.repeat(20)

test('onPlatformSignal: true with a record, false only when we could look and hold none', () => {
  const roster = [row({ onchainAgentId: '7' }), row({})]
  const address = '0x' + 'd4'.repeat(20)
  assert.equal(onPlatformSignal({ id: 'a' }, roster, address, null), true)
  assert.equal(onPlatformSignal(null, roster, address, null), false)
  assert.equal(onPlatformSignal(null, roster, 'eip155:1:8004/9', { tokenId: 9, chain: 'arc' }), false, 'an identity no platform agent is anchored on')
  // A roster this process cannot see is not a finding, so the scorer stays strict.
  assert.equal(onPlatformSignal(null, [], address, null), undefined)
  assert.equal(onPlatformSignal(null, roster, address, null, false), undefined, 'a refresh that failed is the same as a roster we cannot see')
})

test('onPlatformSignal: a CAIP id that resolves to an agent we hold a record of is not "no record"', () => {
  const roster = [row({ onchainAgentId: '7' })]
  assert.equal(onPlatformSignal(null, roster, 'eip155:1:8004/7', { tokenId: 7, chain: 'arc' }), undefined)
  // The same number on another chain is another agent.
  assert.equal(onPlatformSignal(null, roster, 'eip155:1:8004/7', { tokenId: 7, chain: 'base' }), false)
  // An address names a wallet: recordAtAddress has read it, so no record there is a finding.
  assert.equal(onPlatformSignal(null, roster, '0x' + 'd4'.repeat(20), { tokenId: 7, chain: 'arc' }), false)
})

test('onPlatformSignal: an id that resolved to nothing was never looked up, so it stays strict', () => {
  const roster = [row({ walletAddress: W, kya: 'revoked', kyaProof: { address: W, at: 'x', method: 'wallet-signature' } })]
  for (const query of ['totally-made-up-id', `eip155:5042:${W}`, W.replace('0x', '0X'), 'eip155:5042002:8004/7']) {
    assert.equal(onPlatformSignal(null, roster, query, null), undefined, query)
  }
  // A partial identity carries no usable id, so it answers nothing about a record either.
  assert.equal(onPlatformSignal(null, [row({ onchainAgentId: '7' })], 'eip155:1:8004/7', { tokenId: 7, chain: 'arc', partial: true }), undefined)
})

test('onPlatformSignal: a mainnet token owned by an address a record proved stays strict, whichever chain the record is anchored on', () => {
  const meridian = row({ onchainAgentId: '849980', walletAddress: W, kya: 'verified' })
  assert.equal(onPlatformSignal(null, [meridian], 'eip155:5042:8004/4306', { tokenId: 4306, chain: 'arc-mainnet', owner: W }), undefined, 'mainnet token, testnet anchor')
  const simon = row({ walletAddress: W, kya: 'verified' })
  assert.equal(onPlatformSignal(null, [simon], 'eip155:5042:8004/104498', { tokenId: 104498, chain: 'arc-mainnet', owner: W.toUpperCase().replace('0X', '0x') }), undefined, 'no anchor at all, and the case of the owner does not matter')
  // A record that only names that wallet proves nothing, so it cannot turn a stranger's token strict.
  const claim = row({ walletAddress: W, kya: 'unverified' })
  assert.equal(onPlatformSignal(null, [claim], 'eip155:5042:8004/4306', { tokenId: 4306, chain: 'arc-mainnet', owner: W }), false)
})

test('recordAtAddress: a record counts at an address only once it proved control of it', () => {
  const proof = (address: string) => ({ address, at: 'x', method: 'wallet-signature' as const })
  // Named without proof: not this payee's record, and it is returned so the reasons can say so.
  const claim = { id: 'fake', walletAddress: W, kya: 'unverified' } as PlatformAgent
  assert.deepEqual(recordAtAddress([claim], W), { record: null, currentWallet: false, claim })
  // Revoked by its owner with no proof ever made: a free way to smear someone else's wallet.
  const smear = { id: 'smear', walletAddress: W, kya: 'revoked' } as PlatformAgent
  assert.equal(recordAtAddress([smear], W).record, null)
  const unclaimed = { id: 'imported', walletAddress: W, kya: 'unclaimed' } as PlatformAgent
  assert.equal(recordAtAddress([unclaimed], W).record, null)

  const real = { id: 'real', walletAddress: W, kya: 'verified' } as PlatformAgent
  assert.deepEqual(recordAtAddress([claim, real], W.toUpperCase().replace('0X', '0x')), { record: real, currentWallet: true, claim: null }, 'a claim listed first does not shadow the proven record')
  const revoked = { id: 'bad', walletAddress: W, kya: 'revoked', kyaProof: proof(W) } as PlatformAgent
  assert.equal(recordAtAddress([real, revoked], W).record, revoked, 'a clean twin does not shadow a revoked record')
})

test('recordAtAddress: the wallet a proven record moved off still reads as that record, and a stranger cannot make that happen', () => {
  const proof = (address: string) => ({ address, at: 'x', method: 'wallet-signature' as const })
  // Revoked, then moved: the proof stays on the record, so the wallet it proved reads as it.
  const revoked = { id: 'bad', walletAddress: W2, kya: 'revoked', kyaProof: proof(W) } as PlatformAgent
  assert.deepEqual(recordAtAddress([revoked], W), { record: revoked, currentWallet: false, claim: null })
  // Verified, moved, then revoked: assignWallet drops the proof and keeps the address.
  const moved = { id: 'moved', walletAddress: W2, kya: 'revoked', formerProvenWallets: [W] } as PlatformAgent
  assert.equal(recordAtAddress([moved], W).record, moved)
  // Moved off and back to a wallet it proved: that is an address it proved, so it reads as it.
  const back = { id: 'back', walletAddress: W, kya: 'revoked', formerProvenWallets: [W] } as PlatformAgent
  assert.deepEqual(recordAtAddress([back], W), { record: back, currentWallet: true, claim: null })
  // The same with KYA no longer verified: two unsigned calls must not clear what it proved here.
  const unverifiedBack = { id: 'back2', walletAddress: W, kya: 'unverified', formerProvenWallets: [W] } as PlatformAgent
  assert.deepEqual(recordAtAddress([unverifiedBack], W), { record: unverifiedBack, currentWallet: false, claim: null })
  assert.equal(recordProvesAddress(unverifiedBack, W), true)
  assert.equal(walletControlProven(unverifiedBack), false, 'it does not vouch for the wallet until it proves it again')
  // A claimed token's signer.
  const claimed = { id: 'claimed', walletAddress: W2, kya: 'verified', claimProof: { address: W, at: 'x', method: 'wallet-signature', tokenId: '1', chain: 'arc' } } as PlatformAgent
  assert.deepEqual(recordAtAddress([claimed], W), { record: claimed, currentWallet: false, claim: null })
  // Written by anyone: importing a vendor's token, or recording its wallet, is not a proof.
  const imported = { id: 'imported', walletAddress: null, kya: 'unclaimed', importedFrom: { chain: 'arc', tokenId: '1', registry: '0x', owner: W, at: 'x' } } as PlatformAgent
  assert.equal(recordAtAddress([imported], W).record, null)
})

test('recordAtAddress: a record cannot force DENY on a wallet it never proved, revoked or not', () => {
  const proof = (address: string) => ({ address, at: 'x', method: 'wallet-signature' as const })
  // Prove your own wallet, revoke the record, assign a vendor's wallet: W2 is the vendor here.
  const griefer = { id: 'griefer', walletAddress: W2, kya: 'revoked', kyaProof: proof(W) } as PlatformAgent
  assert.deepEqual(recordAtAddress([griefer], W2), { record: null, currentWallet: false, claim: griefer })
  assert.equal(recordProvesAddress(griefer, W2), false)
  assert.equal(walletControlProven(griefer), false)
  // The same with a claim proof, and with a wallet it proved and moved off.
  const claimed = { id: 'claimed', walletAddress: W2, kya: 'revoked', claimProof: { address: W, at: 'x', method: 'wallet-signature', tokenId: '1', chain: 'arc' } } as PlatformAgent
  assert.equal(recordAtAddress([claimed], W2).record, null)
  const moved = { id: 'moved', walletAddress: W2, kya: 'revoked', formerProvenWallets: [W] } as PlatformAgent
  assert.equal(recordAtAddress([moved], W2).record, null)
  // And what it did prove still binds it, at the wallet it uses now and at one it moved off.
  assert.equal(recordAtAddress([griefer], W).record, griefer)
  const stays = { id: 'stays', walletAddress: W, kya: 'revoked', kyaProof: proof(W) } as PlatformAgent
  assert.deepEqual(recordAtAddress([stays], W.toLowerCase()), { record: stays, currentWallet: true, claim: null })
  assert.equal(recordProvesAddress(stays, W), true)
  assert.equal(walletControlProven(stays), true)
})

test('the ASP process re-reads the roster before it scores', () => {
  // A roster frozen at boot would read a new agent as no record, which now fails toward paying.
  assert.match(readFileSync(new URL('../../src/asp-gateway.ts', import.meta.url), 'utf8'), /\n\s+refreshRosterBeforeScoring\(\)\n/)
})

test('an agent id on a chain the registry does not carry, X Layer among them, is unresolved in every tool and reads no chain', async (t) => {
  const reads: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: unknown) => {
    reads.push(String(url))
    throw new Error('no network in this test')
  })
  const tools = { verifyAgent, reputationScore, riskCheck, agentPassport, trustPreview, guardrailCheck, counterpartyCheck: (id: string) => counterpartyCheck('eip155:999999999:8004/1', id) }
  const answer = async (fn: (id: string) => Promise<unknown>, id: string) =>
    JSON.stringify(await fn(id)).replaceAll(id, '<id>').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>')
  for (const [name, fn] of Object.entries(tools)) {
    const xlayer = await answer(fn as (id: string) => Promise<unknown>, 'eip155:196:8004/6271')
    assert.equal(xlayer, await answer(fn as (id: string) => Promise<unknown>, 'eip155:999999999:8004/6271'), name)
  }
  const verified = await verifyAgent('eip155:196:8004/6271')
  assert.equal(verified.identity, null)
  assert.equal(verified.verified, false)
  assert.deepEqual(reads, [])
})

test('the shared tool metadata names no network: a rail that takes payment adds its own', async () => {
  const { _meta } = await verifyAgent('eip155:999999999:8004/1')
  assert.deepEqual(Object.keys(_meta), ['service', 'standard', 'methodology', 'proof', 'note'])
})

// x402-delivery.ts, with fetch answering in place of the network.
describe('the optional vet402 record', () => {
  const id = 'eip155:42220:8004/3'
  const endpoint = 'https://pay.example.com/v1'
  const identity = {
    agentId: id, tokenId: 3, owner: `0x${'ab'.repeat(20)}`, domain: '', valid: false, registeredAt: '', chain: 'celo' as const,
    registrationUri: `data:application/json,${encodeURIComponent(JSON.stringify({ services: [{ name: 'x402', endpoint }] }))}`,
  }
  const deps = { resolveIdentity: async () => identity, readValidation: (async () => null) as never, readHumanProof: (async () => null) as never }
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  const allow = { recommendation: 'ALLOW', reason_codes: ['paid'], record_url: 'https://vet402.com/r/1' }
  const saved = process.env.VET402_API_KEY
  after(() => {
    if (saved === undefined) delete process.env.VET402_API_KEY
    else process.env.VET402_API_KEY = saved
  })

  it('without a key nothing is asked and no field is added', async (t) => {
    delete process.env.VET402_API_KEY
    const sent = t.mock.method(globalThis, 'fetch', async () => reply(allow))
    assert.equal('x402_delivery' in (await riskCheck(id, null, deps)), false)
    assert.equal('x402_delivery' in (await agentPassport(id, deps)), false)
    assert.equal(sent.mock.callCount(), 0)
  })

  it('with a key the record is added on the Celo network, and the verdict is unchanged', async (t) => {
    delete process.env.VET402_API_KEY
    const plain = await riskCheck(id, null, deps)
    process.env.VET402_API_KEY = 'test-key-not-real'
    const sent = t.mock.method(globalThis, 'fetch', async (_url: unknown, _init?: RequestInit) => reply(allow))
    const checked = await riskCheck(id, null, deps)
    assert.equal(checked.x402_delivery?.url, endpoint)
    assert.deepEqual([checked.decision, checked.reasons, checked.signals], [plain.decision, plain.reasons, plain.signals])
    assert.equal((await agentPassport(id, deps)).x402_delivery?.recommendation, 'ALLOW')
    assert.equal(sent.mock.callCount(), 2)
    for (const { arguments: [url, init] } of sent.mock.calls) {
      assert.equal(new URL(String(url)).searchParams.get('network'), 'eip155:42220')
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-key-not-real')
    }
    const partial = { ...identity, tokenId: 0, registrationUri: '', partial: true }
    assert.equal((await riskCheck(identity.owner, null, { ...deps, resolveIdentity: async () => partial })).x402_delivery, null)
  })

  it('a null recommendation to GET is asked once more as POST', async (t) => {
    process.env.VET402_API_KEY = 'test-key-not-real'
    const sent = t.mock.method(globalThis, 'fetch', async (url: unknown) =>
      reply(new URL(String(url)).searchParams.get('method') === 'POST' ? allow : { recommendation: null }))
    assert.equal((await readX402Delivery(identity))?.recommendation, 'ALLOW')
    assert.equal(sent.mock.callCount(), 2)
  })

  it('a path that drops the record does not ask for it', async (t) => {
    process.env.VET402_API_KEY = 'test-key-not-real'
    const sent = t.mock.method(globalThis, 'fetch', async () => reply(allow))
    assert.equal('x402_delivery' in (await riskVerdictOnly(id, null, deps)), false)
    assert.equal(sent.mock.callCount(), 0)
    for (const file of ['x402-algorand/batch.ts', 'trust-oracle.ts', 'http/stellar-passkey-routes.ts']) {
      const source = readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8')
      assert.match(source, /import \{ riskVerdictOnly\b/, file)
    }
  })

  it('a timeout, an error, an oversize answer or a foreign record_url leaves the answer standing', async (t) => {
    process.env.VET402_API_KEY = 'test-key-not-real'
    let next: (init?: RequestInit) => Promise<Response> = async () => reply(allow)
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => next(init))
    next = (init) => new Promise((_done, fail) => init?.signal?.addEventListener('abort', () => fail(new Error('timeout'))))
    // The signal's own timer does not hold the process open, so this one does.
    const hold = setTimeout(() => {}, 1000)
    assert.equal(await readX402Delivery(identity, 20), null)
    clearTimeout(hold)
    next = async () => reply(allow, 500)
    assert.equal(await readX402Delivery(identity), null)
    next = async () => reply({ ...allow, padding: 'x'.repeat(64 * 1024) })
    assert.equal(await readX402Delivery(identity), null)
    assert.equal((await riskCheck(id, null, deps)).x402_delivery, null)
    for (const record_url of ['http://vet402.com/r/1', 'https://vet402.com.example.net/r/1']) {
      next = async () => reply({ ...allow, record_url })
      assert.equal((await readX402Delivery(identity))?.record_url, null, record_url)
    }
  })
})
