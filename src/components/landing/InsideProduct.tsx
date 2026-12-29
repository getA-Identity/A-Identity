import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion, useInView } from 'framer-motion'
import { ArrowRight, Check, Clock } from 'lucide-react'
import { DUR, EASE_ENTER, driven, useReducedMotion } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { type Answer } from '../site/Flood'
import { OwlSwitch, type OwlPose } from '../site/Owl'
import { Coin, Rail } from '../site/Rail'
import { Ring } from '../site/Ring'
import { Button } from '../ui/button'
import { DisplayHeading } from '../ui/display'

/*
 * One answer, inside whatever you make.
 *
 * The page is read by people whose product lets an agent pay: a wallet, a marketplace, a payment
 * service, a shopping agent, company spending, a tool that builds agents. They are not six
 * audiences with six stories. The dark strip in the middle is our answer and it never moves; the
 * product around it changes, and with it the first half of one sentence. Each product does
 * something different with the same answer, because that part is theirs to decide. After "Be
 * careful" the strong button in the picture is the careful one: a product should not push its own
 * customer past the warning.
 *
 * Every reason is one a check gives today (mcp/src/asp/risk.ts and mcp/src/evm-pay-check/check.ts,
 * in the plain words of check/plain.ts), and every answer is one its amount can get: a payment
 * over $1,000 never gets "OK to pay". The picture carries no caption, so it has to stay true.
 *
 * It goes round by itself while it is on screen. Pressing a product takes over, and pointing at
 * the picture holds it. The saved page and a visitor who asked for less motion get the first
 * product complete and still, and a screen reader gets all six as sentences.
 */
type Kind = { id: string; name: string; before: string; app: string; answer: Answer; reason: string; told: string; top: ReactNode; foot: ReactNode }

const SAID: Record<Answer, { words: string; lit: string }> = {
  ok: { words: 'OK to pay', lit: 'text-[#4ade9f]' },
  careful: { words: 'Be careful', lit: 'text-[#fbbf24]' },
  stop: { words: "Don't pay", lit: 'text-[#ff8f8f]' },
}

const Done = () => (
  <span className="inside-tick">
    <Check size={13} strokeWidth={3} />
  </span>
)
const Row = ({ children, on, faint }: { children: ReactNode; on?: boolean; faint?: boolean }) => <span className={cn('inside-row', on && 'inside-row-on', faint && 'opacity-45')}>{children}</span>
const Sum = ({ children }: { children: ReactNode }) => <span className="inside-sum">{children}</span>
const Press = ({ children, strong }: { children: ReactNode; strong?: boolean }) => <span className={cn('inside-press', strong && 'inside-press-on')}>{children}</span>

