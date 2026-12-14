import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getChainById } from '../chains/registry.js'
import type { ChainDescriptor } from '../chains/types.js'
import { clearDomainCache, eip712DomainSeparator } from '../x402-3009/domain.js'
import { MAX_JSON_DEPTH } from '../json-text.js'
import { preflight, type Fetched, type Refused } from './safe-get.js'
import { RETIRED_COMPROMISED, SWEEP_RECIPIENTS } from '../chains/retired.js'
import { PROVENANCE } from '../chains/provenance.js'
import {
  cardClaims,
  documentedTokensOf,
  isRevert,
  fold,
  lookalikeTier,
  looksLike,
  parseQuery,
  payCheckChains,
  readChallenge,
  runEvmPayCheck,
  settlementTokenOf,
  type ChainClient,
  type EvmPayCheckResult,
} from './check.js'

// Every chain constant comes from the registry, so these tests follow a descriptor change
// instead of pinning a copy of it.
const RH = getChainById('rhchain') as ChainDescriptor
const ARB = getChainById('arbitrum') as ChainDescriptor
const USDG = settlementTokenOf(RH)!.address as `0x${string}`
const USDC = settlementTokenOf(ARB)!.address as `0x${string}`
const REGISTRY = RH.contracts.identityRegistry as `0x${string}`
const ARB_USDG = documentedTokensOf(ARB)[0].address as `0x${string}`

const FAKE = '0x1111111111111111111111111111111111111111'
const HOMOGLYPH = '0x2222222222222222222222222222222222222222'
const WETH = '0x3333333333333333333333333333333333333333'
const SAME_SYMBOL = '0x7777777777777777777777777777777777777777'
const STEAK = '0x8888888888888888888888888888888888888888'
const AGENT_WALLET = '0x4444444444444444444444444444444444444444'
const FRESH = '0x5555555555555555555555555555555555555555'
const CLONER = '0x6666666666666666666666666666666666666666'
const CARD = 'https://agent.example/.well-known/agent-card.json'

type TokenSpec = { name?: string; symbol?: string; decimals?: number; version?: string; separator?: string; separatorError?: string }

type World = {
  tokens: Record<string, TokenSpec>
  code: Record<string, string>
  nonce: Record<string, number>
  native: Record<string, bigint>
  held: Record<string, number>
  agents: Record<string, { owner: string; uri: string }>
  registryDown?: boolean
  rpcDown?: boolean
  /** What ArbSys.arbChainID() answers; undefined means the precompile is absent (not an Arbitrum chain). */
  arbChainId?: number
  /** ownerOf does not come back at all (a timeout), as opposed to reverting. */
  ownerOfDown?: boolean
  /** These contracts' name/symbol/decimals reads time out. */
  metaDown?: string[]
  /** getCode answers only after this many ms. */
  slowMs?: number
}

const lc = (a: string) => a.toLowerCase()

function world(over: Partial<World> = {}): World {
  const usdgSep = eip712DomainSeparator({ name: 'Global Dollar', version: '1', chainId: RH.evmChainId as number, verifyingContract: USDG })
  const usdcSep = eip712DomainSeparator({ name: 'USD Coin', version: '2', chainId: ARB.evmChainId as number, verifyingContract: USDC })
  return {
    tokens: {
      // USDG has no version(): the proof must come from the candidate list.
      [lc(USDG)]: { name: 'Global Dollar', symbol: 'USDG', decimals: 6, separator: usdgSep },
      [lc(USDC)]: { name: 'USD Coin', symbol: 'USDC', decimals: 6, version: '2', separator: usdcSep },
      [lc(ARB_USDG)]: { name: 'Global Dollar', symbol: 'USDG', decimals: 6, separator: eip712DomainSeparator({ name: 'Global Dollar', version: '1', chainId: ARB.evmChainId as number, verifyingContract: ARB_USDG }) },
      [lc(FAKE)]: { name: 'Global Dollar', symbol: 'USDG', decimals: 6 },
      // Cyrillic DZE in place of the Latin S.
      [lc(HOMOGLYPH)]: { name: 'Gl0bal D0llar', symbol: 'UЅDG', decimals: 6 },
      [lc(WETH)]: { name: 'Wrapped Ether', symbol: 'WETH', decimals: 18 },
      [lc(SAME_SYMBOL)]: { name: 'United States Global Dollars Gold', symbol: 'USDG', decimals: 6 },
      [lc(STEAK)]: { name: 'Steakhouse USDG', symbol: 'steakUSDG', decimals: 18 },
    },
    code: { [lc(USDG)]: '0x60', [lc(USDC)]: '0x60', [lc(FAKE)]: '0x60', [lc(HOMOGLYPH)]: '0x60', [lc(WETH)]: '0x60', [lc(SAME_SYMBOL)]: '0x60', [lc(STEAK)]: '0x60', [lc(REGISTRY)]: '0x60' },
    nonce: { [lc(AGENT_WALLET)]: 13 },
    native: { [lc(AGENT_WALLET)]: 10n ** 15n },
    held: { [lc(AGENT_WALLET)]: 1, [lc(CLONER)]: 1 },
    arbChainId: RH.evmChainId as number,
    agents: {
      '0': { owner: AGENT_WALLET, uri: CARD },
      // A clone: the next token, minted by someone else, pointing at the same card.
      '1': { owner: CLONER, uri: CARD },
    },
    ...over,
  }
}

