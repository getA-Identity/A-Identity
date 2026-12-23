import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Loader2 } from 'lucide-react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import CheckStage from '../components/check/CheckStage'
import Networks from '../components/check/Networks'
import { AnswerRegion, AnswerWords, Checked, Facts, NextStep, Reading, ReasonList } from '../components/check/AnswerPanel'
import { CheckWalletProvider } from '../components/check/CheckWallet'
import PaidChecks, { type CheckedAddress } from '../components/check/PaidChecks'
import { PayProgress, StopBox } from '../components/check/Receipt'
import ReportView from '../components/check/ReportView'
import { REPORT_BOUGHT_EVENT, loadBought, saveBought, type Bought } from '../components/check/bought'
import { day, n, plural, sentence } from '../components/check/format'
import { tokenIsIn, useKeepInView } from '../components/check/gateMotion'
import { GATE_OF, TONE_ICON, VERDICTS, type Tone, type Verdict } from '../components/check/tones'
import { useCheckWallet } from '../components/check/walletContext'
import { AddressField } from '../components/site/AddressField'
import { CodeBlock } from '../components/site/CodeBlock'
import { CopyButton } from '../components/site/CopyButton'
import { Fold, Folds } from '../components/site/Fold'
import { type GateState } from '../components/site/Gate'
import { Button } from '../components/ui/button'
import { DisplayHeading } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { apiFetch, readJson } from '../lib/api'
import { paymentIsOut, purchase, type PayStep, type Stop } from '../lib/algorand/purchase'
import { PAY_CHECK_PATH, formatUsd, readReport, reportBody, type Poster } from '../lib/algorand/x402pay'
import { ago, short } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'

/**
 * /check/algorand: paste an Algorand address (or an x402 service link) and see, in plain words,
 * whether it looks safe to pay. Built for someone we send a link to, not for a developer: one
 * field, the gate with its owl giving the answer, a few short reasons under it. The paid checks
 * stand on their own rail further down.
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
  reasons: { tone: Tone; text: string }[]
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
 * The examples, standing on the rail as tokens (pills on a phone). An entry with an empty `q` is a slot waiting for a
 * real address and is not rendered, so a placeholder can never ship as a broken token.
 */