const KINDS: readonly Kind[] = [
  {
    id: 'wallet',
    name: 'A wallet for agents',
    before: 'Before the wallet pays,',
    app: 'Your wallet',
    answer: 'careful',
    reason: 'We do not know this receiver yet.',
    told: 'A wallet: an agent wants to pay $12.00 and the daily limit allows it. Our answer is be careful, we do not know this receiver yet. The wallet asks its owner.',
    top: (
      <>
        <span className="inside-note">Research agent wants to pay</span>
        <Sum>$12.00</Sum>
        <Row>
          <Done /> Daily limit <b>$38 left</b>
        </Row>
      </>
    ),
    foot: (
      <>
        <span className="flex gap-2">
          <Press strong>Not now</Press>
          <Press>Pay anyway</Press>
        </span>
        <span className="inside-note">Your customer decides.</span>
      </>
    ),
  },
  {
    id: 'marketplace',
    name: 'A marketplace',
    before: 'Before a buyer pays a seller,',
    app: 'Your marketplace',
    answer: 'ok',
    reason: 'It has a public ID and a strong score.',
    told: 'A marketplace: an agent picks a seller of weather data for $0.02. Our answer is OK to pay, the seller has a public ID and a strong score. The purchase goes on.',
    top: (
      <>
        <span className="inside-note">Three sellers for this job</span>
        <Row on>
          Weather by the hour <b>$0.02</b>
        </Row>
        <Row faint>
          Weather by city <b>$0.03</b>
        </Row>
        <Row faint>
          Storm alerts <b>$0.05</b>
        </Row>
      </>
    ),
    foot: (
      <>
        <Row>
          <Done /> Bought for $0.02
        </Row>
        <span className="inside-note">The data is on its way.</span>
      </>
    ),
  },
  {
    id: 'payments',
    name: 'A payment service',
    before: 'Before a payment is sent,',
    app: 'Your payment service',
    answer: 'stop',
    reason: 'This address belongs to nobody.',
    told: "A payment service: a payment of $240.00 waits in the queue. Our answer is don't pay, this address belongs to nobody. The service holds it and the others go on.",
    top: (
      <>
        <Row faint>
          14:02 <b>$3.10</b> <i>Sent</i>
        </Row>
        <Row faint>
          14:03 <b>$0.40</b> <i>Sent</i>
        </Row>
        <Row on>
          14:03 <b>$240.00</b> <i>Waiting</i>
        </Row>
      </>
    ),
    foot: (
      <>
        <Row>
          <Clock size={18} strokeWidth={2.2} /> Held. The money has not left.
        </Row>
        <Row faint>
          14:04 <b>$1.20</b> <i>Sent</i>
        </Row>
      </>
    ),
  },
  {
    id: 'shopping',
    name: 'A shopping agent',
    before: 'Before it pays a new seller,',
    app: 'Your shopping agent',
    answer: 'careful',
    reason: 'This address was never used.',
    told: 'A shopping agent: it found a report for $4.00. Our answer is be careful, this address was never used. The agent asks before it buys.',
    top: (
      <>
        <span className="inside-says inside-says-mine">Buy the market report.</span>
        <span className="inside-says">I found it for $4.00.</span>
      </>
    ),
    foot: (
      <>
        <span className="inside-says">This seller is new. Shall I go on?</span>
        <span className="flex gap-2">
          <Press strong>Look for another</Press>
          <Press>Yes</Press>
        </span>
      </>
    ),
  },
  {
    id: 'spending',
    name: 'Company spending',
    before: 'Before the company pays,',
    app: 'Your spending tool',
    answer: 'ok',
    reason: 'It proved its wallet, and its score is strong.',
    told: 'Company spending: an invoice of $950.00, to be paid in USDC to a wallet address, is inside the budget and approved. Our answer is OK to pay, the receiver proved its wallet and its score is strong. The payment goes out.',
    top: (
      <>
        <span className="inside-note">Invoice 218, to be paid in USDC</span>
        <Sum>$950.00</Sum>
        <Row>
          <Done /> Budget <b>Approved</b>
        </Row>
      </>
    ),
    foot: (
      <>
        <Press strong>Send the payment</Press>
        <span className="inside-note">You said how much. This says who.</span>
      </>
    ),
  },
  {
    id: 'builder',
    name: 'A tool that builds agents',
    before: 'Before an agent pays,',
    app: 'Your agent builder',
    answer: 'stop',
    reason: 'It asks for a copy of a dollar coin.',
    told: "A tool that builds agents: the third step pays the seller. Our answer is don't pay, it asks for a copy of a dollar coin. The step stops and the reason is in the record.",
    top: (
      <>
        <Row faint>
          <Done /> Find the best price
        </Row>
        <Row faint>
          <Done /> Write the order
        </Row>
        <Row on>
          <span className="inside-num">3</span> Pay the seller
        </Row>
      </>
    ),
    foot: (
      <>
        <Row>
          <Clock size={18} strokeWidth={2.2} /> Stopped, with the reason
        </Row>
        <Row faint>
          <span className="inside-num">4</span> Tell the team
        </Row>
      </>
    ),
  },
]

const POSES: readonly OwlPose[] = ['down', 'ok', 'careful', 'stop']
/**
 * Milliseconds: the product arrives and asks, the answer is there, the product acts on it. The hold
 * is the only still time a window gets, and it has a strip, up to three lines and a foot to read.
 */
const ASK = 1350
const ACT = 750
const HOLD = 5600
const HOLD_PRESSED = 9000

const End = ({ className }: { className?: string }) => (
  <div className={cn('inside-end', className)}>
    <Button asChild size="lg">
      <Link to="/contact?topic=integration">
        Start an integration <ArrowRight size={18} aria-hidden="true" />
      </Link>
    </Button>
    <Button asChild size="lg" variant="secondary">
      <Link to="/how-it-works">See how it works</Link>
    </Button>
  </div>
)

