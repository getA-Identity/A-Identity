import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import { AnswerFloor, AnswerRegion, Checked, NextStep, Reading, ReasonList } from '../components/check/AnswerPanel'
import CheckStage from '../components/check/CheckStage'
import Examples from '../components/check/Examples'
import ForAgents from '../components/check/ForAgents'
import Meanings, { type Meaning } from '../components/check/Meanings'
import Networks from '../components/check/Networks'
import { closeKeyboard, useAnswerFocus, useKeepInView } from '../components/check/gateMotion'
import { named, plainPaidReason } from '../components/check/plain'
import Reach from '../components/check/Reach'
import { type Tone } from '../components/check/tones'
import { AddressField } from '../components/site/AddressField'
import { Band, Split, nth } from '../components/site/Band'
import { CodeBlock } from '../components/site/CodeBlock'
import { Fold, Folds } from '../components/site/Fold'
import { type GateState } from '../components/site/Gate'
import { Notice } from '../components/site/Notice'
import { RailSteps, type RailStep } from '../components/site/RailSteps'
import { Tag } from '../components/site/Tag'
import { Button } from '../components/ui/button'
import { payStepLabel, useEvmPayer } from '../components/app/wallet/PayWallet'
import { apiFetch, readJson } from '../lib/api'
import {
  CHECK_TOOL,
  STATUS_PATH,
  addressUrl,
  formatUsd,
  moneyMayBeOut,
  normalizeAgentId,
  purchase,
  readStatus,
  stopText,
  toolPath,
  txUrl,
  type PaidAnswer,
  type RailStatus,
  type Step,
  type Stop,
  type Verdict,
} from '../lib/celo/x402pay'
import { CHAIN_BY_ID } from '../lib/chains'
import { ChainStop } from '../lib/evm-chain'
import { ago, short } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'
import { getInjectedWallets, refreshInjectedWallets, walletConnectEnabled } from '../lib/wallets'

/**
 * /check/celo: buy one ALLOW / WARN / DENY check on Celo mainnet from your own EVM wallet.
 * Built for someone we send a link to (a team trying the product from outside), not for a
 * developer: connect, approve one signature for the published price, read the verdict and
 * open the receipt.
 *
 * What the wallet signs and what the page refuses live in lib/celo/x402pay.ts, which the
 * backend suite drives with a fake wallet. This file is the screen: the gate, the five steps
 * driven by where the payment really is, the honest sentence for each ending, and the receipt.
 * Nothing here holds a key, and nothing is sent before the person approves it in the wallet.
 */

const CELO = CHAIN_BY_ID.celo
const TOOL = CHECK_TOOL
const EXPLORER = CELO.explorer ?? 'https://celoscan.io'
const STATUS_API = `https://a-identity.xyz${STATUS_PATH}`
const TOOL_API = `https://a-identity.xyz${toolPath(TOOL)}`

/** The examples: they fill the field and pay nothing. A bare id is Celo's on this page: normalizeAgentId scopes it before it is sent. */
const EXAMPLES: { label: string; value: string }[] = [
  { label: 'Our Celo agent #9759', value: '#9759' },
  { label: 'Celo agent #1', value: '#1' },
]

/**
 * An id this check cannot read, refused before anything is asked of the wallet, so nobody pays for an
 * answer that can only be "id not reached": a leftover "#" that did not normalize (a stray "#", "#12a",
 * "# 9759"), or an ERC-8004 CAIP-10 id on a chain the registry does not know.
 */
function unreadableAgentId(agentId: string): string | null {
  const why = `${agentId} is not an agent number this check can read. Type a number such as #9759, or an address that starts with 0x.`
  if (agentId.startsWith('#')) return why
  const m = /^eip155:(\d+):8004\/\d{1,78}$/i.exec(agentId)
  if (m && !Object.values(CHAIN_BY_ID).some((c) => c.chainId === Number(m[1]))) return why
  return null
}

/**
 * Whether this browser has anything to pay from: an injected EVM wallet, or WalletConnect when this
 * deployment configures it. Without either, the wallet picker would open on an empty list, so the page
 * says so instead. Extensions announce themselves a beat late, so a first "none" is asked again once.
 */
async function walletAvailable(): Promise<boolean> {
  if (walletConnectEnabled()) return true
  refreshInjectedWallets()
  if (getInjectedWallets().length > 0) return true
  await new Promise((resolve) => setTimeout(resolve, 300))
  refreshInjectedWallets()
  return getInjectedWallets().length > 0
}

type View =
  | { s: 'idle' }
  | { s: 'wallet' }
  | { s: Step; from: string; wallet: string }
  | { s: 'paid'; agentId: string; answer: PaidAnswer; from: string }
  | { s: 'stopped'; stop: Stop }

