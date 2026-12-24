import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Loader2 } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import { AnswerFloor, AnswerRegion, Checked, Facts, NextStep, Reading, ReasonList } from '../components/check/AnswerPanel'
import CheckStage from '../components/check/CheckStage'
import { CheckWalletProvider } from '../components/check/CheckWallet'
import Examples from '../components/check/Examples'
import ForAgents from '../components/check/ForAgents'
import Meanings, { type Meaning } from '../components/check/Meanings'
import Networks from '../components/check/Networks'
import PaidChecks, { type CheckedAddress } from '../components/check/PaidChecks'
import { PayProgress, StopBox } from '../components/check/Receipt'
import ReportView from '../components/check/ReportView'
import { REPORT_BOUGHT_EVENT, loadBought, saveBought, type Bought } from '../components/check/bought'
import { day, n, plural, sentence } from '../components/check/format'
import { closeKeyboard, tokenIsIn, useAnswerFocus, useKeepInView } from '../components/check/gateMotion'
import { GATE_OF, TONE_ICON, VERDICTS, type Tone, type Verdict } from '../components/check/tones'
import { useCheckWallet } from '../components/check/walletContext'
import { AddressField } from '../components/site/AddressField'
import { Band, Split } from '../components/site/Band'
import { CopyButton } from '../components/site/CopyButton'
import { Fold, Folds } from '../components/site/Fold'
import { type GateState } from '../components/site/Gate'
import { plainAlgorandReason, plainTrouble } from '../components/check/plain'
import Reach from '../components/check/Reach'
import { Button } from '../components/ui/button'
import { Panel } from '../components/ui/panel'
import { apiFetch, readJson } from '../lib/api'
import { paymentIsOut, purchase, type PayStep, type Stop } from '../lib/algorand/purchase'
import { PAY_CHECK_PATH, formatUsd, readReport, reportBody, type Poster } from '../lib/algorand/x402pay'
import { ago, short } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'

/**
 * /check/algorand: paste an Algorand address (or an x402 service link) and see, in plain words,
 * whether it looks safe to pay. Built for someone we send a link to, not for a developer: one
 * field, the gate with its owl giving the answer, a few short reasons under it. The order is the
 * one of every check page (routes/ChainCheck.tsx); the paid checks have a floor of their own.
 *
 * The URL is the state. /check/algorand?q=<address or link> runs the check on load, a submit
 * writes ?q= back, and the back button returns to the previous answer, so every answer is a
 * link someone can forward. The first render never depends on ?q=, which keeps it identical to
 * the prerendered snapshot (the gate at rest); the check starts in an effect after.
 *
 * The verdict itself is computed by the backend (GET /api/algorand/check). This page only
 * presents it and never upgrades or softens it.
 */

export type CheckResult = {
  query: string
  address: string | null
  resolvedFrom: 'address' | 'domain' | 'url' | null
  name: string | null
  verdict: Verdict
  headline: string
  reasons: { tone: Tone; code?: string; text: string }[]
  facts: {
    accountAgeDays: number | null
    canReceiveUsdc: boolean | null
    seller: {
      known: boolean
      settlements: number
      firstSeen: string | null
      lastSeen: string | null
      domain: string | null
      challengeRank: number | null
      volumeUsd: number | null
      blocked: { reason: string; since: string } | null
    } | null
    payers: { sampled: number; distinct: number; topPayerShare: number | null; sellerFundedShare: number | null } | null
  }
  explorerUrl: string | null
  checkedAt: string
  fullReport: { tool: string; priceUsd: number; url: string }
}

/** How one check ended. Kept apart so "bad input", "slow down" and "could not ask" read differently. */
export type CheckOutcome =
  | { kind: 'ok'; result: CheckResult }
  | { kind: 'bad_input'; message?: string }
  | { kind: 'rate_limited'; retryAfterSeconds?: number }
  | { kind: 'failed' }

/**
 * The examples, one token each under the rail. An entry with an empty `q` is a slot waiting for a
 * real address and is not rendered, so a placeholder can never ship as a broken token.
 */
