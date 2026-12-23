import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react'
import { Block, Shelf } from '../site/Shelf'
import { Button } from '../ui/button'
import { DisplayHeading, Lede } from '../ui/display'
import { Input } from '../ui/input'
import { SectionShell } from '../ui/section'
import { apiFetch } from '../../lib/api'
import { formatUsd, toolPath, type PaidTool, type Poster } from '../../lib/algorand/x402pay'
import { paymentIsOut, purchase, type PayStep, type Stop } from '../../lib/algorand/purchase'
import {
  batchUsd,
  bodyFor,
  BREAKDOWN,
  labelFor,
  readAgentId,
  readAgentIds,
  readAnswer,
  readDealSize,
  readPayAddress,
  readPrices,
  type Answer,
  type Decision,
  type Prices,
  type ServiceInput,
} from '../../lib/algorand/services'
import { short } from '../../lib/format'
import { cn } from '../../lib/utils'
import { REPORT_BOUGHT_EVENT, addAnswer, loadAnswers, saveBought, storeAnswers, type SavedAnswer } from './bought'
import { WalletBar } from './CheckWallet'
import { plural } from './format'
import { PayProgress, StopBox, TxLink } from './Receipt'
import ReportView from './ReportView'
import { useCheckWallet } from './walletContext'

/**
 * "Paid checks": every paid Algorand service, bought from the visitor's own wallet on this
 * page. One block on the rail per question, with the price it has today. Buy opens the one input it
 * needs, inside the block, so the block grows and the rest keep standing; Pay runs the same purchase
 * the detailed report does (lib/algorand/purchase.ts). Prices come from the rail's own status; each
 * Pay is checked against the 402 before the wallet is asked to sign.
 */

/** The last finished check in the main box: what was typed, what it resolved to, whether it was ever used. */
export type CheckedAddress = { query: string; address: string | null; neverUsed: boolean }

type PriceState = { s: 'loading' } | { s: 'ok'; prices: Prices } | { s: 'off' } | { s: 'failed' }

async function loadPrices(): Promise<PriceState> {
  try {
    const res = await apiFetch('/api/x402/algorand/status', { retries: 2, timeoutMs: 15_000 })
    if (!res.ok) return { s: 'failed' }
    const body = (await res.json().catch(() => null)) as { configured?: unknown } | null
    if (!body || typeof body !== 'object') return { s: 'failed' }
    if (body.configured === false) return { s: 'off' }
    const prices = readPrices(body)
    return prices ? { s: 'ok', prices } : { s: 'failed' }
  } catch {
    return { s: 'failed' }
  }
}

/** The paid endpoint of one tool, reached the way every other call on this page is. One send, never retried. */
const posterFor =
  (tool: PaidTool): Poster =>
  (body, headers) =>
    apiFetch(toolPath(tool), { method: 'POST', body, headers, timeoutMs: 120_000 })

type Look = { tone: 'ink' | 'card' | 'sand'; height: 'low' | 'mid' | 'tall' }
type Service = { tool: PaidTool; question: string; detail: string } & Look

/**
 * Ids that resolve live, for anyone who does not have one to hand, and all of them ours.
 * #0 is our oracle's token on Arc Mainnet, Robinhood Chain and its testnet (a bare number can also
 * name someone else's token on another chain), Celo #9759 is our agent on Celo, and 849980 is
 * Meridian on Arc testnet, ours again since 2026-11-17. Base #73232 was offered here until
 * 2026-11-18; it is a former agent still held by the retired former operating wallet, so it is no
 * longer suggested (mcp/src/chains/provenance.ts lists it as a formerAgent).
 */
const EXAMPLE_AGENT = '#0'
const EXAMPLE_AGENTS = ['#0', 'eip155:42220:8004/9759', '849980']