/** The answer in plain words. The tool's own word for it (ALLOW, WARN, DENY) is in the full answer. */
const VERDICT: Record<Verdict, { state: GateState; title: string; text: string; tone: Tone; next: string }> = {
  ALLOW: {
    state: 'ok',
    title: 'OK to pay',
    text: 'text-ok',
    tone: 'neutral',
    next: 'Compare the amount and the address with what you agreed, then pay from your own wallet. The decision is yours.',
  },
  WARN: {
    state: 'careful',
    title: 'Be careful',
    text: 'text-warn',
    tone: 'warn',
    next: 'Read the reasons and have a person decide before any money moves.',
  },
  DENY: {
    state: 'stop',
    title: "Don't pay",
    text: 'text-danger',
    tone: 'bad',
    next: 'Stop this payment. Ask the agent\'s owner to explain the reasons before you think about it again.',
  },
}

/** The three answers of this check, with what to do about each. */
const MEANINGS: readonly Meaning[] = [
  { answer: 'ok', label: VERDICT.ALLOW.title, text: 'Compare the amount and the address with what you agreed, then pay from your own wallet.' },
  { answer: 'careful', label: VERDICT.WARN.title, text: VERDICT.WARN.next },
  { answer: 'stop', label: VERDICT.DENY.title, text: "Stop this payment and ask the agent's owner to explain the reasons." },
]

const link = 'font-medium text-accent underline underline-offset-4 hover:no-underline'

// ---- receipts kept for this tab, so a reload does not lose what was paid for ----

type Receipt = { agentId: string; decision: Verdict | null; tx: string | null; at: string; amountUsd: number | null }
const RECEIPTS_KEY = 'a-identity:check-celo'

function isReceipt(x: unknown): x is Receipt {
  const r = x as Partial<Receipt> | null
  return !!r && typeof r.agentId === 'string' && typeof r.at === 'string' && (r.tx === null || typeof r.tx === 'string')
}