const EXAMPLES: { label: string; q: string }[] = [
  { label: 'A known seller', q: 'onestepchess.xyz' },
  { label: 'A-Identity (us)', q: 'WHZ74ZGNGZGAVEQZTHESENVP5RTHMEQ4BOUKF7UHWOADQMKXDKAK3FESJE' },
  { label: 'A never-used address', q: 'V6F33WDMQUCBPA66AHPAWQPMMZ4PIPGYQH2EYL64KGVC6D6WVG3HG5IHG4' },
]

const AGENT_ENDPOINT = 'https://a-identity.xyz/api/x402/algorand/tools/pay_check'

const curlFor = (address: string) =>
  `curl -i -X POST ${AGENT_ENDPOINT} \\\n  -H 'content-type: application/json' \\\n  -d '{"address":"${address}"}'`

/** Put the check inside an agent: the MCP server for any MCP client, the library for TypeScript. */
const MCP_COMMAND = 'claude mcp add a-identity-trust \\\n  -e A_IDENTITY_ALGORAND_MNEMONIC="your 25 words" \\\n  -e A_IDENTITY_MAX_USD_PER_CALL=10 \\\n  -- npx -y @a-identity/trust-mcp'

const SDK_SNIPPET = `import { TrustGuard } from '@a-identity/trust-guard'
import { algorandPayer } from '@a-identity/trust-guard/algorand'

const oracle = new TrustGuard({
  rail: 'algorand',
  onPaymentRequired: algorandPayer({ mnemonic, maxUsdPerCall: 10 }),
})
await oracle.guard(agentId) // throws unless it is ALLOW`

/** The body is someone else's code, written in parallel; anything off-shape is a failed check, not a guess. */
function isResult(x: unknown): x is CheckResult {
  const r = x as Partial<CheckResult> | null
  return (
    !!r &&
    typeof r.headline === 'string' &&
    VERDICTS.includes(r.verdict as Verdict) &&
    Array.isArray(r.reasons) &&
    typeof r.facts === 'object' &&
    r.facts !== null
  )
}

async function runCheck(q: string): Promise<CheckOutcome> {
  try {
    const res = await apiFetch(`/api/algorand/check?q=${encodeURIComponent(q)}`, { retries: 2, timeoutMs: 15_000 })
    // 400 is input we cannot read; 404 is a link with no Algorand seller behind it. Both carry
    // a sentence written for people, which beats ours. A bare "not found" is the route itself
    // missing (a deploy out of step), which is our failure, not the visitor's input.
    if (res.status === 400 || res.status === 404) {
      const { error } = await readJson<{ error?: unknown }>(res)
      const message = typeof error === 'string' && error.length <= 240 ? error : undefined
      if (res.status === 404 && (!message || /^not found\.?$/i.test(message))) return { kind: 'failed' }
      return { kind: 'bad_input', message }
    }
    if (res.status === 429) {
      const body = await readJson<{ retryAfterSeconds?: number }>(res)
      const header = Number(res.headers.get('retry-after'))
      const wait = typeof body.retryAfterSeconds === 'number' ? body.retryAfterSeconds : header > 0 ? header : undefined
      return { kind: 'rate_limited', retryAfterSeconds: wait }
    }
    if (!res.ok) return { kind: 'failed' }
    const body = await readJson(res)
    return isResult(body) ? { kind: 'ok', result: body } : { kind: 'failed' }
  } catch {
    return { kind: 'failed' }
  }
}

// ---- Presentation of one answer ----

/** What each verdict is called on this page, on the gate and in the answer. */
const SAID: Record<Verdict, string> = { safe: 'OK to pay', careful: 'Be careful', dont_pay: "Don't pay", unknown: 'Not enough history yet' }

const NEXT: Record<Verdict, string> = {
  safe: 'Compare the amount and the address with what you agreed, then pay from your own wallet. The decision is yours.',
  careful: 'Read the reasons and have a person decide. Ask the receiver to confirm the address in a second way before any money moves.',
  dont_pay: 'Stop this payment. Ask the receiver for the right address, and check that one here before you pay.',
  unknown: 'We do not know this receiver well enough yet. New is not bad, and it is not an OK. Ask the receiver to confirm the address in a second way, and let a person decide.',
}