function client(w: World): ChainClient {
  const revert = (what: string) => Promise.reject(new Error(`execution reverted: ${what}`))
  return {
    async getCode({ address }) {
      if (w.slowMs) await new Promise((r) => setTimeout(r, w.slowMs))
      if (w.rpcDown) throw new Error('rpc down')
      return w.code[lc(address)] ?? '0x'
    },
    async getTransactionCount({ address }) {
      return w.nonce[lc(address)] ?? 0
    },
    async getBalance({ address }) {
      return w.native[lc(address)] ?? 0n
    },
    async readContract({ address, functionName, args }) {
      if (w.rpcDown) throw new Error('rpc down')
      const a = lc(address)
      if (a === '0x0000000000000000000000000000000000000064') {
        return w.arbChainId === undefined ? revert('no ArbSys') : BigInt(w.arbChainId)
      }
      if (a === lc(REGISTRY)) {
        if (w.registryDown) throw new Error('registry down')
        if (functionName === 'balanceOf') return BigInt(w.held[lc(String(args?.[0]))] ?? 0)
        if (w.ownerOfDown) throw new Error('HTTP request failed. Status: 429')
        const id = String(args?.[0])
        const agent = w.agents[id]
        if (!agent) return revert('ERC721NonexistentToken')
        if (functionName === 'ownerOf') return agent.owner
        if (functionName === 'tokenURI') return agent.uri
        return revert(functionName)
      }
      if (w.metaDown?.map(lc).includes(a)) throw new Error('The request took too long to respond.')
      const t = w.tokens[a]
      if (!t) return revert('no code')
      switch (functionName) {
        case 'name':
          return t.name ?? revert('name')
        case 'symbol':
          return t.symbol ?? revert('symbol')
        case 'decimals':
          return t.decimals ?? revert('decimals')
        case 'version':
          return t.version ?? revert('version')
        case 'DOMAIN_SEPARATOR':
          if (t.separatorError) throw new Error(t.separatorError)
          return t.separator ?? revert('DOMAIN_SEPARATOR')
        case 'authorizationState':
          return t.separator ? false : revert('authorizationState')
        case 'balanceOf':
          return 0n
        default:
          return revert(functionName)
      }
    },
  }
}

type Page = { status: number; body?: string; headers?: Record<string, string> }

/** A stand-in for the screened GET: the real URL screen runs first, then the pages answer. */
function web(pages: Record<string, Page>, refuse: Record<string, string> = {}) {
  const calls: string[] = []
  const httpGet = async (url: string): Promise<Fetched | Refused> => {
    const pf = preflight(url)
    if ('refused' in pf) return pf
    if (refuse[url]) return { refused: refuse[url] }
    calls.push(url)
    const p = pages[url]
    if (!p) return { status: 404, headers: new Headers(), body: 'not found' }
    return { status: p.status, headers: new Headers(p.headers ?? {}), body: p.body ?? '' }
  }
  return { httpGet, calls }
}

const card = (registrations: unknown[]) => JSON.stringify({ name: 'An agent', registrations })
const ourCard = () => card([{ chain: RH.caip2, agentId: '0', registry: REGISTRY }])

async function check(q: string, w: World = world(), net = web({ [CARD]: { status: 200, body: ourCard() } }), chainId = 'rhchain') {
  const out = await runEvmPayCheck(q, chainId, { client: client(w), httpGet: net.httpGet, now: () => Date.parse('2026-09-30T12:00:00Z') })
  return out
}

function ok(out: Awaited<ReturnType<typeof check>>): EvmPayCheckResult {
  assert.ok(!('error' in out), `expected a result, got ${JSON.stringify(out)}`)
  return out as EvmPayCheckResult
}

const codes = (r: EvmPayCheckResult) => r.reasons.map((x) => x.code)

beforeEach(() => clearDomainCache())

// ── pure pieces ──────────────────────────────────────────────────────────────────────

test('parseQuery: the four shapes, and nothing else', () => {
  assert.deepEqual(parseQuery(`${RH.caip2}:8004/0`), { kind: 'agent', evmChainId: RH.evmChainId, tokenId: 0n })
  assert.deepEqual(parseQuery('#12'), { kind: 'agent', evmChainId: null, tokenId: 12n })
  assert.deepEqual(parseQuery('agent #7'), { kind: 'agent', evmChainId: null, tokenId: 7n })
  assert.equal(parseQuery(`  ${USDG}  `)?.kind, 'address')
  assert.equal(parseQuery('https://seller.example/api/tool')?.kind, 'x402')
  assert.equal(parseQuery('http://seller.example/api/tool'), null, 'plain http is not read')
  assert.equal(parseQuery('0x1234'), null)
  assert.equal(parseQuery('USDG'), null)
})

test('looksLike: a symbol or name that presents as the settlement dollar, folded for homoglyphs', () => {
  const usdg = { symbol: 'USDG', name: 'Global Dollar' }
  assert.equal(looksLike(usdg, { symbol: 'USDG', name: 'Totally Real' }), true)
  assert.equal(looksLike(usdg, { symbol: 'GD', name: 'Global Dollar' }), true)
  assert.equal(looksLike(usdg, { symbol: 'UЅDG', name: null }), true, 'Cyrillic S')
  assert.equal(looksLike(usdg, { symbol: 'USDG.e', name: null }), true)
  assert.equal(looksLike(usdg, { symbol: 'US0G', name: null }), false, 'a different letter is a different token, not a lookalike of this one')
  assert.equal(looksLike(usdg, { symbol: 'WETH', name: 'Wrapped Ether' }), false)
  assert.equal(looksLike({ symbol: 'USDC', name: 'USD Coin' }, { symbol: 'U$DC', name: null }), true)
  assert.equal(fold('ＵＳＤＧ'), 'usdg', 'full-width folds through NFKC')
})