function loadReceipts(): Receipt[] {
  try {
    const raw = window.sessionStorage.getItem(RECEIPTS_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(list) ? list.filter(isReceipt) : []
  } catch {
    return []
  }
}

function saveReceipt(r: Receipt): Receipt[] {
  const list = [r, ...loadReceipts().filter((x) => !(r.tx && x.tx === r.tx))].slice(0, 20)
  try {
    window.sessionStorage.setItem(RECEIPTS_KEY, JSON.stringify(list))
  } catch {
    /* storage can be off; the receipt is still on screen */
  }
  return list
}

// ---- small pieces ----

function TxLink({ tx }: { tx: string }) {
  return (
    <a href={txUrl(EXPLORER, tx)} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-0.5 break-all font-mono ${link}`}>
      {short(tx, 6)}
      <ArrowUpRight size={14} className="shrink-0" aria-hidden="true" />
    </a>
  )
}

function AddrLink({ address }: { address: string }) {
  return (
    <a
      href={addressUrl(EXPLORER, address)}
      target="_blank"
      rel="noopener noreferrer"
      title={address}
      className="font-mono underline decoration-foreground/40 underline-offset-4 hover:decoration-foreground"
    >
      {short(address, 4)}
    </a>
  )
}

/** "Celo (eip155:42220)" as the service names it, without the number. */
const networkSaid = (s: string) => s.replace(/\s*\([a-z0-9]+:[^)]*\)/gi, '')

/** Where a payment is, in one line and one sentence. */
function progressOf(view: View, price: string, walletStep: string, chainName: string, walletName?: string): { line: string; sub: string | null } {
  if (view.s === 'wallet')
    return {
      line: payStepLabel(walletStep as 'idle' | 'choosing' | 'connecting' | 'switching' | 'ready', chainName, walletName),
      sub: 'Your wallet asks you to connect this site and to switch to Celo. Nothing is paid yet.',
    }
  if (view.s === 'quoting') return { line: 'Reading the price...', sub: 'The page compares the network, the coin, the receiver and the price with what we publish, before your wallet is asked anything.' }
  if (view.s === 'checking') return { line: 'Checking the USDC in your wallet...', sub: null }
  if (view.s === 'signing') return { line: `Approve the ${price} payment in your wallet`, sub: 'You approve once. The Celo payment service sends the payment and pays the network fee.' }
  if (view.s === 'confirming') return { line: 'Paying on Celo...', sub: 'This can take up to half a minute. Keep this page open.' }
  return { line: '', sub: null }
}

/** The same, on the floor where the answer will stand. */
function Progress({ view, line, sub, walletName, onCancel }: { view: View; line: string; sub: string | null; walletName?: string; onCancel: () => void }) {
  const from = view.s === 'quoting' || view.s === 'checking' || view.s === 'signing' || view.s === 'confirming' ? view.from : null
  return (
    <AnswerFloor
      state="looking"
      title={line}
      lead={
        <>
          {from && (
            <>
              Paying from <span className="font-mono">{short(from, 4)}</span>
              {walletName ? ` in ${walletName}` : ''}.{' '}
            </>
          )}
          {sub}
        </>
      }
      under={
        /* Every step before the payment is sent can be left: the wallet's connect and switch, the quote, the balance read and the signature. */
        (view.s === 'wallet' || view.s === 'quoting' || view.s === 'checking' || view.s === 'signing') && (
          <Button type="button" variant="secondary" className="mt-6" onClick={onCancel}>
            Cancel
          </Button>
        )
      }
    >
      <Reading />
    </AnswerFloor>
  )
}

/** What a payment that ended without an answer is called: on the gate, and over its explanation. */
function stoppedAs(stop: Stop): { gate: string; title: string } {
  // This one is certain, so it says so first: the money went through.
  if (stop.kind === 'paid_unreadable') return { gate: 'You paid, no answer', title: 'You paid, but the answer did not arrive.' }
  return moneyMayBeOut(stop) ? { gate: 'Not sure yet', title: 'Look before you pay again.' } : { gate: 'Nothing was charged', title: 'Nothing was charged.' }
}

/** A refusal over the terms of the payment itself, not over what was typed or what the wallet holds. */
const offTerms = (stop: Stop) => stop.kind === 'refusal' && !/is not an agent number|Your wallet holds/.test(stop.text) && /quote|\brail\b|server|HTTP/i.test(stop.text)

/** What happened, in plain words. The money comes first in every one of them. */
function stopWords(stop: Stop): string {
  switch (stop.kind) {
    case 'no_wallet':
      return "We found no wallet in this browser. Install Rabby or MetaMask and reload this page, or on a phone open it in your wallet app's browser. Nothing was charged."
    case 'refusal':
      return offTerms(stop) ? 'What we were asked to pay did not match what we publish, so the page stopped before your wallet was asked. Nothing was charged.' : stopText(stop)
    case 'refused':
      return 'The payment service did not accept the payment. Nothing was charged.'
    case 'unavailable':
      return 'The check could not be made right now. Nothing was charged.'
    case 'paused': {
      const head = `Paying on Celo is paused on our side. ${stop.until ? `We try again after ${new Date(stop.until).toLocaleTimeString()}. ` : ''}`
      return stop.charged === 'unknown'
        ? `${head}Your payment might have been charged: we could not read the network to confirm that nothing moved. Look at the receiver before you pay again.`
        : `${head}Nothing was charged.`
    }
    case 'settle_failed':
      return 'The payment service did not complete the payment, and your approval was not used. Nothing was charged.'
    case 'unconfirmed':
      return 'Your payment might have been charged: the payment service started it but did not confirm it, and it can still go through. Look at this payment before you pay again.'
    case 'ambiguous':
      return 'The payment service did not answer in time, and your payment may still have gone through. Look at the receiver before you pay again.'
    case 'paid_unreadable':
      return stop.tx ? 'Your payment went through, but the answer could not be shown. Here is the receipt:' : stopText(stop)
    case 'unexpected':
      return 'Our service gave an answer this page does not understand. If your wallet shows a payment, it is on the list of payments on Celo.'
    default:
      return stopText(stop)
  }
}

/** The endings whose exact words (a reason of the payment service, an address) an engineer will ask for. */
const HAS_DETAIL: ReadonlySet<Stop['kind']> = new Set(['refused', 'unavailable', 'paused', 'settle_failed', 'unconfirmed', 'ambiguous', 'unexpected'])

/** One honest sentence for each way a payment can end without an answer. */
function Stopped({ stop, onAgain }: { stop: Stop; onAgain: () => void }) {
  return (
    <AnswerFloor state="error" title={stoppedAs(stop).title}>
      <NextStep
        title="What happened"
        actions={
          !moneyMayBeOut(stop) && (
            <Button type="button" onClick={onAgain}>
              Back to the field
            </Button>
          )
        }
      >
        <span className="break-words [overflow-wrap:anywhere]">
          {stopWords(stop)}
          {stop.kind === 'paid_unreadable' && stop.tx && (
            <>
              {' '}
              <TxLink tx={stop.tx} />
            </>
          )}
          {/* The payment the service named and did not confirm: where to look before paying again. */}
          {stop.kind === 'unconfirmed' && (
            <>
              {' '}
              <a href={txUrl(EXPLORER, stop.tx)} target="_blank" rel="noopener noreferrer" className={link}>
                See it in the public record
              </a>
              .
            </>
          )}
          {/* No answer in time, or a pause whose payment the server could not read: the receiver is where to look. */}
          {(stop.kind === 'ambiguous' || (stop.kind === 'paused' && stop.charged === 'unknown')) && (
            <>
              {' '}
              <a href={addressUrl(EXPLORER, stop.payTo)} target="_blank" rel="noopener noreferrer" className={link}>
                See the receiver in the public record
              </a>
              .
            </>
          )}
          {stop.kind === 'unexpected' && (
            <>
              {' '}
              <Link to="/proof/celo" className={link}>
                Open the list
              </Link>
              .
            </>
          )}
        </span>
        {(HAS_DETAIL.has(stop.kind) || offTerms(stop)) && (
          <p data-dev="" className="mt-4 text-small text-foreground/80 [overflow-wrap:anywhere]">
            For developers: {stopText(stop)}
          </p>
        )}
      </NextStep>
    </AnswerFloor>
  )
}

/** "eip155:42220:8004/9759" as a person says it. An address, or an id of another network, stays as it is. */
function saidId(agentId: string): string {
  const own = `${CELO.caip2}:8004/`
  return agentId.startsWith(own) ? `#${agentId.slice(own.length)}` : agentId
}

function Answer({ agentId, answer, from, onAgain }: { agentId: string; answer: PaidAnswer; from: string; onAgain: () => void }) {
  const v = answer.decision ? VERDICT[answer.decision] : null
  return (
    <AnswerFloor
      state={v?.state ?? 'unknown'}
      title={`${v?.title ?? 'Could not check'}.`}
      lead={answer.decision ? null : 'You paid and an answer came back, but it does not say OK, careful or stop.'}
      under={
        <>
          {/* The id as it was sent: a bare number was scoped to Celo first, and another chain's CAIP id names that chain, not Celo. */}
          <Checked lead="Agent" value={agentId} shown={saidId(agentId)} />
          <p className="mt-4 text-small text-foreground/80">
            {answer.celo && 'owner' in answer.celo ? (
              <>
                On Celo's public list of agents it is held by <AddrLink address={answer.celo.owner} />, read live.
              </>
            ) : answer.celo ? (
              <>Celo's public list of agents was not read for this one. The full answer says why.</>
            ) : (
              <>The answer says nothing about Celo's public list of agents.</>
            )}{' '}
            {answer.resolvedOn ? (
              <>Its ID and its score were read on {named(networkSaid(answer.resolvedOn))}. The risk level is </>
            ) : (
              <>The risk level is </>
            )}
            <span className="font-semibold text-foreground">{answer.risk ?? 'not stated'}</span>.
          </p>
        </>
      }
    >
      {answer.reasons.length > 0 && <ReasonList reasons={answer.reasons.map((text) => ({ tone: v?.tone ?? 'neutral', text: plainPaidReason(text) }))} />}
      <NextStep
        actions={
          <Button type="button" onClick={onAgain}>
            Check another
          </Button>
        }
      >
        {v?.next ?? 'Treat this like Be careful: a person should look first. The full answer is below.'}
      </NextStep>
      <NextStep tone="default" title="Your receipt">
        Paid {answer.amountUsd != null ? formatUsd(answer.amountUsd) : 'the published price'} in USDC from <AddrLink address={answer.payer ?? from} /> and
        sent by the Celo payment service, {answer.settledAt ? ago(answer.settledAt) : 'just now'}.{' '}
        {answer.tx ? (
          <>
            Receipt: <TxLink tx={answer.tx} />.
          </>
        ) : (
          'The payment service gave no receipt number for this payment. The payment is still recorded.'
        )}{' '}
        It is on{' '}
        <Link to="/proof/celo" className={link}>
          the list of payments on Celo
        </Link>
        .
      </NextStep>
      <Folds>
        <Fold size="sm" title="The full answer, for developers">
          <div data-dev="">
            <CodeBlock title="What the check returned" code={JSON.stringify(answer.raw, null, 2)} />
          </div>
        </Fold>
      </Folds>
    </AnswerFloor>
  )
}

/** Which of the five steps a payment is at. */
function stepOf(s: View['s']): number | null {
  if (s === 'idle' || s === 'wallet') return 0
  if (s === 'quoting' || s === 'checking') return 1
  if (s === 'signing') return 2
  if (s === 'confirming') return 3
  return s === 'paid' ? 4 : null
}

/** What the gate shows, and what is written on it. */
function gateOf(view: View): { state: GateState; words: string } {
  if (view.s === 'idle') return { state: 'idle', words: 'Who gets it?' }
  if (view.s === 'wallet' || view.s === 'signing') return { state: 'looking', words: 'Your turn' }
  if (view.s === 'stopped') return { state: 'error', words: stoppedAs(view.stop).gate }
  if (view.s !== 'paid') return { state: 'looking', words: 'Checking' }
  const v = view.answer.decision ? VERDICT[view.answer.decision] : null
  return v ? { state: v.state, words: v.title } : { state: 'unknown', words: 'Could not check' }
}

const FIELD = 'check-celo-q'

// ---- the page ----

export default function CeloCheck() {
  usePageMeta({
    title: 'Should you pay this agent? A check on Celo | A-Identity',
    description:
      'Type an agent number on Celo and pay for one check in USDC from your own wallet. No network fee for you. You get OK to pay, be careful or do not pay, with the reasons and a public receipt.',
    canonical: 'https://a-identity.xyz/check/celo',
  })

  const [params] = useSearchParams()
  const urlQ = (params.get('q') ?? '').trim().slice(0, 200)
  const [input, setInput] = useState('')
  const [view, setView] = useState<View>({ s: 'idle' })
  const [status, setStatus] = useState<RailStatus | 'down' | null>(null)
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const payer = useEvmPayer()
  /** Which attempt is current: a wallet that answers after a cancel, or after the visitor left, is ignored. */
  const attempt = useRef(0)
  /** What the person asked about, as typed: it says which token on the rail is the one that rolls. */
  const [asked, setAsked] = useState<string | null>(null)
  const [run, setRun] = useState(0)
  /** The last step a payment reached, so a stop can be shown where it happened. */
  const [reached, setReached] = useState(0)
  const stageRef = useRef<HTMLDivElement>(null)
  const answerRef = useRef<HTMLDivElement>(null)

  // Read after the first render, which has to match the saved page: ?q= and the receipts of this tab.
  useEffect(() => setInput(urlQ), [urlQ])
  useEffect(() => setReceipts(loadReceipts()), [])
  useEffect(() => {
    const at = stepOf(view.s)
    if (at !== null) setReached(at)
  }, [view.s])

  useEffect(() => {
    let live = true
    apiFetch(STATUS_PATH, { retries: 2, timeoutMs: 15_000 })
      .then((res) => readJson(res))
      .then((body) => {
        if (live) setStatus(readStatus(body) ?? 'down')
      })
      .catch(() => {
        if (live) setStatus('down')
      })
    return () => {
      live = false
    }
  }, [])

  const inFlight = view.s === 'wallet' || view.s === 'quoting' || view.s === 'checking' || view.s === 'signing' || view.s === 'confirming'
  // Leaving while the payment is out makes its answer unreadable; the browser asks first.
  useEffect(() => {
    if (view.s !== 'confirming') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [view.s])
  // Unmounting before the payment is sent drops any signature that arrives later.
  useEffect(() => () => void (attempt.current += 1), [])

  const rail = status && status !== 'down' ? status : null
  const priceUsd = rail?.prices[TOOL]
  const price = priceUsd != null ? formatUsd(priceUsd) : '$0.005'
  // What a bare number in the box is sent as, shown before anything is paid.
  const scoped = normalizeAgentId(input, CELO.caip2)
  const scopedHint = scoped !== input.trim() && scoped.startsWith(`${CELO.caip2}:8004/`) ? scoped : null

  const start = async (raw: string) => {
    // A bare number becomes Celo's CAIP-10 id here, so the rail is asked about the Celo agent the page names.
    const agentId = normalizeAgentId(raw, CELO.caip2)
    if (!agentId) {
      document.getElementById(FIELD)?.focus()
      return
    }
    if (inFlight) return
    setAsked(raw.trim())
    setRun((n) => n + 1)
    setReached(0)
    const unreadable = unreadableAgentId(agentId)
    if (unreadable) {
      setView({ s: 'stopped', stop: { kind: 'refusal', text: unreadable } })
      return
    }
    const mine = ++attempt.current
    const alive = () => mine === attempt.current
    setInput(agentId)
    closeKeyboard(FIELD)
    setView({ s: 'wallet' })

    // Nothing to pay from: say so, rather than open a picker with nothing in it.
    if (!payer.wallet && !(await walletAvailable())) {
      if (alive()) setView({ s: 'stopped', stop: { kind: 'no_wallet' } })
      return
    }
    if (!alive()) return

    let w: Awaited<ReturnType<typeof payer.prepare>>
    try {
      w = await payer.prepare(CELO)
    } catch (e) {
      if (!alive()) return
      const text = e instanceof Error ? e.message : String(e)
      const cancelled = (e instanceof ChainStop && e.kind === 'declined') || /^No wallet chosen/i.test(text) || /declined/i.test(text)
      setView({ s: 'stopped', stop: cancelled ? { kind: 'cancelled' } : { kind: 'wallet', wallet: payer.wallet?.name ?? 'Your wallet', text } })
      return
    }
    if (!alive()) return

    // The rail's status is read again for this payment: its payTo, USDC and price are what the quote is held against.
    let fresh: RailStatus | null = null
    try {
      fresh = readStatus(await readJson(await apiFetch(STATUS_PATH, { retries: 2, timeoutMs: 15_000 })))
    } catch {
      fresh = null
    }
    if (!alive()) return
    if (!fresh) {
      setStatus('down')
      setView({ s: 'stopped', stop: { kind: 'unavailable', reason: 'the Celo rail did not answer' } })
      return
    }
    setStatus(fresh)

    const end = await purchase({
      tool: TOOL,
      agentId,
      status: fresh,
      expectedNetwork: CELO.caip2,
      wallet: { name: w.wallet.name, from: w.from, request: (method, p) => w.provider.request({ method, params: p }) },
      // The tool routes answer any origin without credentials (the payment is the credential), so
      // these two calls send no cookie: a credentialed request to them is one a browser refuses.
      quote: async () => {
        const res = await apiFetch(toolPath(TOOL), { retries: 2, timeoutMs: 15_000, credentials: 'omit' })
        return { status: res.status, body: await readJson(res) }
      },
      // `name` is the header the answering rail reads: PAYMENT-SIGNATURE, or X-PAYMENT while a
      // deploy still has the backend from before x402 v2 answering (paymentHeaderName).
      post: async (header, body, name) => {
        const res = await apiFetch(toolPath(TOOL), {
          method: 'POST',
          headers: { 'content-type': 'application/json', [name]: header },
          body,
          timeoutMs: 90_000,
          credentials: 'omit',
        })
        return { status: res.status, body: await readJson(res) }
      },
      randomBytes: () => crypto.getRandomValues(new Uint8Array(32)),
      now: () => Math.floor(Date.now() / 1000),
      step: (s) => {
        if (alive()) setView({ s, from: w.from, wallet: w.wallet.name })
      },
      alive,
    })
    if (end === null || !alive()) return
    if (end.kind === 'stopped') {
      setView({ s: 'stopped', stop: end.stop })
      return
    }
    setView({ s: 'paid', agentId, answer: end.answer, from: w.from })
    setReceipts(
      saveReceipt({
        agentId,
        decision: end.answer.decision,
        tx: end.answer.tx,
        at: end.answer.settledAt ?? new Date().toISOString(),
        amountUsd: end.answer.amountUsd ?? priceUsd ?? null,
      }),
    )
  }

  /**
   * Stop waiting for the wallet. A connection or a signature that still arrives is dropped, never
   * used or sent. Before the quote nothing has been asked of the money, so the wallet step goes
   * straight back to the start; the signing step says what happened to it.
   */
  const cancel = () => {
    attempt.current += 1
    // Close an open wallet picker too, so a wallet chosen after the cancel is never asked to connect.
    payer.close()
    setView(view.s === 'wallet' ? { s: 'idle' } : { s: 'stopped', stop: { kind: 'cancelled' } })
  }

  const canPay = !inFlight && status !== 'down' && !rail?.pause

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (canPay) void start(input)
  }

  const again = () => {
    const field = document.getElementById(FIELD) as HTMLInputElement | null
    field?.focus({ preventScroll: true })
    field?.select()
    window.scrollTo({ top: 0 })
  }

  const gate = gateOf(view)
  // Every step says something new under the gate, so every step makes sure it can be seen, down to the button that stops it.
  useKeepInView(view.s === 'idle' ? 'idle' : 'answered', stageRef, answerRef, run * 10 + (stepOf(view.s) ?? 9), inFlight ? 380 : undefined)
  useAnswerFocus(view.s === 'paid' || view.s === 'stopped', run)

  const progress = progressOf(view, price, payer.step, CELO.name, payer.wallet?.name)
  const said = inFlight
    ? progress.line
    : view.s === 'stopped'
      ? stoppedAs(view.stop).title
      : view.s === 'paid'
        ? `${view.answer.decision ? VERDICT[view.answer.decision].title : 'Could not check'}. ${view.answer.reasons[0] ? plainPaidReason(view.answer.reasons[0]) : ''}`.trim()
        : ''

  const stoppedAt = view.s === 'stopped' ? reached : null
  const at = stoppedAt ?? stepOf(view.s) ?? 0
  const steps: RailStep[] = (
    [
      {
        id: 'celo-connect',
        title: 'You connect your wallet',
        children: 'Your browser wallet, Rabby or MetaMask for example, asks you to connect this site and to switch to Celo. It adds Celo first if it has never seen it.',
      },
      {
        id: 'celo-price',
        title: 'The page reads the price',
        children: (
          <>
            It stops if the network, the coin, the receiver or the price is not the one we publish.
            {rail && (
              <>
                {' '}
                Right now the money goes to <AddrLink address={rail.payTo} />, read live.
              </>
            )}
          </>
        ),
      },
      { id: 'celo-sign', title: 'You approve', children: `You approve exactly ${price} in USDC, once. The approval works for ten minutes and cannot be used twice. You pay no network fee.` },
      { id: 'celo-send', title: 'The payment is sent', children: 'The Celo payment service sends your payment and pays the network fee. Until then nothing has moved.' },
      {
        id: 'celo-answer',
        title: 'The answer comes back with a receipt',
        children: (
          <>
            One of the three answers, the reasons, a receipt anyone can look up, and a line on{' '}
            <Link to="/proof/celo" className={link}>
              the list of payments on Celo
            </Link>
            .
          </>
        ),
      },
    ] as const
  ).map((s, i) => ({ ...s, state: i < at ? ('done' as const) : i === at ? ('now' as const) : ('next' as const), aside: stoppedAt === i ? <Tag tone="careful">Stopped here</Tag> : undefined }))

  return (
    <ThemeScope surface="background" className="flex min-h-screen w-full flex-col">
      <main className="w-full flex-1">
        <CheckStage
          title="Should you pay this agent?"
          lede={`Type an agent's number on Celo, pay ${price} from your own wallet, and get one clear answer with the reasons.`}
          gate={gate.state}
          words={gate.words}
          stageRef={stageRef}
        >
          <div className={cn('min-w-0', !canPay && !inFlight && 'opacity-60')}>
            <AddressField
              id={FIELD}
              action="/check/celo"
              label="Agent number"
              hint={
                scopedHint ? (
                  <>
                    Checks agent {saidId(scopedHint)} on Celo. Each network numbers its own agents.
                  </>
                ) : (
                  'Paid in USDC, no network fee. Nothing moves until you approve it in your wallet.'
                )
              }
              value={input}
              onChange={setInput}
              maxLength={200}
              disabled={!canPay}
              onSubmit={onSubmit}
              placeholder="#9759"
              button={
                <>
                  Pay {price}
                  <span className="-ml-1 hidden sm:inline">and check</span>
                </>
              }
              busy={inFlight}
              busyLabel="Paying"
            />
          </div>
          <Networks at="/check/celo" />
        </CheckStage>

        <AnswerRegion regionRef={answerRef} busy={inFlight} said={said}>
          {inFlight ? (
            <Progress view={view} line={progress.line} sub={progress.sub} walletName={payer.wallet?.name} onCancel={cancel} />
          ) : view.s === 'stopped' ? (
            <Stopped stop={view.stop} onAgain={again} />
          ) : view.s === 'paid' ? (
            <Answer agentId={view.agentId} answer={view.answer} from={view.from} onAgain={again} />
          ) : null}
        </AnswerRegion>
        {/* prepare() opens this when no wallet is chosen yet (several installed, none remembered), so it must be mounted to be seen. */}
        {payer.picker}

        <Examples
          title="Or start with one of these. It fills the field and pays nothing."
          examples={EXAMPLES}
          active={asked}
          onPress={(v) => {
            setInput(v)
            again()
          }}
          disabled={inFlight}
          aside={
            /* Which wallet pays, with a way to change it: a remembered wrong pick is otherwise a dead end. */
            payer.wallet && (
              <>
                You pay from <span className="font-medium text-foreground">{payer.wallet.name}</span>.{' '}
                <button type="button" onClick={payer.change} disabled={inFlight} className={`min-h-11 disabled:opacity-50 ${link}`}>
                  Change
                </button>
              </>
            )
          }
        >
          {rail?.pause ? (
            <Notice tone="careful" role="status" title="Paying on Celo is paused on our side.">
              The payment service refused our last payment. Nothing can be bought until our balance there is topped up, and nothing is charged. We try again
              after {rail.pause.until ? new Date(rail.pause.until).toLocaleTimeString() : 'a while'}.
              <span data-dev="" className="mt-2 block text-small">For developers: {rail.pause.reason}</span>
            </Notice>
          ) : status === 'down' ? (
            <Notice role="status" title="Paying on Celo does not answer right now.">
              Nothing can be bought, and nothing was charged. Reload the page in a minute.
            </Notice>
          ) : null}
        </Examples>

        {receipts.length > 0 && (
          <Band size="tight">
            <Split title="Your receipts in this tab.">
              <ul className="divide-y divide-border border-y border-border text-body">
                {receipts.map((r, i) => (
                  <li key={`${r.tx ?? 'no-tx'}-${i}`} className="rise flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-4" style={nth(i)}>
                    <span className="min-w-0 break-all">
                      <span className="font-mono text-base">{r.agentId}</span>
                      {r.decision && <span className={`ml-3 font-medium ${VERDICT[r.decision].text}`}>{VERDICT[r.decision].title}</span>}
                    </span>
                    <span className="text-small text-foreground/80">
                      {r.amountUsd != null ? `${formatUsd(r.amountUsd)}, ` : ''}
                      {ago(r.at)}
                      {r.tx && (
                        <>
                          , <TxLink tx={r.tx} />
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </Split>
          </Band>
        )}

        <Meanings
          items={MEANINGS}
          lede={
            <>
              If it names none of the three, we say <span className="font-medium text-foreground">Could not check</span>. That never counts as an OK: treat it like Be careful.
            </>
          }
        />

        <Band tone="lilac">
          <Split
            title="One payment, five steps."
            lede="You need a little USDC on Celo and nothing else. A computer with a wallet in its browser is the simplest way. On a phone, open this page inside your wallet app."
          >
            <RailSteps name="celo" steps={steps} />
          </Split>
        </Band>

        <Band>
          <Split title="Who you can check here." lede="This page checks agents. It does not look at a coin or a payment link.">
            <Reach
              can={['An agent on Celo, by its number, like #9759.', 'An agent, by an address that starts with 0x.', `Each check costs ${price}, paid from your own wallet.`]}
              cannot={[
                'A bank account or a card shop.',
                <>
                  A coin or a payment link.{' '}
                  <Link to="/check" className={link}>
                    The free check
                  </Link>{' '}
                  reads those on Arbitrum One and {named('Robinhood Chain')}, without a wallet.
                </>,
                <>
                  A receiver on a network we do not have.{' '}
                  <Link to="/contact" className={link}>
                    Send us the address
                  </Link>
                  .
                </>,
              ]}
            />
            <Folds>
              <Fold title="What you approve in your wallet">
                <p>
                  One payment of the amount you see, in USDC, from your address to ours. The approval is valid for ten minutes and cannot be used again. It moves
                  nothing by itself: the money moves when the Celo payment service sends it.
                </p>
              </Fold>
              <Fold title="Every payment is on a public list">
                <p>
                  Every payment for a check, ours marked as ours, is on{' '}
                  <Link to="/proof/celo" className={link}>
                    the list of payments on Celo
                  </Link>
                  . New ones arrive on{' '}
                  <Link to="/celo-payment" className={link}>
                    the live page
                  </Link>
                  .
                </p>
              </Fold>
            </Folds>
          </Split>
        </Band>

        <ForAgents
          object="plug"
          steps={[
            { title: 'You ask', text: "The agent's number, and how the check is paid." },
            { title: 'We answer', text: `One of the three answers with its reasons, for ${price} each time, with a receipt.` },
            { title: 'You decide', text: 'Your own rule says what happens next: pay, ask a person, or stop. We never hold the money.' },
          ]}
          commands={[
            { title: 'The terms', note: 'GET, no key, a 402 in JSON', code: `curl -s ${TOOL_API}` },
            { title: 'The rail', note: 'Where it pays, what it charges', code: `curl -s ${STATUS_API}` },
            {
              title: 'A buyer in one file',
              note: 'The script this page is a port of',
              code: `cd mcp && node --env-file=.env scripts/celo-x402-buyer.mjs \\\n  --url ${TOOL_API} \\\n  --agent '${CELO.caip2}:8004/9759'`,
            },
          ]}
        >
          <p className="font-semibold text-foreground">What the wallet signs</p>
          <p>
            An EIP-3009 TransferWithAuthorization on Celo's native USDC: from your address, to the rail's payTo, for the quoted amount, valid for ten
            minutes, with a random nonce. The signing domain (name, version, chain id, token address) comes from the 402 and is checked against our chain
            registry. A signature is not a transaction: it moves nothing until the facilitator broadcasts it, and it cannot be reused.
          </p>
          <p className="font-semibold text-foreground">How the rail answers an agent (x402 v2)</p>
          <p>
            The same check is an x402 v2 call. A request without a payment returns the 402 with the terms, in the PAYMENT-REQUIRED
            header and the body, except while settlement is paused. A POST with a PAYMENT-SIGNATURE header (base64 of the x402 v2
            payment payload) and a JSON body naming the agentId returns the verdict once the facilitator settles, with the receipt
            and its settlement hash in PAYMENT-RESPONSE whenever that hash is known. If the tool fails after the payment settled, the
            answer is a 500 whose body says it settled. The older X-PAYMENT header is still accepted. A bare token id is read as
            Celo's, the same as its CAIP id: each chain's registry numbers its own agents.
          </p>
          <p>
            A payment that does not verify gets a fresh 402 that says why, and a facilitator that cannot verify it at all is a 502;
            neither charges anything. A settlement the facilitator refuses before broadcasting anything (HTTP 200 or 4xx, success
            false, no transaction named) while your authorization reads unspent on-chain is a 402 whose PAYMENT-RESPONSE says
            success false: nothing was charged. When the facilitator says it is out of settlement credits, the answer is a 503
            "celo settlement paused" instead, with no PAYMENT-RESPONSE. Its body says charged false when your authorization reads
            unspent and charged unknown when the chain cannot be read. For about 15 minutes after that, every call, paid or not,
            gets a 503 "celo settlement paused" and is not charged. Every other failed settlement is a 502 with no
            PAYMENT-RESPONSE, such as a facilitator 5xx, a 4xx that is not a verdict, a timeout, a pending settlement, a refusal
            that names a transaction or a refusal we could not check on-chain. Its body says charged false or unknown and, when the
            facilitator named one, the transaction to check on Celoscan before you pay again. If a settlement fails in any of these
            ways and the chain shows your authorization already spent, the payment went through and the call is served as settled:
            a 200, with the receipt when the hash is known.
          </p>
          {rail && (
            <p className="text-small">
              The rail pays through {rail.facilitator.replace(/^https?:\/\//, '')}, read live.
            </p>
          )}
        </ForAgents>
      </main>
      <SiteFooter call={{ title: 'Ask before every payment.', text: 'See where the check goes in your product, or tell us who your agents pay.', to: '/how-it-works', label: 'Put it in your product', second: { href: '/contact', label: 'Talk to us' } }} />
    </ThemeScope>
  )
}
