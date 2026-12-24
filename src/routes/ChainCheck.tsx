import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import { AnswerFloor, AnswerRegion, Checked, Facts, NextStep, Reading, ReasonList } from '../components/check/AnswerPanel'
import CheckStage from '../components/check/CheckStage'
import Examples, { type Example } from '../components/check/Examples'
import ForAgents from '../components/check/ForAgents'
import Meanings, { type Meaning } from '../components/check/Meanings'
import Networks from '../components/check/Networks'
import { sentence } from '../components/check/format'
import { closeKeyboard, tokenIsIn, useAnswerFocus, useKeepInView } from '../components/check/gateMotion'
import { GATE_OF, TONE_ICON, VERDICTS, type Tone, type Verdict } from '../components/check/tones'
import { AddressField } from '../components/site/AddressField'
import { Band, Split } from '../components/site/Band'
import { CopyButton } from '../components/site/CopyButton'
import { Fold, Folds } from '../components/site/Fold'
import { type GateState } from '../components/site/Gate'
import { named, networkOf, plainHeadline, plainReason, plainTrouble, type CheckFacts } from '../components/check/plain'
import Reach from '../components/check/Reach'
import { Button } from '../components/ui/button'
import { apiFetch, readJson } from '../lib/api'
import { isAlgorandQuery } from '../lib/check-query'
import { ago, short } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'

/**
 * /check/robinhood and /check/arbitrum: before an agent pays on an Arbitrum chain, is the
 * dollar the real one, and is the payee a registered agent? Paste a token, a wallet, an agent
 * id or an x402 link. The verdict is computed by the backend (GET /api/<slug>/check, see
 * mcp/src/evm-pay-check/check.ts); this page presents it and never upgrades or softens it.
 *
 * /check is the front door to the checks: this page on Arbitrum One, with its own title and
 * address. It used to be the Algorand check, so a link that only that check can read goes on
 * to /check/algorand with its query kept (lib/check-query.ts).
 *
 * The page is the gate: what goes into the field on the left rolls along the rail into the gate
 * on the right. The gate, the colour of the stage and the floor under it give the answer; below
 * that come real things to try, what the answers mean, the details, and the same check for an
 * agent. All check pages have this order.
 *
 * The URL is the state (?q=), the first render never depends on it so it matches the
 * prerendered snapshot, and the check starts in an effect after.
 */

export type PayCheckSlug = 'robinhood' | 'arbitrum'

type Result = {
  query: string
  chain: { id: string; name: string; caip2: string }
  arbitrum: { arbSys: string; arbChainId: number; matches: boolean } | null
  kind: 'token' | 'address' | 'agent' | 'x402'
  address: string | null
  verdict: Verdict
  headline: string
  reasons: { tone: Tone; code: string; text: string }[]
  token?: CheckFacts['token']
  canonical: {
    symbol: string
    address: string
    explorerUrl: string | null
    domainProven: boolean
    domainName: string | null
    domainVersion: string | null
  }
  account: { isContract: boolean; nonce: number | null; nativeBalance: string | null; settlementBalance: string | null; agentsHeld: number | null } | null
  agent: { caip: string; tokenId: string; owner: string | null; tokenUri: string | null } | null
  challenge: { url: string; networks: string[]; onThisChain: { amount: string | null; payTo: string | null; asset: string | null } | null; offersOnThisChain?: number } | null
  explorerUrl: string | null
  checkedAt: string
}

type About = { settlementToken: { symbol: string; address: string; explorerUrl: string | null } | null }

type Outcome =
  | { kind: 'ok'; result: Result }
  | { kind: 'bad_input'; message?: string }
  | { kind: 'rate_limited'; retryAfterSeconds?: number }
  | { kind: 'failed' }

type View = { s: 'idle' } | { s: 'loading'; q: string } | { s: 'done'; q: string; outcome: Outcome }

/** Asks for money on Robinhood Chain and Arc, so it is offered as an example on Robinhood Chain only. */
const OUR_LINK = 'https://a-identity.xyz/api/x402/tools/verify_agent'

type Try = { label: string; q: string; shown?: string }

/**
 * Per chain: its name, the settlement symbol the copy talks about, and real inputs to try. The
 * first ones stand under the rail as tokens, the rest are offered under "What you can paste". The
 * real token's address is NOT here: it arrives from /api/<slug>/check/codes, which reads it
 * from the registry, so this page cannot drift from what the check calls real.
 */