/** The facts row. Only what the backend actually knows: a null is left out, never shown as zero. */
function factsOf(r: CheckResult): string[] {
  const out: string[] = []
  const { accountAgeDays: age, payers, seller } = r.facts
  if (r.name) out.push(r.name)
  if (typeof age === 'number') out.push(age < 1 ? 'New on Algorand today' : `On Algorand for ${plural(age, 'day', 'days')}`)
  if (payers && typeof payers.distinct === 'number') {
    if (payers.distinct === 0) out.push('No payments found yet')
    else out.push(payers.distinct === 1 ? 'Paid by 1 wallet' : `Paid by ${n(payers.distinct)} different wallets`)
  }
  if (seller?.known && seller.settlements > 0) {
    const since = seller.firstSeen ? day(seller.firstSeen) : null
    out.push(`${plural(seller.settlements, 'payment', 'payments')} as a seller${since ? ` since ${since}` : ''}`)
  }
  return out
}

type View =
  | { s: 'idle' }
  | { s: 'loading'; q: string }
  | { s: 'done'; q: string; outcome: CheckOutcome }

const TROUBLE: Record<Exclude<CheckOutcome['kind'], 'ok'>, { gate: string; title: string }> = {
  bad_input: { gate: 'Cannot read that', title: 'We cannot read that.' },
  rate_limited: { gate: 'One moment', title: 'Too many checks in a row.' },
  failed: { gate: 'Could not check', title: 'Could not check.' },
}