test('lookalikeTier: a copy, a same-symbol token, and one that only mentions the name are told apart', () => {
  const usdg = { symbol: 'USDG', name: 'Global Dollar' }
  assert.equal(lookalikeTier(usdg, { symbol: 'USDG', name: 'Global Dollar' }), 'impersonation')
  assert.equal(lookalikeTier(usdg, { symbol: 'U\u0405DG', name: 'Gl0bal D0llar' }), 'impersonation')
  assert.equal(lookalikeTier(usdg, { symbol: 'USDG', name: 'United States Global Dollars Gold' }), 'same_symbol')
  assert.equal(lookalikeTier(usdg, { symbol: 'steakUSDG', name: 'Steakhouse USDG' }), 'similar')
  assert.equal(lookalikeTier(usdg, { symbol: 'WETH', name: 'Wrapped Ether' }), null)
  // Arbitrum's bridged USDC.e is a real, different token: same symbol, never "impersonation".
  assert.equal(lookalikeTier({ symbol: 'USDC', name: 'USD Coin' }, { symbol: 'USDC', name: 'USD Coin (Arb1)' }), 'same_symbol')
})

test('cardClaims: both registration shapes, and a file that lists someone else', () => {
  const want = { caip2: RH.caip2, registry: REGISTRY, tokenId: '0' }
  assert.equal(cardClaims({ registrations: [{ chain: RH.caip2, registry: REGISTRY, agentId: '0' }] }, want), 'claims')
  assert.equal(cardClaims({ registrations: [{ agentId: 0, agentRegistry: `${RH.caip2}:${REGISTRY.toUpperCase().replace('0X', '0x')}` }] }, want), 'claims')
  assert.equal(cardClaims({ registrations: [{ chain: RH.caip2, registry: REGISTRY, agentId: '0' }] }, { ...want, tokenId: '1' }), 'does_not_claim')
  assert.equal(cardClaims({ registrations: [] }, want), 'unconfirmed')
  assert.equal(cardClaims(null, want), 'unconfirmed')

  // Our own registration file, read the way a buyer's check reads anyone's: it claims every id it lists in the ERC-8004
  // form it publishes (agentRegistry, read before chain and registry), and no id it does not list.
  const ours = JSON.parse(readFileSync(new URL('../../../public/.well-known/agent-card.json', import.meta.url), 'utf8')) as {
    registrations: { chain: string; registry: string; agentId: number }[]
  }
  for (const r of ours.registrations) {
    assert.equal(cardClaims(ours, { caip2: r.chain, registry: r.registry, tokenId: String(r.agentId) }), 'claims', `${r.chain} #${r.agentId}`)
  }
  // Celo #9759 resolves to our Celo registration file since its owner's setAgentURI of 2026-11-19, so that file claims
  // it, in the agentRegistry form alone, and the card does not.
  const celo = getChainById('celo') as ChainDescriptor
  const onCelo = { caip2: celo.caip2, registry: celo.contracts.identityRegistry as string }
  const celoFile = JSON.parse(readFileSync(new URL('../../../public/.well-known/celo-8004.json', import.meta.url), 'utf8')) as Record<string, unknown>
  assert.equal(cardClaims(celoFile, { ...onCelo, tokenId: '9759' }), 'claims')
  assert.equal(cardClaims(celoFile, { ...onCelo, tokenId: '1' }), 'does_not_claim')
  assert.equal(cardClaims(ours, { ...onCelo, tokenId: '9759' }), 'does_not_claim')
  assert.equal(cardClaims(ours, { ...onCelo, tokenId: '1' }), 'does_not_claim')
  // And it claims exactly the agents of ours whose token points at it, testnets included (Robinhood Chain testnet #0),
  // and not Arc testnet #849980, whose tokenURI is its own Meridian metadata, nor a former agent (Base #73232, Arbitrum
  // One #1259), so the bidirectional check a buyer or an explorer runs holds in both directions.
  const SELF = 'https://a-identity.xyz/.well-known/agent-card.json'
  const on = (id: string) => {
    const c = getChainById(id) as ChainDescriptor
    return { caip2: c.caip2, registry: c.contracts.identityRegistry as string }
  }
  let claimed = 0
  for (const p of PROVENANCE) {
    if (p.agent) {
      const expected = p.agent.tokenUri === SELF ? 'claims' : 'does_not_claim'
      if (expected === 'claims') claimed += 1
      assert.equal(cardClaims(ours, { ...on(p.chain), tokenId: p.agent.tokenId }), expected, `our agent ${p.chain} #${p.agent.tokenId}`)
    }
    if (p.formerAgent) assert.equal(cardClaims(ours, { ...on(p.chain), tokenId: p.formerAgent.tokenId }), 'does_not_claim', `former agent ${p.chain} #${p.formerAgent.tokenId}`)
  }
  assert.equal(cardClaims(ours, { ...on('rhchain-testnet'), tokenId: '0' }), 'claims')
  assert.equal(cardClaims(ours, { ...on('arc'), tokenId: '849980' }), 'does_not_claim')
  // Every other registration is one of those agents; the X Layer one is the oracle's OKX.AI listing, which no ledger entry records.
  const xlayer = on('xlayer').caip2
  assert.equal(claimed, ours.registrations.filter((r) => r.chain !== xlayer).length, 'the card registers a token that is no agent of ours in the ledger')
})

test('readChallenge: the v2 header wins, the v1 body still reads', () => {
  const v2 = { x402Version: 2, accepts: [{ network: RH.caip2 }] }
  const h = new Headers({ 'payment-required': Buffer.from(JSON.stringify(v2)).toString('base64') })
  assert.equal(readChallenge(h, '')?.x402Version, 2)
  assert.equal(readChallenge(new Headers(), JSON.stringify({ x402Version: 1, accepts: [{ network: RH.id }] }))?.accepts.length, 1)
  assert.equal(readChallenge(new Headers(), '<html>'), null)
})

/** Values JSON can carry that String() or Number() cannot take: an object whose text form is not a function, alone and in a list. */
const NO_TEXT_FORM = ['{"toString":1,"valueOf":1}', '{"toString":"x","valueOf":null}', '[{"toString":1,"valueOf":1}]']
const nestedList = (levels: number) => `${'['.repeat(levels)}${']'.repeat(levels)}`