const PAGES: Record<PayCheckSlug, { name: string; symbol: string; tokens: readonly Try[]; more: readonly Try[]; problem: { title: string; text: string } }> = {
  robinhood: {
    name: 'Robinhood Chain',
    symbol: 'USDG',
    tokens: [
      // The impostor with the most holders on the chain's public Blockscout token list, read
      // 2026-09-30: symbol "USDG", name "Global Dollar", 194,589 holders from airdrop spam.
      { label: 'A fake USDG', q: '0xA913C4C2F28AA7b0B15A7C6008a6e19Ff8Bf85c0' },
      { label: 'Agent #0', q: '#0' },
    ],
    more: [
      { label: 'agent #1', q: '#1' },
      { label: 'our payment link', q: OUR_LINK },
    ],
    problem: {
      title: '900 coins said they were USDG',
      text: "That was the count in Robinhood Chain's public record on 2026-09-30, by the name USDG or Global Dollar. The biggest showed 194,589 holders. An agent that pays by name can pay in the wrong dollar.",
    },
  },
  arbitrum: {
    name: 'Arbitrum One',
    symbol: 'USDC',
    tokens: [
      // Together with the real token these three show the three answers (read 2026-12-24). The
      // flagged one was ours, and says so: nobody should take it for a stranger we accuse.
      { label: 'An unused address', q: '0x53dbe4d2b0a5f7b0f0f0a1f5a6b0be1d0b3c0b0a' },
      { label: 'Our old agent, flagged', q: '#1259' },
    ],
    more: [],
    problem: {
      title: 'Anyone can name a coin USDC',
      text: 'An agent that pays by name can pay in the wrong dollar. So look at two things first: the coin, and who gets the money.',
    },
  },
}

function isResult(x: unknown): x is Result {
  const r = x as Partial<Result> | null
  return !!r && typeof r.headline === 'string' && VERDICTS.includes(r.verdict as Verdict) && Array.isArray(r.reasons) && !!r.canonical
}

/**
 * An address means the same in any mix of capitals, but the check's registry read refuses one
 * whose capitals do not match its checksum and then says the registry could not be read. In small
 * letters it is read like any other, so it is asked that way; the field keeps what was typed.
 */
const asAsked = (q: string) => (/^0x[0-9a-f]{40}$/i.test(q) ? q.toLowerCase() : q)