function errorText(o: Exclude<CheckOutcome, { kind: 'ok' }>): string {
  if (o.kind === 'bad_input') return plainTrouble(o.message ?? 'That does not look like an Algorand address or a service link.')
  if (o.kind === 'rate_limited') {
    const s = o.retryAfterSeconds
    return `Try again in ${s && s > 0 ? plural(Math.ceil(s), 'second', 'seconds') : 'a minute'}.`
  }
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

/** What the service itself calls its answers. On this page they are said in our own words (SAID). */
const ITS_WORDS = ['looks safe to pay', 'be careful', "don't pay", 'not enough history yet']

/** The server's sentence, unless it only says the verdict again. */
function headlineOf(r: CheckResult): string | null {
  const text = r.headline.trim()
  return !text || ITS_WORDS.includes(text.replace(/\.$/, '').toLowerCase()) ? null : sentence(text)
}

/** The one sentence a screen reader hears. */
function saidOf(view: View): string {
  if (view.s === 'idle') return ''
  if (view.s === 'loading') return 'Checking.'
  if (view.outcome.kind !== 'ok') return `${TROUBLE[view.outcome.kind].title} ${errorText(view.outcome)}`
  const r = view.outcome.result
  return `${SAID[r.verdict]}. ${headlineOf(r) ?? (r.reasons[0] ? plainAlgorandReason(r, r.reasons[0]) : '')}`.trim()
}

function Answer({ view, onRetry, onAgain, below }: { view: Exclude<View, { s: 'idle' }>; onRetry: (q: string) => void; onAgain: () => void; /** The detailed report, for an address that has one. */ below?: ReactNode }) {
  const [slow, setSlow] = useState(false)
  const loadingQ = view.s === 'loading' ? view.q : null
  useEffect(() => {
    setSlow(false)
    if (loadingQ === null) return
    const id = window.setTimeout(() => setSlow(true), 8000)
    return () => window.clearTimeout(id)
  }, [loadingQ])

  const { state } = gateOf(view)
  if (view.s === 'loading') {
    return (
      <AnswerFloor state={state} title="Checking." lead={slow ? 'Still checking. This can take a few more seconds.' : 'Reading Algorand, live.'}>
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
  return (
    <AnswerFloor
      state={state}
      title={`${SAID[r.verdict]}.`}
      lead={headlineOf(r)}
      about={short(what, 6)}
      under={
        <>
          <Checked lead={r.address && r.resolvedFrom === 'url' ? 'This link pays' : null} value={what} shown={short(what, 6)} explorerUrl={r.explorerUrl} />
          <Facts items={factsOf(r)} />
          <p className="mt-4 text-small text-foreground/80">Read live from Algorand, {ago(r.checkedAt)}.</p>
        </>
      }
      below={below}
    >
      {r.reasons.length > 0 && <ReasonList reasons={r.reasons.map((x) => ({ tone: x.tone, text: plainAlgorandReason(r, x) }))} />}
      <NextStep
        actions={
          <>
            <Button type="button" onClick={onAgain}>
              Check another
            </Button>
            <CopyButton value={`${window.location.origin}/check/algorand?q=${encodeURIComponent(view.q)}`} label="Copy the link" what="a link to this answer" />
          </>
        }
      >
        {NEXT[r.verdict]}
      </NextStep>
    </AnswerFloor>
  )
}

// ---- Explainers ----

/** The three answers in short. The exact rules stand under "How we decide". */
const MEANINGS: readonly Meaning[] = [
  { answer: 'ok', label: SAID.safe, text: 'At least 30 days old, paid by at least 3 different wallets, and nothing found against it.' },
  { answer: 'careful', label: SAID.careful, text: 'Less than 7 days old, or most of its money came from one wallet or from its own. A person should look.' },
  { answer: 'stop', label: SAID.dont_pay, text: 'Blocked by the payment service sellers there use. Or a payment would fail: it cannot receive USDC yet, for example because it was never used.' },
]

const RULES: { tone: Tone; label: string; text: string }[] = [
  {
    tone: 'good',
    label: SAID.safe,
    text: 'nothing listed under the next two answers applies, the account is at least 30 days old, and at least 3 different wallets have paid it.',
  },
  {
    tone: 'warn',
    label: 'Be careful',
    text: 'the account is less than 7 days old, most of the USDC it received came from wallets linked to it (wallets it created, or the wallet that created it), or a single wallet made most of its payments.',
  },
  {
    tone: 'bad',
    label: "Don't pay",
    text: 'the payment service that Algorand sellers use has blocked this one, the address cannot receive USDC so a payment would fail, or the address does not exist on Algorand.',
  },
  { tone: 'neutral', label: 'Everything else', text: 'not enough history yet.' },
]

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline'

/** The names an engineer calls the paid checks by, with the question each one answers. */
const TOOLS: readonly (readonly [string, string])[] = [
  ['verify_agent', 'is this agent registered, and did it prove its wallet?'],
  ['reputation_score', 'how has it behaved, out of 1000?'],
  ['risk_check', 'ALLOW, WARN or DENY, with the reasons.'],
  ['agent_passport', 'all of the above in one answer.'],
  ['agent_batch_audit', 'ALLOW, WARN or DENY for each agent on a list.'],
  ['pay_check', 'the detailed report on an Algorand address.'],
]

/** The paid endpoint, reached the way every other call on this page is. One send, never retried. */
const postReport: Poster = (body, headers) => apiFetch(PAY_CHECK_PATH, { method: 'POST', body, headers, timeoutMs: 120_000 })

type Pay = { s: 'idle' } | PayStep | { s: 'paid'; bought: Bought } | { s: 'stopped'; stop: Stop }

function ReportOffer({ result, onBusy }: { result: CheckResult; onBusy: (busy: boolean) => void }) {
  const address = result.address as string
  const priceUsd = result.fullReport.priceUsd
  const price = formatUsd(priceUsd)
  const w = useCheckWallet()
  const [pay, setPay] = useState<Pay>(() => {
    const b = loadBought(address)
    return b ? { s: 'paid', bought: b } : { s: 'idle' }
  })
  /** Which attempt is current: a wallet that answers after a cancel, or after the visitor left, is ignored. */
  const attempt = useRef(0)
  const release = useRef<(() => void) | null>(null)

  const inFlight = pay.s === 'checking' || pay.s === 'signing' || pay.s === 'confirming'
  useEffect(() => {
    onBusy(inFlight)
  }, [inFlight, onBusy])
  // Leaving while the payment is out makes its answer unreadable; the browser asks first.
  useEffect(() => {
    if (pay.s !== 'confirming') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [pay.s])
  // Unmounting before the payment is sent drops any signature that arrives later.
  useEffect(
    () => () => {
      attempt.current += 1
      release.current?.()
      onBusy(false)
    },
    [onBusy],
  )
  // The same report bought from the Paid checks list below shows up here as well.
  useEffect(() => {
    const onBought = (e: Event) => {
      if ((e as CustomEvent<{ address?: string }>).detail?.address !== address) return
      const b = loadBought(address)
      if (b) setPay((p) => (p.s === 'idle' || p.s === 'stopped' ? { s: 'paid', bought: b } : p))
    }
    window.addEventListener(REPORT_BOUGHT_EVENT, onBought)
    return () => window.removeEventListener(REPORT_BOUGHT_EVENT, onBought)
  }, [address])

  const start = async () => {
    if (w.paying) return
    const mine = ++attempt.current
    const alive = () => mine === attempt.current
    const done = w.holdPayment()
    release.current = done
    try {
      // The connected wallet pays; with none, the wallet list opens once the terms are in.
      const end = await purchase({
        post: postReport,
        body: reportBody(address),
        expectedUsd: priceUsd,
        what: 'the report',
        read: readReport,
        wallet: w.wallet,
        askWallet: w.askWallet,
        alive,
        step: (s) => {
          if (alive()) setPay(s)
        },
      })
      if (end === null) return
      if (end.kind === 'closed') {
        setPay({ s: 'idle' })
        return
      }
      if (end.kind === 'stopped') {
        setPay({ s: 'stopped', stop: end.stop })
        if (end.stop.kind === 'pending' || end.stop.kind === 'unknown' || end.stop.kind === 'paid_unreadable') w.refreshBalance()
        return
      }
      const bought: Bought = { report: end.answer, tx: end.tx, amountUsd: end.amountUsd }
      saveBought(address, bought)
      setPay({ s: 'paid', bought })
      w.refreshBalance()
    } finally {
      done()
      if (release.current === done) release.current = null
    }
  }

  /** Stop waiting for the wallet. A signature that still arrives is dropped, never sent. */
  const cancelSigning = () => {
    attempt.current += 1
    release.current?.()
    release.current = null
    setPay({ s: 'stopped', stop: { kind: 'cancelled' } })
  }

  if (pay.s === 'paid') return <ReportView bought={pay.bought} />

  // A payment that is out, or went through, is not offered a second time on this screen.
  const canBuy = !(pay.s === 'stopped' && paymentIsOut(pay.stop))

  return (
    <Panel tone="ink" className="rise mt-[var(--gap)]">
      <section aria-label="Detailed report" className="grid items-center gap-x-[var(--gap)] gap-y-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div>
          <h3 className="text-title font-semibold">Who pays this address?</h3>
          <p className="mt-3 max-w-[56ch] text-body text-foreground/85">
            The detailed report: its ten biggest payers, its last ten payments, and the wallet that created it.
          </p>
          {/* Only while it can still be bought: once a payment is out, "nothing is charged" would be false. */}
          {canBuy && (
            <p className="mt-3 max-w-[62ch] text-small text-foreground/80">
              Paid in USDC on Algorand from your own wallet. Network fees are covered. If the report cannot be produced, nothing is charged.
            </p>
          )}
        </div>
        <div className="min-w-0">
          {pay.s === 'stopped' && <StopBox stop={pay.stop} noun="report" className={cn(canBuy && 'mb-4')} />}
          {pay.s === 'checking' || pay.s === 'signing' || pay.s === 'confirming' ? (
            <PayProgress step={pay} price={price} onCancel={cancelSigning} />
          ) : (
            canBuy && (
              <Button type="button" size="lg" className="w-full" onClick={() => void start()} disabled={pay.s === 'quoting' || pay.s === 'wallet' || w.paying}>
                {(pay.s === 'quoting' || pay.s === 'wallet') && <Loader2 size={17} className="animate-spin motion-reduce:animate-none" />}
                Buy the report for {price}
              </Button>
            )
          )}
        </div>
      </section>
    </Panel>
  )
}

const FIELD = 'check-algorand-q'

export default function Check() {
  usePageMeta({
    title: 'Before you pay: check an Algorand address | A-Identity',
    description:
      'Paste an Algorand address or the web address of a service and see in seconds whether it is OK to pay, with the reasons. Read live from public data. Free, no account.',
    canonical: 'https://a-identity.xyz/check/algorand',
  })

  const [params, setParams] = useSearchParams()
  const urlQ = (params.get('q') ?? '').trim()
  const [input, setInput] = useState('')
  const [view, setView] = useState<View>({ s: 'idle' })
  /** A report payment is out: a new check now would unmount it mid-payment. */
  const [payBusy, setPayBusy] = useState(false)
  const seq = useRef(0)
  const [runId, setRunId] = useState(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const answerRef = useRef<HTMLDivElement>(null)

  const run = useCallback(async (q: string) => {
    const id = ++seq.current
    const startedAt = performance.now()
    setRunId(id)
    setView({ s: 'loading', q })
    const outcome = await runCheck(q)
    await tokenIsIn(startedAt)
    // A newer check (or a navigation back to the empty page) wins over a slow older one.
    if (id !== seq.current) return
    setView({ s: 'done', q, outcome })
  }, [])

  // Deep links, submits and the back button all arrive here.
  useEffect(() => {
    if (!urlQ) {
      seq.current++
      setInput('')
      setView({ s: 'idle' })
      return
    }
    setInput(urlQ)
    void run(urlQ)
  }, [urlQ, run])

  const submit = (raw: string) => {
    if (payBusy) return
    const q = raw.trim()
    if (!q) {
      document.getElementById(FIELD)?.focus()
      return
    }
    setInput(q)
    closeKeyboard(FIELD)
    if (q === urlQ) void run(q)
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

  useKeepInView(view.s === 'idle' ? 'idle' : view.s === 'loading' ? 'running' : 'answered', stageRef, answerRef, runId)
  useAnswerFocus(view.s === 'done', runId)

  const gate = gateOf(view)
  const result = view.s === 'done' && view.outcome.kind === 'ok' ? view.outcome.result : null
  const reportPrice = result?.fullReport?.priceUsd
  const hasPrice = typeof reportPrice === 'number' && Number.isFinite(reportPrice) && reportPrice > 0
  // The report is offered for an address that exists on Algorand; for one that was never used
  // it would be an empty page for money.
  const offerReport = !!result?.address && hasPrice && result.facts.payers !== null
  // What the Paid checks list knows about the address in the box: it was checked, what it
  // resolved to, and whether it was ever used (an empty report is not sold).
  const checked: CheckedAddress | null =
    view.s === 'done' && result ? { query: view.q, address: result.address, neverUsed: !!result.address && result.facts.payers === null } : null

  const busy = view.s === 'loading' || payBusy

  return (
    <ThemeScope surface="background" className="flex min-h-screen w-full flex-col">
      <CheckWalletProvider>
        <main className="w-full flex-1">
          <CheckStage
            title="Is it OK to pay?"
            lede="Paste an Algorand address, or the web address of a service that sells there. You get one clear answer, with the reasons."
            gate={gate.state}
            words={gate.words}
            stageRef={stageRef}
          >
            <AddressField
              id={FIELD}
              action="/check/algorand"
              label="Algorand address or service link"
              hint="This check is free. The detailed report and the checks for AI agents are paid."
              value={input}
              onChange={setInput}
              maxLength={512}
              onSubmit={onSubmit}
              busy={busy}
              busyLabel={payBusy ? 'Paying' : 'Checking'}
              placeholder="Address or link"
            />
            <Networks at="/check/algorand" />
          </CheckStage>

          <AnswerRegion regionRef={answerRef} busy={view.s === 'loading'} said={saidOf(view)}>
            {view.s !== 'idle' && (
              <Answer
                view={view}
                onRetry={(q) => void run(q)}
                onAgain={again}
                below={result && offerReport ? <ReportOffer key={result.address} result={result} onBusy={setPayBusy} /> : undefined}
              />
            )}
          </AnswerRegion>

          <Examples
            examples={EXAMPLES.filter((e) => e.q).map((e) => ({ label: e.label, value: e.q, shown: e.q.length > 24 ? short(e.q, 6) : e.q }))}
            active={view.s === 'idle' ? null : view.q}
            onPress={submit}
            disabled={busy}
          />

          <Meanings
            items={MEANINGS}
            lede={
              <>
                For everything else we say <span className="font-medium text-foreground">{SAID.unknown}</span>. New is not bad, but it never counts as an OK: treat it like Be careful.
              </>
            }
          />

          {/* Its own boundary: the prices arrive after the first render, so a snapshot taken
              with other prices (or none) re-renders this section alone, not the page. */}
          <Suspense fallback={null}>
            <PaidChecks boxValue={input} checked={checked} reportAddress={offerReport && result ? result.address : null} onCheckFirst={again} />
          </Suspense>

          <Band>
            <Split title="Who you can check here." lede="Everything on this page comes from public data, read live.">
              <Reach
                can={['Who gets the money: an Algorand address.', 'A service that sells on Algorand, by its web address.', 'An AI agent, by its number. These checks are paid.']}
                cannot={[
                  'A bank account or a card shop.',
                  'A service that is on no public list of sellers. Paste the address it asks you to pay instead.',
                  <>
                    An address on another network. Choose the network at the top, or{' '}
                    <Link to="/contact" className={link}>
                      send us the address
                    </Link>
                    .
                  </>,
                ]}
              />
              <Folds>
                <Fold title="How we decide">
                  <ul className="space-y-4">
                    {RULES.map((r) => {
                      const t = TONE_ICON[r.tone]
                      return (
                        <li key={r.label} className="flex gap-3.5">
                          <t.Icon size={20} className={cn('mt-1 shrink-0', t.cls)} aria-hidden="true" />
                          <span>
                            <span className="font-semibold text-foreground">{r.label}:</span> {r.text}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </Fold>
                <Fold title="What we read">
                  <p>Two public sources, read live: Algorand itself, and the public records of the payment service that sellers there use.</p>
                </Fold>
                <Fold title="The payments on Algorand">
                  <p>The payments behind these checks are on one page.</p>
                  <Link to="/proof/algorand" className={cn('mt-3 inline-flex min-h-11 items-center gap-1.5', link)}>
                    Every payment, with its receipt <ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                </Fold>
              </Folds>
            </Split>
          </Band>

          <ForAgents
            title="The detailed report, inside your product."
            object="plug"
            steps={[
              { title: 'You ask', text: 'Who gets the money: the address or the web address of the service.' },
              {
                title: 'We answer',
                text: hasPrice ? `The detailed report on that address. It costs ${formatUsd(reportPrice)} each time, paid from the agent's own wallet.` : "The detailed report on that address. It costs money each time, paid from the agent's own wallet.",
              },
              { title: 'You decide', text: 'You set the most it may spend on one check. Above that it stops before anything is signed. What happens after the answer is your own rule.' },
            ]}
            commands={[
              { title: 'Ask from an agent', note: 'Answers 402 with the payment terms', code: curlFor(result?.address ?? '<ALGORAND_ADDRESS>') },
              { title: 'Claude, Cursor, any MCP client', note: 'One command', code: MCP_COMMAND },
              { title: 'TypeScript', note: 'npm install @a-identity/trust-guard algosdk', code: SDK_SNIPPET },
            ]}
          >
            <p>Each call is paid over x402 on Algorand. What each paid tool answers:</p>
            <ul className="space-y-2">
              {TOOLS.map(([name, says]) => (
                <li key={name}>
                  <code className="font-mono text-small text-foreground">{name}</code>: {says}
                </li>
              ))}
            </ul>
            {result && (
              <>
                <p className="font-semibold text-foreground">The answer above, in codes</p>
                <p>
                  <code className="font-mono text-small text-foreground">verdict: {result.verdict}</code>
                </p>
                <ul className="space-y-3">
                  {result.reasons.map((x, i) => (
                    <li key={i}>
                      {x.code && <code className="break-all font-mono text-small text-foreground">{x.code}</code>}
                      <span className="block text-small [overflow-wrap:anywhere]">{x.text}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </ForAgents>
        </main>
      </CheckWalletProvider>
      <SiteFooter call={{ title: 'Ask before every payment.', text: 'See where the check goes in your product, or tell us who your agents pay.', to: '/how-it-works', label: 'Put it in your product', second: { href: '/contact', label: 'Talk to us' } }} />
    </ThemeScope>
  )
}