test('readChallenge: a field with no number form is no version, and a document past the nesting limit is no challenge', () => {
  const read = (text: string) => [readChallenge(new Headers(), text), readChallenge(new Headers({ 'payment-required': Buffer.from(text).toString('base64') }), '')]
  for (const value of [...NO_TEXT_FORM, '{}', '"two"', 'null', nestedList(60)]) {
    for (const ch of read(`{"x402Version":${value},"accepts":[{"network":"${RH.caip2}"}]}`)) {
      assert.equal(ch?.accepts.length, 1, value.slice(0, 40))
      // Number() reads null and an empty list as 0, as it always did here.
      assert.ok(ch?.x402Version === null || ch?.x402Version === 0, `${value.slice(0, 40)} read as ${ch?.x402Version}`)
    }
  }
  for (const levels of [MAX_JSON_DEPTH, 20_000]) assert.deepEqual(read(`{"x402Version":2,"accepts":[],"extra":${nestedList(levels)}}`), [null, null], `${levels} levels below the document`)
  for (const ch of read(`{"x402Version":2,"accepts":[],"extra":${nestedList(MAX_JSON_DEPTH - 1)}}`)) assert.equal(ch?.x402Version, 2)
})

test('cardClaims: an id or a chain with no text form claims nothing, and the rest of the file is still read', () => {
  const want = { caip2: RH.caip2, registry: REGISTRY, tokenId: '0' }
  const ours = { chain: RH.caip2, registry: REGISTRY, agentId: '0' }
  for (const text of NO_TEXT_FORM) {
    const odd = JSON.parse(text) as unknown
    for (const field of ['agentId', 'chain', 'registry'] as const) {
      assert.equal(cardClaims({ registrations: [{ ...ours, [field]: odd }] }, want), 'does_not_claim', `${field}: ${text}`)
      assert.equal(cardClaims({ registrations: [{ ...ours, [field]: odd }, ours] }, want), 'claims', `${field}: ${text}`)
    }
  }
})

test('payCheckChains: Robinhood Chain and Arbitrum One qualify, a testnet does not', () => {
  const ids = payCheckChains([RH, ARB, getChainById('rhchain-testnet') as ChainDescriptor]).map((c) => c.id)
  assert.deepEqual(ids, ['rhchain', 'arbitrum'])
})

// ── tokens ───────────────────────────────────────────────────────────────────────────

test('the real USDG, with its domain proven against the live separator, is the only token called real', async () => {
  const r = ok(await check(USDG))
  assert.equal(r.kind, 'token')
  assert.equal(r.verdict, 'safe')
  assert.equal(r.headline, 'This is the real USDG')
  assert.deepEqual(codes(r), ['CANONICAL_TOKEN', 'DOMAIN_PROVEN'])
  assert.equal(r.canonical.domainProven, true)
  assert.equal(r.canonical.domainVersion, '1')
  assert.equal(r.token?.canonical, true)
})

test('the chain proves it is an Arbitrum chain from its own ArbSys precompile, and a chain without one says nothing', async () => {
  const r = ok(await check(USDG))
  assert.deepEqual(r.arbitrum, { arbSys: '0x0000000000000000000000000000000000000064', arbChainId: RH.evmChainId, matches: true })
  const none = ok(await check(USDG, world({ arbChainId: undefined })))
  assert.equal(none.arbitrum, null)
})

test('the real USDG with an unprovable domain is "Could not verify", never safe', async () => {
  const w = world()
  w.tokens[lc(USDG)] = { ...w.tokens[lc(USDG)], separator: '0x' + 'ab'.repeat(32) }
  const r = ok(await check(USDG, w))
  assert.equal(r.verdict, 'unknown')
  assert.equal(r.headline, 'Could not verify')
  assert.ok(codes(r).includes('DOMAIN_UNVERIFIED'))
  assert.equal(r.canonical.domainProven, false)
  assert.ok(r.canonical.unproven)
})

test('an impostor calling itself Global Dollar / USDG: do not pay, and the real address is named', async () => {
  const r = ok(await check(FAKE))
  assert.equal(r.verdict, 'dont_pay')
  assert.equal(r.headline, "Not the real USDG. Don't pay with it")
  assert.deepEqual(codes(r), ['NOT_CANONICAL_TOKEN'])
  assert.ok(r.reasons[0].text.includes(USDG), 'the answer names where the real USDG is')
  assert.equal(r.token?.lookalike, true)
})

test('a homoglyph impostor is caught too', async () => {
  const r = ok(await check(HOMOGLYPH))
  assert.equal(r.verdict, 'dont_pay')
  assert.deepEqual(codes(r), ['NOT_CANONICAL_TOKEN'])
})

test('the same symbol under another name: do not pay with it, and never called a fake', async () => {
  const r = ok(await check(SAME_SYMBOL))
  assert.equal(r.verdict, 'dont_pay')
  assert.equal(r.headline, 'Not the USDG Robinhood Chain settles in')
  assert.equal(r.token?.tier, 'same_symbol')
  assert.doesNotMatch(r.reasons[0].text, /fake|copies/i)
})

test('a token that only mentions USDG is a be-careful, not a do-not-pay', async () => {
  const r = ok(await check(STEAK))
  assert.equal(r.verdict, 'careful')
  assert.equal(r.token?.tier, 'similar')
  assert.deepEqual(codes(r), ['NOT_CANONICAL_TOKEN'])
})

test('a failed domain proof never echoes the RPC error, which can carry a provider key', async () => {
  const w = world()
  w.tokens[lc(USDG)] = { ...w.tokens[lc(USDG)], separatorError: 'HTTP request failed. URL: https://rpc.example/v2/SECRETKEY123' }
  const r = ok(await check(USDG, w))
  assert.equal(r.verdict, 'unknown')
  assert.doesNotMatch(JSON.stringify(r), /SECRETKEY123|rpc\.example/)
})