const EXAMPLES: { label: string; q: string }[] = [
  { label: 'A listed x402 seller', q: 'onestepchess.xyz' },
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

const oracle = new TrustGuard({ rail: 'algorand', onPaymentRequired: algorandPayer({ mnemonic, maxUsdPerCall: 10 }) })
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
const SAID: Record<Verdict, string> = { safe: 'Looks safe to pay', careful: 'Be careful', dont_pay: "Don't pay", unknown: 'Not enough history yet' }

const NEXT: Record<Verdict, string> = {
  safe: 'Compare the amount and the address with what you agreed, then pay from your own wallet. The decision is yours.',
  careful: 'Read the reasons and have a person decide. Ask the payee to confirm the address in a second way before any money moves.',
  dont_pay: 'Stop this payment. Ask the payee for the right address, and check that one here before you pay.',
  unknown: 'New is not bad: there is just not much to read yet. Ask the payee to confirm the address in a second way, and let a person decide.',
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
    out.push(`${plural(seller.settlements, 'x402 payment', 'x402 payments')}${since ? ` since ${since}` : ''}`)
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
  failed: { gate: 'No answer this time', title: 'No answer this time.' },
}

function errorText(o: Exclude<CheckOutcome, { kind: 'ok' }>): string {
  if (o.kind === 'bad_input') return o.message ?? 'That does not look like an Algorand address or a service link.'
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

/** The server's sentence, unless it only says the verdict again. */
function headlineOf(r: CheckResult): string | null {
  const text = r.headline.trim()
  return !text || text.replace(/\.$/, '').toLowerCase() === SAID[r.verdict].toLowerCase() ? null : sentence(text)
}

function Answer({ view, onRetry, onAgain }: { view: View; onRetry: (q: string) => void; onAgain: () => void }) {
  const [slow, setSlow] = useState(false)
  const loadingQ = view.s === 'loading' ? view.q : null
  useEffect(() => {
    setSlow(false)
    if (loadingQ === null) return
    const id = window.setTimeout(() => setSlow(true), 8000)
    return () => window.clearTimeout(id)
  }, [loadingQ])

  const { state } = gateOf(view)
  if (view.s === 'idle') return <AnswerWords state="idle" />
  if (view.s === 'loading') {
    return (
      <>
        <AnswerWords state={state} title="Checking.">
          {slow ? 'Still checking. This can take a few more seconds.' : 'Reading the Algorand ledger, live.'}
        </AnswerWords>
        <Reading />
      </>
    )
  }
  if (view.outcome.kind !== 'ok') {
    const { kind } = view.outcome
    return (
      <div className="pb-8">
        <AnswerWords state={state} title={TROUBLE[kind].title}>
          {errorText(view.outcome)}
        </AnswerWords>
        <Button type="button" className="mt-6" onClick={() => (kind === 'bad_input' ? onAgain() : onRetry(view.q))}>
          {kind === 'bad_input' ? 'Paste something else' : 'Try again'}
        </Button>
      </div>
    )
  }
  const r = view.outcome.result
  const what = r.address ?? r.query
  return (
    <div className="grid items-start gap-x-16 gap-y-8 pb-8 lg:grid-cols-[minmax(0,1fr)_372px]">
      <div className="min-w-0">
        <AnswerWords state={state} title={`${SAID[r.verdict]}.`}>
          {headlineOf(r)}
        </AnswerWords>
        <Checked lead={r.address && r.resolvedFrom === 'url' ? 'This link pays' : null} value={what} shown={short(what, 6)} explorerUrl={r.explorerUrl} />
        {r.reasons.length > 0 && <ReasonList className="mt-5" reasons={r.reasons} />}
        <Facts items={factsOf(r)} />
      </div>
      <div className="lg:pt-9">
        <NextStep
          actions={
            <>
              <Button type="button" variant="secondary" onClick={onAgain}>
                Check another
              </Button>
              <CopyButton value={`${window.location.origin}/check/algorand?q=${encodeURIComponent(view.q)}`} label="Copy the link" what="a link to this answer" />
            </>
          }
        >
          {NEXT[r.verdict]}
        </NextStep>
        <p className="mt-4 px-6 text-[15px] sm:px-7 text-foreground/75">Read live from the Algorand ledger, {ago(r.checkedAt)}.</p>
      </div>
    </div>
  )
}

// ---- Explainers ----

const RULES: { tone: Tone; label: string; text: string }[] = [
  {
    tone: 'good',
    label: 'Looks safe',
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
    text: 'the x402 facilitator has blocked this seller, the address cannot receive USDC so a payment would fail, or the address does not exist on Algorand.',
  },
  { tone: 'neutral', label: 'Everything else', text: 'not enough history yet.' },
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
    <section aria-label="Detailed report" className="mt-6 grid items-center gap-x-16 gap-y-5 rounded-[28px] bg-card px-7 py-7 sm:px-9 sm:py-8 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div>
        <h3 className="text-[clamp(1.375rem,1.2rem+0.6vw,1.75rem)] font-semibold leading-tight tracking-[-0.024em]">Who pays this address?</h3>
        <p className="mt-2 max-w-[56ch] text-[17px] leading-relaxed text-foreground/80">
          The detailed report: its ten biggest payers, its last ten payments, and the wallet that created it.
        </p>
      </div>
      <div className="min-w-0 lg:max-w-[400px]">
        {pay.s === 'stopped' && <StopBox stop={pay.stop} noun="report" className="mb-4" />}
        {pay.s === 'checking' || pay.s === 'signing' || pay.s === 'confirming' ? (
          <PayProgress step={pay} price={price} onCancel={cancelSigning} />
        ) : (
          canBuy && (
            <Button type="button" size="lg" className="w-full sm:w-auto" onClick={() => void start()} disabled={pay.s === 'quoting' || pay.s === 'wallet' || w.paying}>
              {(pay.s === 'quoting' || pay.s === 'wallet') && <Loader2 size={17} className="animate-spin motion-reduce:animate-none" />}
              Buy the report for {price}
            </Button>
          )
        )}
      </div>
      <p className="max-w-[66ch] text-[15px] leading-relaxed text-foreground/75 lg:col-span-2">
        Paid in USDC on Algorand from your own wallet. Network fees are covered. If the report cannot be produced, nothing is charged.
      </p>
    </section>
  )
}

const FIELD = 'check-algorand-q'

export default function Check() {
  usePageMeta({
    title: 'Before you pay: check an Algorand address | A-Identity',
    description:
      'Paste an Algorand address or an x402 service link and see in seconds whether it looks safe to pay. Read live from the Algorand ledger and public x402 records.',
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
  const gateRef = useRef<HTMLDivElement>(null)
  const answerRef = useRef<HTMLElement>(null)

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
    // Closes the phone keyboard so the answer is not hidden behind it.
    document.getElementById(FIELD)?.blur()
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

  useKeepInView(view.s === 'idle' ? 'idle' : view.s === 'loading' ? 'running' : 'answered', gateRef, answerRef, runId)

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

  return (
    <ThemeScope surface="background" className="flex min-h-screen w-full flex-col">
      <SiteHeader />
      <CheckWalletProvider>
        <main className="w-full flex-1">
          <CheckStage
            title="Is it safe to pay?"
            lede="Paste an Algorand address or a service link. We read the ledger and say whether it looks safe to pay, with the reasons."
            tokens={EXAMPLES.filter((e) => e.q).map((e) => ({ label: e.label, value: e.q }))}
            active={view.s === 'idle' ? null : view.q}
            onToken={submit}
            disabled={view.s === 'loading' || payBusy}
            gate={gate.state}
            words={gate.words}
            run={runId}
            gateRef={gateRef}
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
              busy={view.s === 'loading' || payBusy}
              busyLabel={payBusy ? 'Paying' : 'Checking'}
              placeholder="Address or link"
            />
            <Networks at="/check/algorand" />
          </CheckStage>

          <AnswerRegion regionRef={answerRef} busy={view.s === 'loading'}>
            <Answer view={view} onRetry={(q) => void run(q)} onAgain={again} />
            {view.s === 'done' && result && offerReport && <ReportOffer key={result.address} result={result} onBusy={setPayBusy} />}
          </AnswerRegion>

          {/* Its own boundary: the prices arrive after the first render, so a snapshot taken
              with other prices (or none) re-renders this section alone, not the page. */}
          <Suspense fallback={null}>
            <PaidChecks boxValue={input} checked={checked} reportAddress={offerReport && result ? result.address : null} onCheckFirst={again} />
          </Suspense>

          <SectionShell className="!pt-6">
            <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
              <DisplayHeading className="max-w-[12ch]">Read it the long way.</DisplayHeading>
              <Folds>
                <Fold title="How we decide">
                  <ul className="space-y-4">
                    {RULES.map((r) => {
                      const t = TONE_ICON[r.tone]
                      return (
                        <li key={r.label} className="flex gap-3.5 leading-normal">
                          <t.Icon size={20} className={cn('mt-0.5 shrink-0', t.cls)} aria-hidden="true" />
                          <span>
                            <span className="font-semibold text-foreground">{r.label}:</span> {r.text}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  <p className="mt-5">All of it is read live from public data: the Algorand ledger and the x402 facilitator's public records.</p>
                </Fold>
                <Fold title="For AI agents">
                  <p>
                    Some computer programs, called AI agents, now buy and sell from each other on their own. Each one has an ID number, a bit like a
                    company registration number. If you run one, or you are about to pay one, the paid checks above look it up before any money moves.
                  </p>
                </Fold>
                <Fold title="For developers">
                  <p>
                    {hasPrice
                      ? `An AI agent can buy the same detailed report for ${formatUsd(reportPrice)} per call, paid over x402 on Algorand.`
                      : 'An AI agent can buy the same detailed report, paid per call over x402 on Algorand.'}
                  </p>
                  <CodeBlock className="mt-4" title="Ask from an agent" note="Answers 402 with the payment terms" code={curlFor(result?.address ?? '<ALGORAND_ADDRESS>')} />
                  <p className="mt-7">
                    Or add the check to your agent. It pays from its own account, and anything above its limit is refused before it signs.
                  </p>
                  <div className="mt-4 space-y-4">
                    <CodeBlock title="Claude, Cursor, any MCP client" note="One command" code={MCP_COMMAND} />
                    <CodeBlock title="TypeScript" note="npm install @a-identity/trust-guard algosdk" code={SDK_SNIPPET} />
                  </div>
                  <Link
                    to="/proof/algorand"
                    className="mt-4 inline-flex min-h-11 items-center gap-1.5 font-medium text-accent underline underline-offset-4 hover:no-underline dark:text-[#b79cff]"
                  >
                    Every payment, with its transaction <ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                </Fold>
              </Folds>
            </div>
          </SectionShell>
        </main>
      </CheckWalletProvider>
      <SiteFooter call={{ title: 'Your agent can ask too.', text: 'The same question, asked by the agent itself before every payment.', to: '/intro', label: 'Set it up' }} />
    </ThemeScope>
  )
}
