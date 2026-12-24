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
  challenge: { url: string; networks: string[]; onThisChain: { amount: string | null; payTo: string | null; asset: string | null } | null } | null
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
      { label: 'Agent #1', q: '#1' },
      { label: 'Our x402 link', q: OUR_LINK },
    ],
    problem: {
      title: '900 tokens said they were USDG.',
      text: "That was the count on Robinhood Chain's public explorer on 2026-09-30, USDG or Global Dollar by name. The biggest showed 194,589 holders. An agent that pays by name can pay in the wrong dollar.",
    },
  },
  arbitrum: {
    name: 'Arbitrum One',
    symbol: 'USDC',
    tokens: [
      // Together with the real token these three show the three answers (read 2026-12-24).
      { label: 'An unused address', q: '0x53dbe4d2b0a5f7b0f0f0a1f5a6b0be1d0b3c0b0a' },
      { label: 'A flagged agent', q: '#1259' },
    ],
    more: [{ label: 'Our x402 link', q: OUR_LINK }],
    problem: {
      title: 'Anyone can name a token USDC.',
      text: 'An agent that pays by symbol can pay in the wrong dollar. Check the token, the signing domain and who gets paid first.',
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
const SAID: Record<Verdict, string> = { safe: 'Looks right', careful: 'Be careful', dont_pay: "Don't pay", unknown: 'Could not verify' }

const NEXT: Record<Verdict, string> = {
  safe: 'Compare the amount and the address with what you agreed, then pay from your own wallet. The decision is yours.',
  careful: 'Read the reasons and have a person decide. Ask the payee to confirm the address in a second way before any money moves.',
  dont_pay: 'Stop this payment. Ask the payee for the right address or link, and check that one here before you pay.',
  unknown: 'We could not read enough to answer. Wait a minute and check again. Until then this is unanswered, not safe.',
}

/** What to do next. It never says more than what was looked at: a real token says nothing about who is paid. */
function nextOf(r: Result): string {
  if (r.reasons.some((x) => x.code === 'CHALLENGE_OTHER_CHAIN')) return 'This link asks for payment on another network. Choose that network above and check it there.'
  if (r.verdict === 'safe' && r.kind === 'token')
    return 'This tells you the token is the real one. It does not tell you who gets the money. Now check the payee: paste their address, agent number or payment link.'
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
  if (r.agent && r.address) out.push(r.agent.caip)
  if (a) {
    if (a.agentsHeld !== null) out.push(a.agentsHeld === 1 ? 'Holds 1 agent id' : `Holds ${a.agentsHeld} agent ids`)
    if (a.nonce !== null) out.push(a.nonce === 1 ? '1 transaction sent' : `${a.nonce} transactions sent`)
    if (a.settlementBalance !== null) out.push(`${a.settlementBalance} ${r.canonical.symbol}`)
    if (a.isContract) out.push('A contract')
  }
  const offer = r.challenge?.onThisChain
  if (offer) {
    const amount = unitsToAmount(offer.amount)
    if (amount) out.push(`Asks ${amount} ${r.canonical.symbol}`)
  } else if (r.challenge) {
    out.push(`Asks on ${r.challenge.networks.join(', ') || 'no named network'}`)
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
  const text = r.headline.trim().replace(/[.]?\s*don't pay\.?$/i, '')
  return !text || text.toLowerCase() === said ? null : sentence(text)
}

/**
 * Reason codes this page does not print, not even in the list for agents. Each one stays in the JSON
 * answer and in /api/<slug>/check/codes as it is; on the page the sentence says it all.
 */
const UNPRINTED_CODES: ReadonlySet<string> = new Set(['KNOWN_COMPROMISED'])

/** The one sentence of the check that is written for a machine, in words for a person. The server's own stands in the list for agents. */
const PLAIN: Record<string, string> = { DOMAIN_PROVEN: 'A payment signed for this coin will be accepted by the real contract.' }

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline'

/** The parts of an answer most people never need: the real token, and the codes an agent matches on. */
function Details({ r }: { r: Result }) {
  const c = r.canonical
  const codes = r.reasons.filter((x) => !UNPRINTED_CODES.has(x.code))
  return (
    <Folds>
      <Fold size="sm" title={`The real ${c.symbol} on ${r.chain.name}`} aside={c.domainProven ? 'Proven live' : 'Not proven right now'}>
        <p className="break-all font-mono text-small">{c.address}</p>
        <p className="mt-2">
          {c.domainProven
            ? `Signing domain proven live: "${c.domainName}", version ${c.domainVersion}.`
            : 'Signing domain not proven right now, so nothing about it is asserted.'}
          {c.explorerUrl && (
            <>
              {' '}
              <a href={c.explorerUrl} target="_blank" rel="noopener noreferrer" className={link}>
                Open it in the explorer
              </a>
              .
            </>
          )}
        </p>
        {r.arbitrum?.matches && (
          <p className="mt-2">An Arbitrum chain, read from the chain itself: its ArbSys precompile answers chain id {r.arbitrum.arbChainId}.</p>
        )}
      </Fold>
      {codes.length > 0 && (
        <Fold size="sm" title="For agents" aside={codes.length === 1 ? '1 code' : `${codes.length} codes`}>
          <p>The codes in this answer, as an agent gets them:</p>
          <ul className="mt-3 space-y-3">
            {codes.map((x, i) => (
              <li key={i}>
                <code className="break-all font-mono text-small text-foreground">{x.code}</code>
                {PLAIN[x.code] && <span className="block text-small">{x.text}</span>}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </Folds>
  )
}

const TROUBLE: Record<Exclude<Outcome['kind'], 'ok'>, { gate: string; title: string }> = {
  bad_input: { gate: 'Cannot read that', title: 'We cannot read that.' },
  rate_limited: { gate: 'One moment', title: 'Too many checks in a row.' },
  failed: { gate: 'No answer this time', title: 'No answer this time.' },
}

function errorText(o: Exclude<Outcome, { kind: 'ok' }>): string {
  if (o.kind === 'bad_input') {
    // The server's general sentence is written for agents. A person who has just mistyped gets the simple one.
    if (!o.message || o.message.startsWith('Paste a token or wallet address'))
      return 'An address starts with 0x and has 42 characters. You can also paste an agent number, like #0, or a payment link that starts with https.'
    return o.message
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
  return `${SAID[r.verdict]}. ${headlineOf(r) ?? r.reasons[0]?.text ?? ''}`.trim()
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
  const what = r.address ?? r.agent?.caip ?? r.query
  const elsewhere = r.reasons.some((x) => x.code === 'CHALLENGE_OTHER_CHAIN')
  const askAgain = r.verdict === 'unknown' && !elsewhere
  return (
    <AnswerFloor
      state={state}
      title={`${SAID[r.verdict]}.`}
      lead={headlineOf(r)}
      under={
        <>
          {/* An agent id the registry does not have is held by nobody: the id stands alone. */}
          <Checked lead={leadOf(r)} value={what} shown={short(what, r.address ? 6 : 8)} explorerUrl={r.explorerUrl} />
          <Facts items={factsOf(r)} />
          <p className="mt-4 text-small text-foreground/80">
            Read live from {r.chain.name}, {ago(r.checkedAt)}.
          </p>
        </>
      }
    >
      <ReasonList reasons={r.reasons.map((x) => ({ tone: x.tone, text: PLAIN[x.code] ?? x.text }))} />
      <NextStep
        actions={
          <>
            {askAgain && (
              <Button type="button" onClick={() => onRetry(view.q)}>
                Check again
              </Button>
            )}
            <Button type="button" variant={askAgain ? 'secondary' : 'default'} onClick={onAgain}>
              {r.verdict === 'safe' && r.kind === 'token' ? 'Check the payee' : 'Check another'}
            </Button>
            <CopyButton value={`${window.location.origin}/check/${slug}?q=${encodeURIComponent(view.q)}`} label="Copy the link" what="a link to this answer" />
          </>
        }
      >
        {nextOf(r)}
      </NextStep>
      <Details r={r} />
    </AnswerFloor>
  )
}

/** The three answers in short. The exact rules stand under "How we decide". */
const MEANINGS = (sym: string): readonly Meaning[] => [
  { answer: 'ok', label: SAID.safe, text: `The real ${sym}, or a registered agent. We see the coin and the registration here, not the payment history.` },
  { answer: 'careful', label: SAID.careful, text: 'The payee is not a registered agent, the address was never used here, or it is another coin. A person should look.' },
  { answer: 'stop', label: SAID.dont_pay, text: `A token that only calls itself ${sym}, a payment link that asks for the wrong one, or an agent number nobody has registered.` },
]

const RULES: { tone: Tone; label: string; text: (sym: string) => string }[] = [
  {
    tone: 'good',
    label: 'Looks right',
    text: (sym) => `the real ${sym} with its signing domain proven against the live DOMAIN_SEPARATOR, or a registered agent. A registration is identity, not a review.`,
  },
  {
    tone: 'warn',
    label: 'Be careful',
    text: (sym) => `a payee that holds no ERC-8004 agent id, an address never used on this chain, a token that is not ${sym}, or an agent whose registration file does not list it back.`,
  },
  {
    tone: 'bad',
    label: "Don't pay",
    text: (sym) =>
      `a token that presents itself as ${sym} but is not at its address, a 402 challenge that asks for another token or hands you a signing domain the real token does not have, an agent id the registry does not have, or the zero address.`,
  },
  { tone: 'neutral', label: 'Could not verify', text: () => 'the chain or the registry could not be read, or the domain could not be proven. Never reported as safe.' },
]

const curlFor = (slug: PayCheckSlug, q: string) => `curl -sG https://a-identity.xyz/api/${slug}/check \\
  --data-urlencode 'q=${q}'`

const FIELD = 'check-q'

export default function ChainCheck({ slug, frontDoor = false }: { slug: PayCheckSlug; frontDoor?: boolean }) {
  const page = PAGES[slug]
  usePageMeta(
    frontDoor
      ? {
          title: 'Check before you pay | A-Identity',
          description:
            'Before your agent pays, paste a token, a wallet, an agent id or an x402 link and see, read live from the chain, whether the dollar is real and who gets paid.',
          canonical: 'https://a-identity.xyz/check',
        }
      : {
          title: `Before you pay on ${page.name}: is it the real ${page.symbol}? | A-Identity`,
          description: `Paste a token, a wallet, an agent id or an x402 link and see, read live from ${page.name}, whether the dollar is the real ${page.symbol} and whether the payee is a registered agent.`,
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
          lede={`Paste what your agent is about to pay on ${page.name}. We read the network and tell you what we find.`}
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
            placeholder="0x..., #0 or https://..."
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
              When we cannot read enough, we say <span className="font-medium text-foreground">Could not verify</span>. That is never an OK.
            </>
          }
        />

        <Band>
          <Split title={page.problem.title} lede={page.problem.text}>
            <Folds>
              <Fold title="What you can paste">
                <ul className="space-y-2.5">
                  <li>A token: the 0x address of the coin you are asked to pay in.</li>
                  <li>A wallet: the 0x address that gets the money.</li>
                  <li>
                    An agent number: <code className="font-mono text-small">#0</code>, or the long form{' '}
                    <code className="font-mono text-small">eip155:...:8004/0</code>.
                  </li>
                  <li>An x402 link: the https address that asks your agent for money.</li>
                </ul>
                {page.more.length > 0 && (
                  <div className="mt-6 flex flex-wrap gap-2">
                    {page.more.map((ex) => (
                      <Button key={ex.q} type="button" variant="secondary" aria-disabled={busy || undefined} onClick={() => !busy && submit(ex.q)}>
                        {`Try ${ex.label.replace(/^Our/, 'our')}`}
                      </Button>
                    ))}
                  </div>
                )}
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
                <p className="mt-6">
                  Looks right is our OK for what this page can see: the coin and the registration. It does not read the payment history.
                </p>
              </Fold>
              <Fold title="What we read">
                <p>
                  Everything is read live from {page.name}: the token's own DOMAIN_SEPARATOR, the canonical ERC-8004 identity registry, and, for a link, the
                  402 challenge it serves. The real token's address comes from our chain registry, which records where its issuer documents it.
                </p>
              </Fold>
              <Fold title={`The receipts on ${page.name}`}>
                <p>The transactions behind this chain are on one page.</p>
                <Link to={`/proof/${slug}`} className={cn('mt-3 inline-flex min-h-11 items-center gap-1.5', link)}>
                  Open the receipts <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
              </Fold>
            </Folds>
          </Split>
        </Band>

        <ForAgents
          title="The same check, for your agent."
          lede="Free JSON, no key. Every answer comes with its reason."
          object={frontDoor ? 'reason' : 'plug'}
          commands={[
            { title: 'Check before paying', note: 'GET, no key, JSON', code: curlFor(slug, result?.query ?? real?.address ?? '#0') },
            { title: 'Every reason code', note: 'What each one means', code: `curl -s 'https://a-identity.xyz/api/${slug}/check/codes'` },
          ]}
        >
          Every reason carries a stable code, so an agent can refuse a payment on NOT_CANONICAL_TOKEN or DOMAIN_MISMATCH without reading prose.
        </ForAgents>
      </main>
      <SiteFooter call={{ title: 'Your agent can ask too.', text: 'The same check, as one free call before every payment.', to: '/intro', label: 'Set it up' }} />
    </ThemeScope>
  )
}