test('an unrelated token is flagged as not the settlement dollar, not as a fake', async () => {
  const r = ok(await check(WETH))
  assert.equal(r.verdict, 'careful')
  assert.deepEqual(codes(r), ['OTHER_TOKEN'])
})

// ── payees ───────────────────────────────────────────────────────────────────────────

test('a wallet holding a registered agent: identity, labeled as identity and not a review', async () => {
  const r = ok(await check(AGENT_WALLET))
  assert.equal(r.kind, 'address')
  assert.equal(r.verdict, 'safe')
  assert.equal(r.headline, 'A registered agent')
  assert.deepEqual(codes(r), ['AGENT_OWNER', 'IDENTITY_NOT_A_REVIEW'])
  assert.equal(r.account?.agentsHeld, 1)
  assert.equal(r.account?.nonce, 13)
})

test('an unused, unregistered address: be careful, and say a typo looks like this', async () => {
  const r = ok(await check(FRESH))
  assert.equal(r.verdict, 'careful')
  assert.deepEqual(codes(r).sort(), ['PAYEE_UNREGISTERED', 'UNUSED_ADDRESS'])
})

test('an unreadable registry is unknown, never a registration', async () => {
  const r = ok(await check(AGENT_WALLET, world({ registryDown: true })))
  assert.equal(r.verdict, 'unknown')
  assert.ok(codes(r).includes('REGISTRY_UNREADABLE'))
  assert.equal(r.account?.agentsHeld, null)
})

test('the zero address is a do-not-pay', async () => {
  const r = ok(await check('0x0000000000000000000000000000000000000000'))
  assert.equal(r.verdict, 'dont_pay')
  assert.deepEqual(codes(r), ['ZERO_ADDRESS'])
})

test('a chain that cannot be read is a 502, not a verdict', async () => {
  const out = await check(FRESH, world({ rpcDown: true }))
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 502)
})

// ── agent ids ────────────────────────────────────────────────────────────────────────

test('agent #0 whose registration file lists it back is registered', async () => {
  const r = ok(await check(`${RH.caip2}:8004/0`))
  assert.equal(r.kind, 'agent')
  assert.equal(r.verdict, 'safe')
  assert.equal(r.headline, 'Agent #0 is registered')
  assert.deepEqual(codes(r), ['REGISTERED_AGENT', 'CARD_CLAIMS_ID', 'IDENTITY_NOT_A_REVIEW'])
  assert.equal(r.agent?.owner, AGENT_WALLET)
  assert.equal(r.agent?.card, 'claims')
})

test('a clone that points at someone else\'s registration file is caught', async () => {
  const r = ok(await check('#1'))
  assert.equal(r.verdict, 'careful')
  assert.ok(codes(r).includes('CARD_DOES_NOT_CLAIM'))
  assert.equal(r.agent?.owner, CLONER)
})

test('an agent id the registry does not have: do not pay whoever presents it', async () => {
  const r = ok(await check('#999'))
  assert.equal(r.verdict, 'dont_pay')
  assert.deepEqual(codes(r), ['AGENT_NOT_FOUND'])
})

test('a CAIP id for another chain this check serves is read on that chain', async () => {
  const w = world()
  w.agents['5'] = { owner: AGENT_WALLET, uri: 'ipfs://not-fetched' }
  const r = ok(await check(`${ARB.caip2}:8004/5`, w))
  assert.equal(r.chain.id, 'arbitrum')
  assert.equal(r.canonical.symbol, 'USDC')
  assert.ok(codes(r).includes('CARD_UNCONFIRMED'))
})

test('a CAIP id for a chain this check does not serve is refused, not read off another registry', async () => {
  const out = await check('eip155:999999:8004/0')
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 400)
})

// ── x402 links ───────────────────────────────────────────────────────────────────────

const SELLER = 'https://seller.example/api/tool'

function challenge(offer: Record<string, unknown>, others: Record<string, unknown>[] = []): Page {
  const body = { x402Version: 2, accepts: [offer, ...others] }
  return { status: 402, headers: { 'payment-required': Buffer.from(JSON.stringify(body)).toString('base64') }, body: JSON.stringify(body) }
}

const goodOffer = (over: Record<string, unknown> = {}) => ({
  scheme: 'exact',
  network: RH.caip2,
  asset: USDG,
  payTo: AGENT_WALLET,
  amount: '21000',
  extra: { name: 'Global Dollar', version: '1', chainId: RH.evmChainId, verifyingContract: USDG },
  ...over,
})

test('a challenge asking for real USDG, with its proven domain, paying a registered agent', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer()) })))
  assert.equal(r.kind, 'x402')
  assert.equal(r.verdict, 'safe')
  assert.equal(r.headline, 'Real USDG, paid to a registered agent')
  assert.deepEqual(codes(r), ['CHALLENGE_CANONICAL_ASSET', 'DOMAIN_PROVEN', 'AGENT_OWNER', 'IDENTITY_NOT_A_REVIEW'])
  assert.equal(r.challenge?.onThisChain?.amount, '21000')
  assert.equal(r.address, AGENT_WALLET)
})

test('a challenge asking for a fake USDG is refused and names the real one', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer({ asset: FAKE, extra: { name: 'Global Dollar', version: '1' } })) })))
  assert.equal(r.verdict, 'dont_pay')
  assert.ok(codes(r).includes('CHALLENGE_WRONG_ASSET'))
  const wrong = r.reasons.find((x) => x.code === 'CHALLENGE_WRONG_ASSET')!
  assert.ok(wrong.text.includes(USDG))
})

test('a challenge handing the buyer the wrong signing domain is refused', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer({ extra: { name: 'Global Dollar', version: '2' } })) })))
  assert.equal(r.verdict, 'dont_pay')
  assert.ok(codes(r).includes('DOMAIN_MISMATCH'))
})