const SERVICES: Service[] = [
  { tool: 'verify_agent', question: 'Is this AI agent who it says it is?', detail: 'Whether its ID is real and its owner has been verified.', tone: 'card', height: 'low' },
  { tool: 'reputation_score', question: 'How has this AI agent behaved?', detail: 'A score out of 1000, based on its track record.', tone: 'ink', height: 'tall' },
  { tool: 'risk_check', question: 'Should I pay this AI agent?', detail: 'A clear yes, careful or no, with the reasons.', tone: 'sand', height: 'mid' },
  { tool: 'agent_passport', question: 'Everything about this AI agent, in one answer', detail: 'Its ID, owner check, score and a yes or no, together.', tone: 'ink', height: 'mid' },
  { tool: 'agent_batch_audit', question: 'Check a whole list of AI agents', detail: 'A verdict for each agent on your list.', tone: 'card', height: 'tall' },
]

function priceLabel(tool: PaidTool, p: Prices): string {
  if (tool === 'agent_batch_audit') return `${formatUsd(p.batch.perAgentUsd)} per agent`
  return formatUsd(p[tool])
}

export default function PaidChecks({
  boxValue,
  checked,
  reportAddress,
  onCheckFirst,
}: {
  /** The text in the main box right now. */
  boxValue: string
  checked: CheckedAddress | null
  /** The address whose detailed report card is showing above, if any. */
  reportAddress: string | null
  /** Brings the visitor back to the field at the top. */
  onCheckFirst: () => void
}) {
  const [price, setPrice] = useState<PriceState>({ s: 'loading' })
  const seq = useRef(0)

  const load = useCallback(async () => {
    const id = ++seq.current
    setPrice({ s: 'loading' })
    const next = await loadPrices()
    if (id === seq.current) setPrice(next)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const prices = price.s === 'ok' ? price.prices : null

  return (
    <SectionShell>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div>
          <DisplayHeading id="paid-checks-title" className="max-w-[20ch]">
            Paying an AI agent? <span className="inline-block">Ask more.</span>
          </DisplayHeading>
          <Lede className="mt-4">
            These checks are paid, in USDC on Algorand from your own wallet. Network fees are covered. If an answer cannot be produced, nothing is charged.
          </Lede>
        </div>
        <WalletBar />
      </div>
      {price.s === 'failed' && (
        <p role="status" className="mt-6 flex flex-wrap items-center gap-x-3 text-[17px] text-foreground/80">
          Prices could not be loaded just now.
          <Button type="button" variant="secondary" onClick={() => void load()}>
            Try again
          </Button>
        </p>
      )}
      {price.s === 'off' && (
        <p role="status" className="mt-6 text-[17px] text-foreground/80">
          Paid checks are not available right now.
        </p>
      )}
      <Shelf label="Paid checks" className="mt-12">
        {SERVICES.map((s) => (
          <ServiceRow key={s.tool} service={s} prices={prices} pricesLoading={price.s === 'loading'} boxValue={boxValue} checked={checked} reportAddress={reportAddress} />
        ))}
        {/* The sixth paid thing is bought with the answer above, because it is about that address. */}
        <Block
          tone="sand"
          height="low"
          className="max-md:min-h-0"
          above={<Price text={prices ? formatUsd(prices.pay_check) : null} loading={price.s === 'loading'} onSand />}
          title="Who pays this address?"
          text={<span className="text-ink/80">The detailed report about one address. Check the address first, then buy it with the answer.</span>}
        >
          <Button type="button" className={QUIET.sand} onClick={onCheckFirst}>
            Check an address
          </Button>
        </Block>
      </Shelf>
    </SectionShell>
  )
}

/** The second button of a block, in the block's own colours: violet is kept for the one that pays. */
const QUIET = {
  ink: 'bg-white/12 text-cream hover:bg-white/20',
  card: 'bg-foreground/[0.07] text-foreground hover:bg-foreground/[0.12]',
  sand: 'bg-ink/10 text-ink hover:bg-ink/15',
} as const

/** The sand block stays pale in the dark theme, so its words are ink there too. */
function Price({ text, loading, onSand }: { text: string | null; loading: boolean; onSand?: boolean }) {
  if (text) {
    const [sum, ...unit] = text.split(' ')
    return (
      <span className={cn('block text-[clamp(2rem,1.6rem+1.2vw,2.75rem)] font-semibold leading-none tracking-[-0.04em] tabular-nums', onSand && 'text-ink')}>
        {sum}
        {unit.length > 0 && <span className="ml-2 text-[17px] font-medium tracking-normal">{unit.join(' ')}</span>}
      </span>
    )
  }
  return loading ? (
    <span aria-label="Reading the price" className={cn('block h-9 w-20 animate-pulse rounded-lg bg-current opacity-20 motion-reduce:animate-none', onSand && 'text-ink')} />
  ) : (
    <span className={cn('block text-[17px]', onSand && 'text-ink')}>No price right now</span>
  )
}

// ---- one block ----

type RowPay = { s: 'idle' } | PayStep | { s: 'stopped'; stop: Stop }

const fieldHint = 'mt-2 text-[15px] leading-snug'
const hintText = (problem: string | null, fallback: string) => (
  <p className={cn(fieldHint, problem ? 'font-medium text-danger' : 'text-foreground/75')}>{problem ?? fallback}</p>
)
const inputProps = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const

function ServiceRow({
  service,
  prices,
  pricesLoading,
  boxValue,
  checked,
  reportAddress,
}: {
  service: Service
  prices: Prices | null
  pricesLoading: boolean
  boxValue: string
  checked: CheckedAddress | null
  reportAddress: string | null
}) {
  const { tool } = service
  const w = useCheckWallet()
  const [open, setOpen] = useState(false)
  const [agentId, setAgentId] = useState('')
  const [deal, setDeal] = useState('')
  const [ids, setIds] = useState('')
  const [address, setAddress] = useState('')
  const [pay, setPay] = useState<RowPay>({ s: 'idle' })
  const [answers, setAnswers] = useState<SavedAnswer[]>([])
  /** The body of a payment that is out or went through without an answer: not offered again here. */
  const [locked, setLocked] = useState<string | null>(null)
  const answersRef = useRef<SavedAnswer[]>([])
  /** Which attempt is current: a wallet that answers after a cancel is ignored. */
  const attempt = useRef(0)
  const release = useRef<(() => void) | null>(null)

  // Answers bought earlier in this tab. Read after the first render, which must match the prerender.
  useEffect(() => {
    const saved = loadAnswers(tool)
    answersRef.current = saved
    setAnswers(saved)
    if (saved.length) setOpen(true)
  }, [tool])

  // Leaving while the payment is out makes its answer unreadable; the browser asks first.
  useEffect(() => {
    if (pay.s !== 'confirming') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [pay.s])

  // Leaving the page before the payment is sent drops any signature that arrives later.
  useEffect(
    () => () => {
      attempt.current += 1
      release.current?.()
    },
    [],
  )

  // What this row would be sent, and what is wrong with it if it cannot be sent yet.
  let input: ServiceInput | null = null
  let problem: string | null = null
  let dealProblem: string | null = null
  let batchCount = 0
  const box = boxValue.trim()
  switch (tool) {
    case 'pay_check': {
      const raw = box || address
      const p = readPayAddress(raw)
      if (!p.ok) problem = p.problem
      else {
        const same = checked !== null && checked.query === raw
        if (same && checked.neverUsed) problem = 'This address has never been used, so the report would be empty.'
        else input = { tool, address: same && checked.address ? checked.address : p.value }
      }
      break
    }
    case 'agent_batch_audit': {
      const r = readAgentIds(ids, prices?.batch.maxAgents ?? 50)
      batchCount = r.ids.length
      if (r.problem) problem = r.problem
      else if (r.ids.length) input = { tool, agentIds: r.ids }
      break
    }
    case 'risk_check': {
      const a = readAgentId(agentId)
      const d = readDealSize(deal)
      if (!a.ok) problem = a.problem
      if (!d.ok) dealProblem = d.problem
      if (a.ok && d.ok) input = { tool, agentId: a.value, amountUsd: d.value }
      break
    }
    default: {
      const a = readAgentId(agentId)
      if (a.ok) input = { tool, agentId: a.value }
      else problem = a.problem
    }
  }
  const expectedUsd = !prices ? null : tool === 'agent_batch_audit' ? (batchCount > 0 ? batchUsd(prices.batch.perAgentUsd, batchCount) : null) : prices[tool]
  const body = input ? bodyFor(input) : null
  const busyHere = pay.s !== 'idle' && pay.s !== 'stopped'
  const isLocked = body !== null && body === locked
  const canPay = input !== null && expectedUsd !== null && !busyHere && !w.paying && !isLocked
  const priceText = expectedUsd !== null ? formatUsd(expectedUsd) : null

  const run = async () => {
    if (!input || expectedUsd === null || busyHere || w.paying || isLocked) return
    const sent = bodyFor(input)
    const label = labelFor(input)
    const mine = ++attempt.current
    const alive = () => mine === attempt.current
    const done = w.holdPayment()
    release.current = done
    try {
      const end = await purchase<Answer>({
        post: posterFor(tool),
        body: sent,
        expectedUsd,
        what: 'this check',
        read: (json) => readAnswer(tool, json),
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
        if (paymentIsOut(end.stop)) setLocked(sent)
        // The signed payment left the page: the balance may have moved.
        if (end.stop.kind === 'pending' || end.stop.kind === 'unknown' || end.stop.kind === 'paid_unreadable') w.refreshBalance()
        return
      }
      const saved: SavedAnswer = { tool, label, body: sent, raw: end.raw, tx: end.tx, amountUsd: end.amountUsd, at: new Date().toISOString() }
      const next = addAnswer(saved, answersRef.current)
      answersRef.current = next
      storeAnswers(tool, next)
      setAnswers(next)
      if (end.answer.tool === 'pay_check') {
        // Kept where the report card above looks for it too, and that card is told.
        const key = end.answer.report.address ?? (input.tool === 'pay_check' ? input.address : '')
        if (key) {
          saveBought(key, { report: end.answer.report, tx: end.tx, amountUsd: end.amountUsd })
          window.dispatchEvent(new CustomEvent(REPORT_BOUGHT_EVENT, { detail: { address: key } }))
        }
      }
      setPay({ s: 'idle' })
      setAgentId('')
      setDeal('')
      setIds('')
      setAddress('')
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

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void run()
  }

  const id = `paid-${tool}`
  const tone = open ? 'card' : service.tone

  return (
    <Block
      tone={tone}
      height={service.height}
      className="max-md:min-h-0"
      above={<Price text={prices ? priceLabel(tool, prices) : null} loading={pricesLoading} onSand={tone === 'sand'} />}
      title={service.question}
      text={service.detail}
    >
      <Button
        type="button"
        className={QUIET[tone]}
        aria-expanded={open}
        aria-controls={`${id}-body`}
        aria-label={`${open ? 'Close' : 'Buy'}: ${service.question}`}
        disabled={open ? busyHere : !prices}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? 'Close' : 'Buy'}
      </Button>

      {open && (
        <div id={`${id}-body`} className="mt-6 border-t border-foreground/15 pt-6">
          <form onSubmit={onSubmit}>
            {tool === 'pay_check' &&
              (box ? (
                <p className="break-words text-[15px] leading-relaxed text-foreground/80 [overflow-wrap:anywhere]">
                  About <span className="font-mono font-semibold text-foreground" title={box}>{/^[A-Z2-7]{58}$/.test(box) ? short(box, 4) : box}</span>, from the box above.
                  {problem && <span className="mt-1 block font-semibold text-danger">{problem}</span>}
                </p>
              ) : (
                <>
                  <label htmlFor={`${id}-address`} className="block text-[15px] font-medium text-foreground">
                    Algorand address or service link
                  </label>
                  <Input id={`${id}-address`} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address or service link" maxLength={512} className="mt-2 h-12 font-mono text-base" {...inputProps} />
                  {hintText(problem, 'Paste the address you are about to pay.')}
                </>
              ))}

            {(tool === 'verify_agent' || tool === 'reputation_score' || tool === 'risk_check' || tool === 'agent_passport') && (
              <>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor={`${id}-agent`} className="block text-[15px] font-medium text-foreground">
                    The agent&apos;s ID
                  </label>
                  <button type="button" onClick={() => setAgentId(EXAMPLE_AGENT)} className="-my-2 inline-flex min-h-11 shrink-0 items-center text-[15px] font-medium text-accent underline underline-offset-4 hover:no-underline dark:text-[#b79cff]">
                    Try an example
                  </button>
                </div>
                <Input id={`${id}-agent`} value={agentId} onChange={(e) => setAgentId(e.target.value)} placeholder="#0" maxLength={200} className="mt-2 h-12 font-mono text-base" {...inputProps} />
                {hintText(problem, "You will find it on the agent's page. It looks like #0.")}
              </>
            )}

            {tool === 'risk_check' && (
              <div className="mt-3">
                <label htmlFor={`${id}-deal`} className="block text-[15px] font-medium text-foreground">
                  How much are you about to pay it, in dollars? <span className="font-normal text-foreground/75">(optional)</span>
                </label>
                <Input id={`${id}-deal`} value={deal} onChange={(e) => setDeal(e.target.value)} placeholder="25" inputMode="decimal" maxLength={16} className="mt-2 h-12 font-mono text-base" {...inputProps} />
                {hintText(dealProblem, 'Bigger payments get a stricter answer.')}
              </div>
            )}

            {tool === 'agent_batch_audit' && (
              <>
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor={`${id}-ids`} className="block text-[15px] font-medium text-foreground">
                    The agents&apos; IDs
                  </label>
                  <button type="button" onClick={() => setIds(EXAMPLE_AGENTS.join('\n'))} className="-my-2 inline-flex min-h-11 shrink-0 items-center text-[15px] font-medium text-accent underline underline-offset-4 hover:no-underline dark:text-[#b79cff]">
                    Try an example
                  </button>
                </div>
                <textarea
                  id={`${id}-ids`}
                  value={ids}
                  onChange={(e) => setIds(e.target.value)}
                  placeholder={'#0\n#1'}
                  rows={4}
                  className="mt-2 flex w-full resize-y rounded-2xl border border-foreground/25 bg-background px-3.5 py-2.5 font-mono text-base text-foreground placeholder:text-foreground/60 focus:outline-hidden focus:ring-2 focus:ring-ring"
                  {...inputProps}
                />
                {hintText(problem, `One per line, or separated by commas. Up to ${prices?.batch.maxAgents ?? 50}.`)}
                {prices && batchCount > 0 && !problem && (
                  <p className="mt-2 text-[15px] font-medium tabular-nums text-foreground/85">
                    {plural(batchCount, 'agent', 'agents')} at {formatUsd(prices.batch.perAgentUsd)} each: {formatUsd(batchUsd(prices.batch.perAgentUsd, batchCount))}
                  </p>
                )}
              </>
            )}

            {!isLocked && !(pay.s === 'checking' || pay.s === 'signing' || pay.s === 'confirming') && (
              <Button type="submit" className="mt-5 w-full" disabled={!canPay}>
                {(pay.s === 'quoting' || pay.s === 'wallet') && <Loader2 size={16} className="animate-spin motion-reduce:animate-none" />}
                {priceText ? `Pay ${priceText}` : 'Pay'}
              </Button>
            )}
          </form>

          {(pay.s === 'checking' || pay.s === 'signing' || pay.s === 'confirming') && (
            <PayProgress step={pay} price={priceText ?? ''} onCancel={cancelSigning} className="mt-4" />
          )}

          {pay.s === 'stopped' && (
            <StopBox stop={pay.stop} noun={tool === 'pay_check' ? 'report' : 'answer'} className="mt-4">
              {pay.stop.kind === 'paid_unreadable' && pay.stop.raw !== undefined && pay.stop.raw !== null && (
                <div className="mt-2">
                  <RawToggle raw={pay.stop.raw} />
                </div>
              )}
            </StopBox>
          )}

          {answers.length > 0 && (
            <div className="mt-4 space-y-3">
              {answers.map((a) => (
                <AnswerCard key={a.tx} saved={a} reportAbove={reportAddress} />
              ))}
            </div>
          )}
        </div>
      )}
    </Block>
  )
}

// ---- the answers ----

function RawToggle({ raw }: { raw: unknown }) {
  const [shown, setShown] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-expanded={shown}
        className="inline-flex min-h-11 items-center text-[15px] font-medium text-foreground/80 underline underline-offset-4 hover:text-foreground"
      >
        {shown ? 'Hide raw answer' : 'Show raw answer'}
      </button>
      {shown && (
        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-2xl bg-ink p-4 font-mono text-[13px] leading-relaxed text-cream/90">
          {JSON.stringify(raw, null, 2)}
        </pre>
      )}
    </>
  )
}

function PaidLine({ saved }: { saved: SavedAnswer }) {
  return (
    <p className="flex flex-wrap items-center gap-x-1.5">
      <CheckCircle2 size={15} className="shrink-0 text-ok" aria-hidden="true" />
      Paid {formatUsd(saved.amountUsd)}. Receipt: <TxLink tx={saved.tx} />
    </p>
  )
}

function AnswerCard({ saved, reportAbove }: { saved: SavedAnswer; reportAbove: string | null }) {
  const answer = readAnswer(saved.tool, saved.raw)

  if (answer?.tool === 'pay_check') {
    const addr = answer.report.address
    if (addr && addr === reportAbove) {
      return (
        <div className="rounded-[20px] bg-background px-5 py-4 text-[15px] text-foreground/80">
          <p>Your report for this address is shown above, under the check.</p>
          <div className="mt-1.5">
            <PaidLine saved={saved} />
          </div>
          <div className="mt-2">
            <RawToggle raw={saved.raw} />
          </div>
        </div>
      )
    }
    return (
      <div>
        <ReportView bought={{ report: answer.report, tx: saved.tx, amountUsd: saved.amountUsd }} className="mt-0" />
        <div className="mt-2 px-1">
          <RawToggle raw={saved.raw} />
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-[20px] bg-background">
      <div className="px-5 pb-2 pt-5">
        <p className="break-words text-[15px] text-foreground/75 [overflow-wrap:anywhere]">
          Answer for <span className="font-mono text-foreground">{saved.label}</span>
        </p>
        {answer ? <AnswerBody answer={answer} /> : <p className="mt-2 text-[15px] text-foreground/80">This answer could not be shown here. The raw answer is below.</p>}
      </div>
      <div className="px-5 pb-3 pt-2 text-[15px] text-foreground/80">
        <PaidLine saved={saved} />
        <div className="mt-2">
          <RawToggle raw={saved.raw} />
        </div>
      </div>
    </div>
  )
}

const DECISION: Record<Decision, { text: string; plain: string; Icon: typeof Info }> = {
  ALLOW: { text: 'text-ok', plain: 'Looks right', Icon: CheckCircle2 },
  WARN: { text: 'text-warn', plain: 'Be careful', Icon: AlertTriangle },
  DENY: { text: 'text-danger', plain: "Don't pay", Icon: XCircle },
}

/** The words first; the code the agents match on stands small beside them. */
function Verdict({ d }: { d: Decision }) {
  const look = DECISION[d]
  return (
    <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
      <span className={cn('text-[clamp(1.75rem,1.4rem+1.2vw,2.25rem)] font-semibold leading-tight tracking-[-0.03em]', look.text)}>{look.plain}</span>
      <code className="font-mono text-[13px] text-foreground/75">{d}</code>
    </p>
  )
}

function Reasons({ reasons, d }: { reasons: string[]; d: Decision }) {
  if (reasons.length === 0) return d === 'ALLOW' ? <p className="mt-3 text-[15px] text-foreground/80">No warning signs found.</p> : null
  const look = DECISION[d]
  const Icon = d === 'ALLOW' ? Info : look.Icon
  return (
    <ul className="mt-3 divide-y divide-foreground/15">
      {reasons.map((r, i) => (
        <li key={i} className="flex gap-3 py-2.5 text-[15px] leading-snug text-foreground/90">
          <Icon size={18} className={cn('mt-px shrink-0', d === 'ALLOW' ? 'text-foreground/70' : look.text)} aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{r}</span>
        </li>
      ))}
    </ul>
  )
}

function Chips({ items }: { items: { text: string; tone?: string }[] }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {items.map((c) => (
        <li key={c.text} className={cn('rounded-full bg-foreground/[0.07] px-3 py-1 text-sm font-medium text-foreground/85', c.tone)}>
          {c.text}
        </li>
      ))}
    </ul>
  )
}

const kyaTone = (s: string) => (s === 'verified' ? 'text-ok' : s === 'revoked' ? 'text-danger' : undefined)
const kyaWord = (s: string) => s.replace(/_/g, ' ')

function Score({ score }: { score: number }) {
  return (
    <>
      <p className="mt-2 flex items-baseline gap-1.5">
        <span className="text-[2.75rem] font-semibold leading-none tracking-[-0.04em] tabular-nums text-foreground">
          {score}
        </span>
        <span className="text-[15px] text-foreground/75">out of 1000</span>
      </p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-foreground/[0.12]" aria-hidden="true">
        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, score / 10))}%` }} />
      </div>
    </>
  )
}

function AnswerBody({ answer }: { answer: Exclude<Answer, { tool: 'pay_check' }> }) {
  switch (answer.tool) {
    case 'verify_agent': {
      const { verified, kyaStatus, revoked } = answer.a
      const Icon = verified ? CheckCircle2 : XCircle
      return (
        <>
          <p className={cn('mt-2 flex items-center gap-2 text-[clamp(1.75rem,1.4rem+1.2vw,2.25rem)] font-semibold leading-tight tracking-[-0.03em]', verified ? 'text-ok' : 'text-danger')}>
            <Icon size={26} className="shrink-0" aria-hidden="true" />
            {verified ? 'Verified' : 'Not verified'}
          </p>
          <p className="mt-1.5 text-[15px] text-foreground/80">
            {verified ? 'Its on-chain identity (ERC-8004) was found.' : 'No on-chain identity (ERC-8004) was found for it.'}
          </p>
          <Chips
            items={[
              { text: `KYA (Know Your Agent): ${kyaWord(kyaStatus)}`, tone: kyaTone(kyaStatus) },
              ...(revoked ? [{ text: 'Its KYA was revoked', tone: 'text-danger' }] : []),
            ]}
          />
        </>
      )
    }
    case 'reputation_score': {
      const { score, breakdown, name } = answer.a
      const parts = breakdown.map((b) => `${BREAKDOWN.find((x) => x.key === b.key)?.label ?? b.key} ${b.value}`)
      return (
        <>
          {name && <p className="mt-1 text-[17px] font-semibold text-foreground">{name}</p>}
          <Score score={score} />
          {parts.length > 0 && <p className="mt-3 text-[15px] leading-snug text-foreground/80">From {parts.join(', ')}.</p>}
        </>
      )
    }
    case 'risk_check': {
      const { decision, reasons, amountUsd } = answer.a
      return (
        <>
          <Verdict d={decision} />
          {amountUsd !== null && <p className="mt-2 text-[15px] text-foreground/75">For a {formatUsd(amountUsd)} deal.</p>}
          <Reasons reasons={reasons} d={decision} />
        </>
      )
    }
    case 'agent_passport': {
      const { decision, reasons, score, kyaStatus, verified, name } = answer.a
      return (
        <>
          {name && <p className="mt-1 text-[17px] font-semibold text-foreground">{name}</p>}
          <Verdict d={decision} />
          <Chips
            items={[
              ...(score !== null ? [{ text: `Score ${score} out of 1000` }] : []),
              ...(kyaStatus ? [{ text: `KYA: ${kyaWord(kyaStatus)}`, tone: kyaTone(kyaStatus) }] : []),
              { text: verified ? 'Identity: found on-chain' : 'Identity: not found', tone: verified ? 'text-ok' : 'text-danger' },
            ]}
          />
          <Reasons reasons={reasons} d={decision} />
        </>
      )
    }
    case 'agent_batch_audit': {
      const { summary, results } = answer.a
      return (
        <>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {(['ALLOW', 'WARN', 'DENY'] as Decision[]).map((d) => (
              <div key={d} className="rounded-2xl bg-card px-3 py-3">
                <p className={cn('text-[1.75rem] font-semibold leading-none tabular-nums', DECISION[d].text)}>{summary[d]}</p>
                <p className="mt-1.5 text-[13px] leading-tight text-foreground/80">{DECISION[d].plain}</p>
              </div>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-foreground/15">
            {results.map((r) => (
              <li key={r.agentId} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 truncate font-mono text-foreground/85" title={r.agentId}>
                  {r.agentId}
                </span>
                <span className={cn('shrink-0 font-medium', DECISION[r.decision].text)}>{DECISION[r.decision].plain}</span>
              </li>
            ))}
          </ul>
        </>
      )
    }
  }
}