export default function InsideProduct() {
  const room = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const seen = useInView(room, { amount: 0.4 })
  const reduced = useReducedMotion() ?? false
  const [at, setAt] = useState(0)
  const [step, setStep] = useState<'ask' | 'answer' | 'act'>('act')
  const [held, setHeld] = useState(false)
  const [pressed, setPressed] = useState(false)
  const [shown, setShown] = useState(true)

  const go = useCallback(
    (i: number) => {
      setAt(i)
      setStep(reduced ? 'act' : 'ask')
    },
    [reduced],
  )

  useEffect(() => {
    const look = () => setShown(document.visibilityState === 'visible')
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])

  useEffect(() => {
    if (!seen || !shown) return
    if (step === 'act' && (held || reduced || driven())) return
    const next = step === 'ask' ? () => setStep('answer') : step === 'answer' ? () => setStep('act') : () => { setPressed(false); go((at + 1) % KINDS.length) }
    const id = window.setTimeout(next, step === 'ask' ? ASK : step === 'answer' ? ACT : pressed ? HOLD_PRESSED : HOLD)
    return () => window.clearTimeout(id)
  }, [at, step, seen, shown, held, pressed, reduced, go])

  // On a phone the names are one row to swipe: the one that is on stays in view, sideways only.
  useEffect(() => {
    const row = list.current
    const b = row?.children[at + 1] as HTMLElement | undefined
    if (!row || !b || row.scrollWidth <= row.clientWidth + 1) return
    row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: reduced ? 'auto' : 'smooth' })
  }, [at, reduced])

  const k = KINDS[at]
  const answered = step !== 'ask'
  const said = answered ? SAID[k.answer] : { words: 'Checking', lit: 'text-cream/85' }
  const slow = reduced ? 0 : 1

  return (
    <section aria-labelledby="inside-title" className="tone tone-violet inside relative w-full overflow-x-clip">
      <div className="frame">
        <div className="grid-12 inside-room">
          <div className="inside-words lg:col-span-5">
            <DisplayHeading id="inside-title" className="lg:max-xl:-mr-20">One answer, inside your product.</DisplayHeading>
            <p className="inside-line mt-6 text-title font-medium max-[360px]:text-sub">
              <span className="inside-turn">
                <AnimatePresence initial={false}>
                  <motion.span
                    key={k.id}
                    className="absolute left-0 top-0 whitespace-nowrap font-semibold"
                    initial={{ y: '105%' }}
                    animate={{ y: 0, transition: { duration: DUR.block * slow, ease: EASE_ENTER } }}
                    exit={{ y: '-105%', transition: { duration: 0.42 * slow, ease: EASE_ENTER } }}
                  >
                    {k.before}
                  </motion.span>
                </AnimatePresence>
              </span>
              <span className="block text-foreground/85">we check who gets the money.</span>
            </p>
            <ul ref={list} className="inside-list" style={{ ['--at' as string]: at }}>
              <li aria-hidden="true" className="inside-track">
                <span className="inside-token">
                  <Coin size={44} className="h-full w-full" />
                </span>
              </li>
              {KINDS.map((x, i) => (
                <li key={x.id}>
                  <button
                    type="button"
                    aria-pressed={i === at}
                    className="inside-pick"
                    onClick={() => {
                      setPressed(true)
                      go(i)
                    }}
                  >
                    {x.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div ref={room} aria-hidden="true" data-step={step} data-answer={k.answer} className="inside-scene lg:col-span-7" onPointerEnter={(e) => e.pointerType === 'mouse' && setHeld(true)} onPointerLeave={() => setHeld(false)}>
            <div className="inside-windows">
              <AnimatePresence initial={false}>
                <motion.div
                  key={k.id}
                  className="inside-window"
                  initial={{ y: '103%' }}
                  animate={{ y: 0, transition: { duration: 0.75 * slow, delay: 0.24 * slow, ease: EASE_ENTER } }}
                  exit={{ y: '103%', transition: { duration: 0.42 * slow, ease: [0.5, 0, 0.9, 0.6] } }}
                >
                  <span className="inside-head">
                    <span className="inside-mark" />
                    {k.app}
                  </span>
                  <span className="inside-top">{k.top}</span>
                  <span className={cn('inside-foot', step === 'act' && 'inside-foot-on')}>{k.foot}</span>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="inside-strip">
              <Ring whole tone={answered ? k.answer : 'violet'} tones={['violet', 'ok', 'careful', 'stop']} sizes="110px" className="inside-ring">
                <span key={at} className="inside-coin">
                  <Coin size={100} className="h-full w-full" />
                </span>
              </Ring>
              <span className="min-w-0">
                <span key={said.words + at} className={cn('gate-words block text-section font-semibold leading-none', said.lit)}>
                  {said.words}
                </span>
                <span className="inside-reason text-body max-[379px]:text-small">{answered ? k.reason : 'Who gets the money?'}</span>
              </span>
            </div>
            <span className="inside-owl">
              <OwlSwitch pose={answered ? k.answer : 'down'} poses={POSES} className="w-full" />
            </span>
          </div>

          <End className="max-lg:hidden" />
        </div>
        <ul className="sr-only">
          {KINDS.map((x) => (
            <li key={x.id}>{x.told}</li>
          ))}
        </ul>
      </div>
      {/* Plain rail: the window stands on it, and a token rolling there would cover its words. */}
      <Rail height={24} />
      <div className="frame pb-12 pt-8 lg:hidden">
        <End />
      </div>
    </section>
  )
}