test('a challenge that pays an unregistered wallet is a be-careful', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer({ payTo: FRESH })) })))
  assert.equal(r.verdict, 'careful')
  assert.ok(codes(r).includes('PAYEE_UNREGISTERED'))
})

// ── known compromised ────────────────────────────────────────────────────────────────

test('a check of a retired address or a sweep recipient answers dont_pay with the evidence, before any read and whatever it holds', async () => {
  const known = [...RETIRED_COMPROMISED.map((r) => ({ address: r.checksum, label: r.label, evidence: r.evidence })), ...SWEEP_RECIPIENTS]
  for (const k of known) {
    for (const spelled of [k.address, k.address.toLowerCase()]) {
      // It holds an agent and looks like any registered wallet: that is exactly what the old answer called safe.
      const w = world({ held: { [lc(spelled)]: 1 }, nonce: { [lc(spelled)]: 17 } })
      for (const chainId of ['rhchain', 'arbitrum']) {
        const r = ok(await check(spelled, w, web({}), chainId))
        assert.equal(r.verdict, 'dont_pay', `${spelled} on ${chainId}`)
        assert.equal(r.headline, "Flagged address. Don't pay")
        assert.deepEqual(codes(r), ['KNOWN_COMPROMISED'])
        assert.ok(r.reasons[0].text.includes(k.label))
        assert.ok(r.reasons[0].text.includes(k.evidence), 'what A-Identity says of the address is in the answer')
        assert.match(r.reasons[0].text, /A-Identity does not vouch for it\. Do not pay or fund it\.$/)
        assert.doesNotMatch(r.reasons[0].text, /0x[0-9a-f]{64}|compromis|someone else|sweep/i, 'the answer gives no reason and names no transaction')
      }
    }
  }
})

test('an agent held by a retired address, and a challenge that pays one, answer dont_pay too', async () => {
  const retired = RETIRED_COMPROMISED[0].checksum
  const held = ok(await check('#0', world({ agents: { '0': { owner: retired, uri: CARD } } })))
  assert.equal(held.verdict, 'dont_pay')
  assert.ok(codes(held).includes('KNOWN_COMPROMISED'))
  assert.match(held.reasons.find((x) => x.code === 'KNOWN_COMPROMISED')!.text, /^This agent is held by a flagged address\./)
  const pays = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer({ payTo: RETIRED_COMPROMISED[1].address })) })))
  assert.equal(pays.verdict, 'dont_pay')
  assert.equal(pays.headline, "Flagged address. Don't pay")
  assert.ok(codes(pays).includes('KNOWN_COMPROMISED'))
  assert.equal(pays.account, null, 'nothing about the payee is read: what is known is the answer')
  // Anyone else is answered as before.
  assert.equal(ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer()) }))).verdict, 'safe')
})

test('a challenge that only asks for payment elsewhere says so', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer({ network: 'eip155:1' })) })))
  assert.equal(r.verdict, 'unknown')
  assert.deepEqual(codes(r), ['CHALLENGE_OTHER_CHAIN'])
  assert.equal(r.challenge?.onThisChain, null)
})

test('a challenge that pays a retired address or a sweep recipient only on another chain still answers dont_pay', async () => {
  const known = [...RETIRED_COMPROMISED.map((r) => ({ address: r.checksum, label: r.label })), ...SWEEP_RECIPIENTS]
  for (const k of known) {
    for (const spelled of [k.address, k.address.toLowerCase()]) {
      const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer({ network: 'eip155:137', payTo: spelled })) })))
      assert.equal(r.verdict, 'dont_pay', spelled)
      assert.equal(r.headline, "Flagged address. Don't pay")
      assert.deepEqual(codes(r), ['KNOWN_COMPROMISED', 'CHALLENGE_OTHER_CHAIN'])
      assert.match(r.reasons[0].text, /^It pays a flagged address\./)
      assert.ok(r.reasons[0].text.includes(k.label))
      assert.equal(r.challenge?.onThisChain, null)
    }
  }
  // Beside an honest offer on this chain, it still condemns the challenge: the seller names that payee.
  const mixed = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer(), [goodOffer({ network: 'eip155:137', payTo: RETIRED_COMPROMISED[0].address })]) })))
  assert.equal(mixed.verdict, 'dont_pay')
  assert.equal(mixed.headline, "Flagged address. Don't pay")
  assert.ok(codes(mixed).includes('KNOWN_COMPROMISED'))
})

test('the v1 network slug is matched too', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: { status: 402, body: JSON.stringify({ x402Version: 1, accepts: [goodOffer({ network: RH.id })] }) } })))
  assert.equal(r.verdict, 'safe')
})

test('a link that is not a 402 is an input error', async () => {
  const out = await check(SELLER, world(), web({ [SELLER]: { status: 200, body: 'hello' } }))
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 400)
})

test('a link the screened GET refuses is an input error, and nothing is read', async () => {
  const net = web({ [SELLER]: challenge(goodOffer()) }, { [SELLER]: 'That link resolves to a private network, so it is not read.' })
  const out = await check(SELLER, world(), net)
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 400)
  assert.match(out.error, /private network/)
  assert.equal(net.calls.length, 0)
})

test('a literal IP link is refused before any request', async () => {
  const net = web({})
  const out = await check('https://127.0.0.1/admin', world(), net)
  assert.ok('error' in out)
  assert.equal(net.calls.length, 0)
})

test('a redirect is reported with its target host and not followed', async () => {
  const out = await check(SELLER, world(), web({ [SELLER]: { status: 302, headers: { location: 'https://elsewhere.example/pay' } } }))
  assert.ok('error' in out)
  assert.match(out.error, /elsewhere\.example/)
})

// ── a read that did not come back is never a verdict ─────────────────────────────