async function runCheck(slug: PayCheckSlug, typed: string): Promise<Outcome> {
  const q = asAsked(typed)
  try {
    // No client retry: the server answers within its own 15 s deadline, and a retry would run
    // the whole check twice for one question. A failure shows Try again instead.
    const res = await apiFetch(`/api/${slug}/check?q=${encodeURIComponent(q)}`, { retries: 0, timeoutMs: 20_000 })
    if (res.status === 400 || res.status === 404) {
      const { error } = await readJson<{ error?: unknown }>(res)
      const message = typeof error === 'string' && error.length <= 240 ? error : undefined
      if (res.status === 404 && (!message || /^not found\.?$/i.test(message))) return { kind: 'failed' }
      return { kind: 'bad_input', message }
    }
    if (res.status === 429) {
      const body = await readJson<{ retryAfterSeconds?: number }>(res)
      return { kind: 'rate_limited', retryAfterSeconds: typeof body.retryAfterSeconds === 'number' ? body.retryAfterSeconds : undefined }
    }
    if (!res.ok) return { kind: 'failed' }
    const body = await readJson(res)
    return isResult(body) ? { kind: 'ok', result: body } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}

/** What each verdict is called on this page, on the gate and in the answer. */
const SAID: Record<Verdict, string> = { safe: 'Looks right', careful: 'Be careful', dont_pay: "Don't pay", unknown: 'Could not check' }

const NEXT: Record<Verdict, string> = {
  safe: 'Compare the amount and the address with what you agreed, then pay from your own wallet. The decision is yours.',
  careful: 'Read the reasons and have a person decide. Ask the receiver to confirm the address in a second way before any money moves.',
  dont_pay: 'Stop this payment. Ask the receiver for the right address or link, and check that one here before you pay.',
  unknown: 'We could not read enough to answer. Wait a minute and check again. Until then, treat it like Be careful.',
}

/** What to do next. It never says more than what was looked at: a real token says nothing about who is paid. */
function nextOf(r: Result): string {
  if (r.reasons.some((x) => x.code === 'CHALLENGE_OTHER_CHAIN')) return 'We read payment links on Arbitrum One and Robinhood Chain. If this one asks on the other of the two, choose that network above and check it there.'
  if (r.verdict === 'safe' && r.kind === 'token')
    return 'This tells you the coin is the real one. It does not tell you who gets the money. Now check the receiver: paste their address, agent number or payment link.'
  if (r.verdict === 'safe' && r.kind === 'agent')
    return 'This tells you the agent is registered, not that it does good work. Compare the address and the amount with what you agreed. The decision is yours.'
  return NEXT[r.verdict]
}

function unitsToAmount(raw: string | null, decimals = 6): string | null {
  if (!raw || !/^\d+$/.test(raw)) return null
  const v = raw.padStart(decimals + 1, '0')
  const whole = v.slice(0, -decimals)
  const frac = v.slice(-decimals).replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole
}

/** The facts row: only what the backend read. A null is left out, never shown as zero. */
function factsOf(r: Result): string[] {
  const out: string[] = []
  const a = r.account
  if (a) {
    if (a.agentsHeld !== null) out.push(a.agentsHeld === 1 ? 'Holds 1 agent' : `Holds ${a.agentsHeld} agents`)
    if (a.nonce !== null) out.push(a.nonce === 0 ? 'Has sent nothing' : a.nonce === 1 ? 'Used once' : `Used ${a.nonce} times`)
    if (a.settlementBalance !== null) out.push(`${a.settlementBalance} ${r.canonical.symbol}`)
    if (a.isContract) out.push('A program, not a wallet')
  }
  const offer = r.challenge?.onThisChain
  if (offer) {
    const amount = unitsToAmount(offer.amount)
    if (amount) out.push(`Asks ${amount} ${r.canonical.symbol}`)
  } else if (r.challenge) {
    out.push(`Asks on ${r.challenge.networks.map(networkOf).join(', ') || 'no named network'}`)
  }
  return out
}

/** Whose address it is, for the kinds of question whose answer is about somebody else's address. */
function leadOf(r: Result): string | null {
  if (!r.address) return null
  return r.kind === 'x402' ? 'This link pays' : r.kind === 'agent' ? `Agent #${r.agent?.tokenId ?? ''} is held by` : null
}

/** The server's sentence, unless it only says the verdict again. */
function headlineOf(r: Result): string | null {
  const said = SAID[r.verdict].toLowerCase()
  const text = plainHeadline(r.headline.trim()).replace(/[.]?\s*don't pay\.?$/i, '')
  return !text || text.toLowerCase() === said ? null : sentence(text)
}

/**
 * Reason codes this page does not print, not even in the list for developers. Each one stays in the
 * answer of the service and in /api/<slug>/check/codes as it is; on the page the sentence says it all.
 */
const UNPRINTED_CODES: ReadonlySet<string> = new Set(['KNOWN_COMPROMISED'])

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline'

/** The real coin, for whoever wants to compare the address by hand. */
function TheRealOne({ r }: { r: Result }) {
  const c = r.canonical
  return (
    <Folds>
      <Fold size="sm" title={<>The real {c.symbol} on {named(r.chain.name)}</>} aside={c.domainProven ? 'Confirmed' : 'Not confirmed right now'}>
        <p className="break-all font-mono text-small">{c.address}</p>
        <p className="mt-2">
          {c.domainProven ? 'The coin at this address gave the payment details we expect, read live.' : 'We could not confirm its payment details right now, so we say nothing about them.'}
          {c.explorerUrl && (
            <>
              {' '}
              <a href={c.explorerUrl} target="_blank" rel="noopener noreferrer" className={link}>
                See it in the public record
              </a>
              .
            </>
          )}
        </p>
      </Fold>
    </Folds>
  )
}

/** The same answer as a product gets it: the exact names, codes and sentences of the service. */
function InCodes({ r }: { r: Result }) {
  const c = r.canonical
  const codes = r.reasons.filter((x) => !UNPRINTED_CODES.has(x.code))
  return (
    <>
      <p className="font-semibold text-foreground">The answer above, in codes</p>
      <p>
        <code className="font-mono text-small text-foreground">verdict: {r.verdict}</code>
        {r.agent && (
          <>
            , <code className="break-all font-mono text-small text-foreground">{r.agent.caip}</code>
          </>
        )}
      </p>
      {codes.length > 0 && (
        <ul className="space-y-3">
          {codes.map((x, i) => (
            <li key={i}>
              <code className="break-all font-mono text-small text-foreground">{x.code}</code>
              <span className="block text-small [overflow-wrap:anywhere]">{x.text}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-small">
        {c.domainProven ? `${c.symbol} signing domain, proven live: "${c.domainName}", version ${c.domainVersion}.` : `${c.symbol} signing domain not proven right now, so nothing about it is asserted.`}
        {r.arbitrum?.matches && ` An Arbitrum chain, read from the chain itself: its ArbSys precompile answers chain id ${r.arbitrum.arbChainId}.`}
      </p>
    </>
  )
}

const TROUBLE: Record<Exclude<Outcome['kind'], 'ok'>, { gate: string; title: string }> = {
  bad_input: { gate: 'Cannot read that', title: 'We cannot read that.' },
  rate_limited: { gate: 'One moment', title: 'Too many checks in a row.' },
  failed: { gate: SAID.unknown, title: `${SAID.unknown}.` },
}

function errorText(o: Exclude<Outcome, { kind: 'ok' }>): string {
  if (o.kind === 'bad_input') {
    // The server's general sentence is written for agents. A person who has just mistyped gets the simple one.
    if (!o.message || o.message.startsWith('Paste a token or wallet address'))
      return 'An address starts with 0x and has 42 characters. You can also paste an agent number, like #0, or a payment link that starts with https.'
    return plainTrouble(o.message)
  }
  if (o.kind === 'rate_limited') return `Try again in ${o.retryAfterSeconds ? `${Math.ceil(o.retryAfterSeconds)} seconds` : 'a minute'}.`
  return 'We could not finish the check just now. Try again in a few seconds.'
}

/** What the gate shows for a view, and what is written on it. */
function gateOf(view: View): { state: GateState; words: string } {
  if (view.s === 'idle') return { state: 'idle', words: 'Who gets it?' }
  if (view.s === 'loading') return { state: 'looking', words: 'Checking' }
  if (view.outcome.kind !== 'ok') return { state: 'error', words: TROUBLE[view.outcome.kind].gate }
  const v = view.outcome.result.verdict
  return { state: GATE_OF[v], words: SAID[v] }
}

/** The one sentence a screen reader hears. */
function saidOf(view: View): string {
  if (view.s === 'idle') return ''
  if (view.s === 'loading') return 'Checking.'
  if (view.outcome.kind !== 'ok') return `${TROUBLE[view.outcome.kind].title} ${errorText(view.outcome)}`
  const r = view.outcome.result
  return `${SAID[r.verdict]}. ${headlineOf(r) ?? (r.reasons[0] ? plainReason(r, r.reasons[0]) : '')}`.trim()
}

function Answer({ slug, view, onRetry, onAgain }: { slug: PayCheckSlug; view: Exclude<View, { s: 'idle' }>; onRetry: (q: string) => void; onAgain: () => void }) {
  const { state } = gateOf(view)
  if (view.s === 'loading') {
    return (
      <AnswerFloor state={state} title="Checking." lead={`Reading ${PAGES[slug].name}, live.`}>
        <Reading />
      </AnswerFloor>
    )
  }
  if (view.outcome.kind !== 'ok') {
    const { kind } = view.outcome
    return (
      <AnswerFloor state={state} title={TROUBLE[kind].title}>
        <NextStep
          actions={
            <Button type="button" onClick={() => (kind === 'bad_input' ? onAgain() : onRetry(view.q))}>
              {kind === 'bad_input' ? 'Paste something else' : 'Try again'}
            </Button>
          }
        >
          <span className="[overflow-wrap:anywhere]">{errorText(view.outcome)}</span>
        </NextStep>
      </AnswerFloor>
    )
  }
  const r = view.outcome.result
  const what = r.address ?? r.query
  const elsewhere = r.reasons.some((x) => x.code === 'CHALLENGE_OTHER_CHAIN')
  const askAgain = r.verdict === 'unknown' && !elsewhere
  return (
    <AnswerFloor
      state={state}
      title={`${SAID[r.verdict]}.`}
      lead={headlineOf(r)}
      about={short(what, r.address ? 6 : 8)}
      under={
        <>
          {/* An agent nobody has registered is held by nobody: what was typed stands alone. */}
          <Checked lead={leadOf(r)} value={what} shown={short(what, r.address ? 6 : 8)} explorerUrl={r.explorerUrl} />
          <Facts items={factsOf(r)} />
          <p className="mt-4 text-small text-foreground/80">
            Read live from {named(r.chain.name)}, {ago(r.checkedAt)}.
          </p>
          {/* Somebody who asks about a receiver they know has to see why the answer is not OK to pay. */}
          <p className="mt-2 text-small text-foreground/80">
            This check does not read past payments.{' '}
            <Link to="/check/algorand" className={link}>
              The one on Algorand
            </Link>{' '}
            does.
          </p>
        </>
      }
    >
      <ReasonList reasons={r.reasons.map((x) => ({ tone: x.tone, text: plainReason(r, x) }))} />
      <NextStep
        actions={
          <>
            {askAgain && (
              <Button type="button" onClick={() => onRetry(view.q)}>
                Check again
              </Button>
            )}
            <Button type="button" variant={askAgain ? 'secondary' : 'default'} onClick={onAgain}>
              {r.verdict === 'safe' && r.kind === 'token' ? 'Check the receiver' : 'Check another'}
            </Button>
            <CopyButton value={`${window.location.origin}/check/${slug}?q=${encodeURIComponent(view.q)}`} label="Copy the link" what="a link to this answer" />
          </>
        }
      >
        {named(nextOf(r))}
      </NextStep>
      <TheRealOne r={r} />
    </AnswerFloor>
  )
}

/** The three answers in short. The exact rules stand under "How we decide". */
const MEANINGS = (sym: string): readonly Meaning[] => [
  { answer: 'ok', label: SAID.safe, text: `The real ${sym}, or a registered agent. This page sees the coin and the registration, not the payment history.` },
  { answer: 'careful', label: SAID.careful, text: 'The receiver is not a registered agent, the address was never used here, or it is another coin. A person should look.' },
  { answer: 'stop', label: SAID.dont_pay, text: `A coin that only calls itself ${sym}, a payment link that asks for the wrong one, a flagged address, or an agent number nobody has registered.` },
]

const RULES: { tone: Tone; label: string; text: (sym: string) => string }[] = [
  {
    tone: 'good',
    label: SAID.safe,
    text: (sym) => `it is the real ${sym} and its payment details match, or it is a registered agent. Being registered says who holds an agent, not how good it is.`,
  },
  {
    tone: 'warn',
    label: SAID.careful,
    text: (sym) => `the receiver is not on the public list of agents, the address was never used on this network, the coin is not ${sym}, or the agent's own file does not name it.`,
  },
  {
    tone: 'bad',
    label: SAID.dont_pay,
    text: (sym) =>
      `the coin calls itself ${sym} but is not at the real address. The payment link asks for another coin, or its payment details are not those of the real one. The agent number is on no list. The address is flagged, or belongs to nobody.`,
  },
  { tone: 'neutral', label: SAID.unknown, text: () => 'we could not read the network or the list of agents, or could not confirm the coin. It never counts as an OK.' },
]

const curlFor = (slug: PayCheckSlug, q: string) => `curl -sG https://a-identity.xyz/api/${slug}/check \\
  --data-urlencode 'q=${q}'`

const FIELD = 'check-q'

export default function ChainCheck({ slug, frontDoor = false }: { slug: PayCheckSlug; frontDoor?: boolean }) {
  const page = PAGES[slug]
  usePageMeta(
    frontDoor
      ? {
          title: 'Check who gets the money before you pay | A-Identity',
          description:
            'Before an agent pays, paste the address, the agent number or the payment link. You get one of three answers with the reason: looks right, be careful, or do not pay. Free, no account.',
          canonical: 'https://a-identity.xyz/check',
        }
      : {
          title: `Before you pay on ${page.name}: is it the real ${page.symbol}? | A-Identity`,
          description: `Paste a coin, an address, an agent number or a payment link and see, read live from ${page.name}, whether the dollar is the real ${page.symbol} and whether the receiver is a registered agent.`,
          canonical: `https://a-identity.xyz/check/${slug}`,
        },
  )

  const [params, setParams] = useSearchParams()
  const { search } = useLocation()
  const navigate = useNavigate()
  const urlQ = (params.get('q') ?? '').trim()
  const algorandLink = frontDoor && isAlgorandQuery(urlQ) ? `/check/algorand${search}` : null
  const [input, setInput] = useState('')
  const [view, setView] = useState<View>({ s: 'idle' })
  /** 'none' when the server would not say: then the real token is not offered as an example. */
  const [about, setAbout] = useState<About | 'none' | null>(null)
  const [run, setRun] = useState(0)
  const seq = useRef(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const answerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    apiFetch(`/api/${slug}/check/codes`, { retries: 1, timeoutMs: 10_000 })
      .then((res) => (res.ok ? readJson<About>(res) : null))
      .then((a) => {
        if (live) setAbout(a ?? 'none')
      })
      .catch(() => {
        if (live) setAbout('none')
      })
    return () => {
      live = false
    }
  }, [slug])

  const check = useCallback(
    async (q: string) => {
      const id = ++seq.current
      const startedAt = performance.now()
      setRun(id)
      setView({ s: 'loading', q })
      const outcome = await runCheck(slug, q)
      await tokenIsIn(startedAt)
      if (id !== seq.current) return
      setView({ s: 'done', q, outcome })
    },
    [slug],
  )

  useEffect(() => {
    if (algorandLink) {
      navigate(algorandLink, { replace: true })
      return
    }
    if (!urlQ) {
      seq.current++
      setInput('')
      setView({ s: 'idle' })
      return
    }
    setInput(urlQ)
    void check(urlQ)
  }, [urlQ, check, algorandLink, navigate])

  const submit = (raw: string) => {
    const q = raw.trim()
    if (!q) {
      document.getElementById(FIELD)?.focus()
      return
    }
    setInput(q)
    closeKeyboard(FIELD)
    if (q === urlQ) void check(q)
    else
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        next.set('q', q)
        return next
      })
  }

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    submit(input)
  }

  const again = () => {
    const field = document.getElementById(FIELD) as HTMLInputElement | null
    field?.focus({ preventScroll: true })
    field?.select()
    window.scrollTo({ top: 0 })
  }

  const busy = view.s === 'loading'
  useKeepInView(view.s === 'idle' ? 'idle' : busy ? 'running' : 'answered', stageRef, answerRef, run)
  useAnswerFocus(view.s === 'done', run)

  const real = about && about !== 'none' ? about.settlementToken : null
  const realToken: Example[] = about === 'none' || (about && !real) ? [] : [{ label: `The real ${page.symbol}`, value: real?.address ?? null, shown: real ? short(real.address, 6) : undefined }]
  const examples: Example[] = [...realToken, ...page.tokens.map((t) => ({ label: t.label, value: t.q, shown: short(t.q, 6) }))]
  const result = view.s === 'done' && view.outcome.kind === 'ok' ? view.outcome.result : null
  const gate = gateOf(view)

  return (
    <ThemeScope surface="background" className="flex min-h-screen w-full flex-col">
      <main className="w-full flex-1">
        <CheckStage
          title={frontDoor ? 'Check who gets the money.' : `Is it the real ${page.symbol}?`}
          lede={<>Paste who or what an agent is about to pay on {named(page.name)}. You get one of three answers, with the reason.</>}
          gate={gate.state}
          words={gate.words}
          stageRef={stageRef}
        >
          <AddressField
            id={FIELD}
            action={frontDoor ? '/check' : `/check/${slug}`}
            label="Address, agent number or payment link"
            hint="Free. No account, no wallet."
            value={input}
            onChange={setInput}
            maxLength={500}
            onSubmit={onSubmit}
            busy={busy}
            placeholder="0x... or #0"
          />
          <Networks at={`/check/${slug}`} frontDoor={frontDoor} />
        </CheckStage>

        <AnswerRegion regionRef={answerRef} busy={busy} said={saidOf(view)}>
          {view.s !== 'idle' && <Answer slug={slug} view={view} onRetry={(q) => void check(q)} onAgain={again} />}
        </AnswerRegion>

        <Examples
          examples={examples}
          active={view.s === 'idle' ? null : view.q}
          onPress={submit}
          disabled={busy}
          aside={
            <>
              Your network is not here?{' '}
              <Link to="/contact" className={link}>
                Send us the address
              </Link>
              .
            </>
          }
        />

        <Meanings
          items={MEANINGS(page.symbol)}
          lede={
            <>
              This page says <span className="font-medium text-foreground">{SAID.safe}</span> instead of OK to pay, because it does not see past payments. When we cannot
              read enough, we say <span className="font-medium text-foreground">{SAID.unknown}</span>: treat that like Be careful.
            </>
          }
        />

        <Band>
          <Split title="Who you can check here." lede={<>The same address can exist on several networks. This page reads one of them: {named(page.name)}.</>}>
            <Reach
              can={[
                'Who gets the money: an address that starts with 0x.',
                'An agent, by its number, like #0.',
                'A payment link: the https address that asks for the money.',
                `A coin, by its address. Is it the real ${page.symbol}?`,
              ]}
              cannot={[
                'A bank account or a card shop.',
                <>
                  An address on another network. Choose the network at the top, or{' '}
                  <Link to="/contact" className={link}>
                    send us the address
                  </Link>
                  .
                </>,
                <>
                  How somebody behaved before.{' '}
                  <Link to="/explorer" className={link}>
                    Look up an agent
                  </Link>{' '}
                  for that.
                </>,
              ]}
              more={page.more.length > 0 && page.more.map((ex) => (
                <Button key={ex.q} type="button" variant="secondary" aria-disabled={busy || undefined} onClick={() => !busy && submit(ex.q)}>
                  {`Try ${ex.label}`}
                </Button>
              ))}
            />
            <Folds>
              <Fold title={page.problem.title}>
                <p>{named(page.problem.text)}</p>
              </Fold>
              <Fold title="How we decide">
                <ul className="space-y-4">
                  {RULES.map((r) => {
                    const t = TONE_ICON[r.tone]
                    return (
                      <li key={r.label} className="flex gap-3.5">
                        <t.Icon size={20} className={cn('mt-1 shrink-0', t.cls)} aria-hidden="true" />
                        <span>
                          <span className="font-semibold text-foreground">{r.label}:</span> {r.text(page.symbol)}
                        </span>
                      </li>
                    )
                  })}
                </ul>
                <p className="mt-6">Looks right is our OK for what this page can see: the coin and the registration. It does not read the payment history.</p>
              </Fold>
              <Fold title="What we read">
                <p>
                  Everything is read live from {named(page.name)}: the coin itself, the public list of agents and, for a payment link, what the link asks for. The
                  address of the real coin comes from our own list, which notes where its issuer publishes it.
                </p>
              </Fold>
              <Fold title={<>The payments on {named(page.name)}</>}>
                <p>The payments behind this network are on one page, each with its receipt.</p>
                <Link to={`/proof/${slug}`} className={cn('mt-3 inline-flex min-h-11 items-center gap-1.5', link)}>
                  Open the receipts <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
              </Fold>
            </Folds>
          </Split>
        </Band>

        <ForAgents
          object={frontDoor ? 'reason' : 'plug'}
          steps={[
            { title: 'You ask', text: 'Who gets the money: the address, the agent number or the payment link. Free, no account.' },
            { title: 'We answer', text: 'One of the answers you see on this page, with every reason in plain words.' },
            { title: 'You decide', text: 'Your own rule says what happens next: pay, ask a person, or stop. We never hold the money.' },
          ]}
          commands={[
            { title: 'Check before paying', note: 'GET, no key, JSON', code: curlFor(slug, result?.query ?? real?.address ?? '#0') },
            { title: 'Every reason code', note: 'What each one means', code: `curl -s 'https://a-identity.xyz/api/${slug}/check/codes'` },
          ]}
        >
          <p>
            Every reason carries a stable code, so an agent can refuse a payment on NOT_CANONICAL_TOKEN or DOMAIN_MISMATCH without reading prose. An agent can also be named
            in full: <code className="font-mono text-small text-foreground">eip155:...:8004/0</code>.
          </p>
          <p>
            Read live: the token's own DOMAIN_SEPARATOR, the canonical ERC-8004 identity registry, and, for an x402 link, the 402 challenge it serves.
          </p>
          {result && <InCodes r={result} />}
        </ForAgents>
      </main>
      <SiteFooter call={{ title: 'Ask before every payment.', text: 'See where the check goes in your product, or tell us who your agents pay.', to: '/how-it-works', label: 'Put it in your product', second: { href: '/contact', label: 'Talk to us' } }} />
    </ThemeScope>
  )
}