test('isRevert: a contract saying no is an answer, a transport failure is not', () => {
  assert.equal(isRevert(new Error('execution reverted: ERC721NonexistentToken')), true)
  assert.equal(isRevert({ name: 'ContractFunctionExecutionError', message: 'x', cause: { name: 'ContractFunctionRevertedError', message: 'y' } }), true)
  assert.equal(isRevert(new Error('HTTP request failed. Status: 429')), false)
  assert.equal(isRevert(new Error('The request took too long to respond.')), false)
})

test('an agent read that times out says nothing was decided, never "no such agent"', async () => {
  const out = await check('#0', world({ ownerOfDown: true }))
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 502)
  assert.match(out.error, /nothing was decided/)
})

test('a lookalike whose symbol() times out is not waved through as a wallet', async () => {
  const out = await check(FAKE, world({ metaDown: [FAKE] }))
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 502)
})

test('a check that runs past its deadline answers nothing was decided', async () => {
  const out = await runEvmPayCheck(FRESH, 'rhchain', { client: client(world({ slowMs: 200 })), httpGet: web({}).httpGet, deadlineMs: 50 })
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 502)
  assert.match(out.error, /did not answer within/)
})

// ── a dollar the issuer documents, on a chain we settle in another ───────────────────

test('Paxos USDG on Arbitrum One is the real USDG, and the answer says our rail there settles in USDC', async () => {
  const r = ok(await check(ARB_USDG, world(), web({}), 'arbitrum'))
  assert.equal(r.verdict, 'safe')
  assert.equal(r.headline, 'This is the real USDG')
  assert.deepEqual(codes(r), ['DOCUMENTED_TOKEN', 'DOMAIN_PROVEN'])
  assert.match(r.reasons[0].text, /Paxos/)
  assert.match(r.reasons[0].text, /USDC/)
})

test('a copy of USDG on Arbitrum One is named against the USDG Paxos documents there', async () => {
  const r = ok(await check(FAKE, world(), web({}), 'arbitrum'))
  assert.equal(r.verdict, 'dont_pay')
  assert.equal(r.headline, "Not the real USDG. Don't pay with it")
  assert.ok(r.reasons[0].text.includes(ARB_USDG))
})

// ── challenges that hide something ───────────────────────────────────────────────────

test('a challenge with an honest offer and a lookalike one is judged by the lookalike', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer(), [goodOffer({ asset: FAKE })]) })))
  assert.equal(r.verdict, 'dont_pay')
  assert.ok(codes(r).includes('CHALLENGE_WRONG_ASSET'))
  assert.ok(codes(r).includes('CHALLENGE_SEVERAL_OFFERS'))
  assert.equal(r.challenge?.offersOnThisChain, 2)
})

test('a challenge that names the right token but no signing domain is a be-careful', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer({ extra: {} })) })))
  assert.equal(r.verdict, 'careful')
  assert.ok(codes(r).includes('CHALLENGE_NO_DOMAIN'))
})

test('a challenge that pays a token contract is refused under its own code', async () => {
  const r = ok(await check(SELLER, world(), web({ [SELLER]: challenge(goodOffer({ payTo: WETH })) })))
  assert.equal(r.verdict, 'dont_pay')
  assert.ok(codes(r).includes('PAYEE_IS_TOKEN_CONTRACT'))
})

test('an offer with fields that have no text or number form is answered, not thrown on', async () => {
  const page = (text: string): Page => ({ status: 402, body: text })
  const run = async (text: string) => ok(await check(SELLER, world(), web({ [SELLER]: page(text) })))
  const good = JSON.stringify(goodOffer())
  for (const odd of NO_TEXT_FORM) {
    // Beside a good offer, an offer whose network cannot be read is on no chain we check.
    const beside = await run(`{"x402Version":${odd},"accepts":[{"network":${odd},"payTo":${odd}},${good}]}`)
    assert.equal(beside.verdict, 'safe', odd)
    assert.equal(beside.challenge?.offers, 2)
    assert.equal(beside.challenge?.offersOnThisChain, 1)
    assert.deepEqual(beside.challenge?.networks, [RH.caip2])
    // Alone, it asks for payment on no named network.
    const alone = await run(`{"accepts":[{"network":${odd}}]}`)
    assert.equal(alone.verdict, 'unknown', odd)
    assert.match(alone.reasons[0].text, /^It asks for payment on no named network, /)
    // On this chain, an amount or a signing chain that cannot be read is no amount and the wrong chain.
    const amount = await run(`{"accepts":[${JSON.stringify(goodOffer({ amount: 'HERE' })).replace('"HERE"', odd)}]}`)
    assert.equal(amount.challenge?.onThisChain?.amount, null, odd)
    assert.equal(amount.verdict, 'safe', 'the token, the domain and the payee were all read')
    const domain = await run(`{"accepts":[${JSON.stringify(goodOffer({ extra: { name: 'Global Dollar', version: '1', chainId: 'HERE' } })).replace('"HERE"', odd)}]}`)
    assert.equal(domain.verdict, 'dont_pay', odd)
    assert.ok(codes(domain).includes('DOMAIN_MISMATCH'), odd)
  }
  // A document nested past the limit carries no challenge, which the check has words for.
  const deep = await check(SELLER, world(), web({ [SELLER]: page(`{"x402Version":2,"accepts":[${good}],"extra":${nestedList(20_000)}}`) }))
  assert.ok('error' in deep)
  assert.deepEqual([deep.httpStatus, deep.error], [400, 'That link answered 402 but carries no x402 challenge (no accepts list).'])
})

test('a registration file nested past the limit is not read, and the agent is not called a clone for it', async () => {
  const withNested = async (levels: number) => ok(await check('#0', world(), web({ [CARD]: { status: 200, body: ourCard().replace(/\}$/, `,"extra":${nestedList(levels)}}`) } })))
  assert.equal((await withNested(MAX_JSON_DEPTH - 1)).agent?.card, 'claims')
  for (const levels of [MAX_JSON_DEPTH, 20_000]) {
    const r = await withNested(levels)
    assert.deepEqual([r.agent?.card, r.verdict], ['unconfirmed', 'safe'], `${levels} levels below the file`)
    assert.deepEqual(codes(r), ['REGISTERED_AGENT', 'CARD_UNCONFIRMED', 'IDENTITY_NOT_A_REVIEW'])
  }
})

test('ten offers on this chain are all checked; of a longer list ten are, what is wrong on its face first, and the answer is never "looks right"', async () => {
  const run = async (offers: Record<string, unknown>[]) => {
    const w = world()
    return ok(await check(SELLER, w, web({ [SELLER]: challenge(offers[0], offers.slice(1)) })))
  }
  const copies = (n: number, over: Record<string, unknown> = {}) => Array.from({ length: n }, () => goodOffer(over))

  const ten = await run(copies(10))
  assert.equal(ten.verdict, 'safe')
  assert.equal(ten.headline, 'Real USDG, paid to a registered agent')
  assert.equal(ten.challenge?.offersOnThisChain, 10)
  assert.ok(codes(ten).includes('CHALLENGE_SEVERAL_OFFERS'))
  assert.ok(!codes(ten).includes('CHALLENGE_TOO_MANY_OFFERS'))

  const eleven = await run(copies(11))
  assert.equal(eleven.verdict, 'careful')
  assert.equal(eleven.headline, 'Be careful')
  assert.equal(eleven.challenge?.offersOnThisChain, 11, 'the count is the count, not how many were read')
  assert.ok(!codes(eleven).includes('CHALLENGE_SEVERAL_OFFERS'))
  assert.equal(
    eleven.reasons.find((x) => x.code === 'CHALLENGE_TOO_MANY_OFFERS')?.text,
    `It offers 11 ways to pay on ${RH.name}, more than this check reads. 10 of them were checked, starting with any that ask for another token or pay the zero address, and this answer is about the riskiest of those, or about a flagged payee, which is looked for in every offer.`,
  )

  // Offers on other chains are not counted: only the ones this check would read are.
  assert.equal((await run([...copies(10), ...copies(5, { network: 'eip155:137' })])).verdict, 'safe')
  // Another token and the zero address show without a chain read, so they decide the answer
  // wherever in the list they stand.
  for (const [over, code] of [
    [{ asset: FAKE }, 'CHALLENGE_WRONG_ASSET'],
    [{ asset: 7 }, 'CHALLENGE_WRONG_ASSET'],
    [{ asset: `0X${USDG.slice(2)}` }, 'CHALLENGE_WRONG_ASSET'],
    [{ payTo: '0x0000000000000000000000000000000000000000' }, 'ZERO_ADDRESS'],
  ] as const) {
    const last = await run([...copies(40), goodOffer(over)])
    assert.equal(last.verdict, 'dont_pay', code)
    assert.ok(codes(last).includes(code), code)
    assert.ok(codes(last).includes('CHALLENGE_TOO_MANY_OFFERS'), code)
  }
  // The rest keep their order: the tenth is read, the eleventh is not.
  const wrongDomain = goodOffer({ extra: { name: 'Global Dollar', version: '2' } })
  assert.equal((await run([...copies(9), wrongDomain, ...copies(5)])).verdict, 'dont_pay')
  assert.equal((await run([...copies(10), wrongDomain, ...copies(4)])).verdict, 'careful')
  // Only an offer the check itself calls wrong goes before them. It reads no address in a capital 0X.
  const noAddress = goodOffer({ payTo: `0X${'0'.repeat(40)}` })
  assert.equal((await run([goodOffer(), noAddress])).verdict, 'safe')
  assert.equal((await run([...copies(9), wrongDomain, noAddress])).verdict, 'dont_pay')
  // A list that is read whole is read as it stands: of two offers as bad as each other, the first is named.
  const two = codes(await run([wrongDomain, goodOffer({ asset: FAKE })]))
  assert.deepEqual([two.includes('DOMAIN_MISMATCH'), two.includes('CHALLENGE_WRONG_ASSET')], [true, false])
  // A flagged payee is looked for in every offer, however far down the list.
  const flagged = await run([...copies(40), goodOffer({ payTo: RETIRED_COMPROMISED[0].address })])
  assert.equal(flagged.verdict, 'dont_pay')
  assert.equal(flagged.headline, "Flagged address. Don't pay")
  assert.ok(codes(flagged).includes('KNOWN_COMPROMISED'))
})

test('a long list of offers costs the reads of ten', async () => {
  const reads = async (offers: number) => {
    const w = world()
    const real = client(w)
    let calls = 0
    const counting = new Proxy(real, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver) as unknown
        if (typeof value !== 'function') return value
        return (...args: unknown[]) => {
          calls += 1
          return (value as (...a: unknown[]) => unknown).apply(target, args)
        }
      },
    })
    clearDomainCache()
    const net = web({ [SELLER]: challenge(goodOffer(), Array.from({ length: offers - 1 }, () => goodOffer())) })
    ok(await runEvmPayCheck(SELLER, 'rhchain', { client: counting, httpGet: net.httpGet, now: () => Date.parse('2026-09-30T12:00:00Z') }))
    return calls
  }
  const [one, ten, many] = [await reads(1), await reads(10), await reads(150)]
  assert.ok(ten > one, `${one} reads for one offer, ${ten} for ten`)
  assert.equal(many, ten)
})

// ── the edges ────────────────────────────────────────────────────────────────────────

test('garbage input is a 400 that says what to paste', async () => {
  const out = await check('hello there')
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 400)
  assert.match(out.error, /agent id/)
})

test('a chain with no pay check is a 404', async () => {
  const out = await check(USDG, world(), web({}), 'rhchain-testnet')
  assert.ok('error' in out)
  assert.equal(out.httpStatus, 404)
})
