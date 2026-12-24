import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Clock } from 'lucide-react'
import { driven, useReducedMotion } from '../../lib/motion'
import { cn } from '../../lib/utils'
import { nth } from '../site/Band'
import { type OwlPose } from '../site/Owl'
import { Coin } from '../site/Rail'
import { type RingTone } from '../site/Ring'
import { useOnStage } from '../site/useOnStage'
import { GateBlock } from './GateBlock'

/**
 * Where the question goes: four blocks on one rail, and one payment that runs through them.
 *
 * Every block holds its own copy of the token, and all copies make the same movement, each
 * shifted by the blocks before it. A block shows only what is inside its own edges, so the eye
 * sees one token that leaves the first block, rolls through the company's own limits, stops
 * under the owl and goes out. It works the same when the blocks stand in two rows or in one
 * column. The saved page, a program and a visitor who asked for less motion see it at rest.
 */
type Beat = 'rest' | 'to-limits' | 'within' | 'to-us' | 'looking' | 'ok' | 'out' | 'paid' | 'back'

/** What happens, and for how long before the next thing. */
const ROUND: readonly { beat: Beat; ms: number }[] = [
  { beat: 'rest', ms: 1500 },
  { beat: 'to-limits', ms: 1250 },
  { beat: 'within', ms: 900 },
  { beat: 'to-us', ms: 1200 },
  { beat: 'looking', ms: 1000 },
  { beat: 'ok', ms: 1700 },
  // As long as the token needs to be gone (how.css): "Paid" stands only once the money has left.
  { beat: 'out', ms: 1700 },
  { beat: 'paid', ms: 2050 },
  { beat: 'back', ms: 80 },
]
const LIMITS: readonly RingTone[] = ['ink', 'ok']
const OURS: readonly RingTone[] = ['violet', 'ok']
const POSES: readonly OwlPose[] = ['neutral', 'down', 'ok']

function Slip({ top, foot, tone }: { top: string; foot: ReactNode; tone?: string }) {
  return (
    <span className="slip relay-slip">
      <span className="slip-small">{top}</span>
      <span className="slip-sum">$12.00</span>
      <span className={cn('slip-small flex items-center gap-1', tone)}>{foot}</span>
    </span>
  )
}

export default function PlaceRelay() {
  const list = useRef<HTMLOListElement>(null)
  const seen = useOnStage(list, 0.35)
  const reduced = useReducedMotion() ?? false
  const [at, setAt] = useState(0)
  const [live, setLive] = useState(false)

  useEffect(() => {
    setLive(seen && !reduced && !driven())
  }, [seen, reduced])

  useEffect(() => {
    if (!live) return
    const id = window.setTimeout(() => setAt((n) => (n + 1) % ROUND.length), ROUND[at].ms)
    return () => window.clearTimeout(id)
  }, [live, at])

  const { beat } = ROUND[at]
  const within = at >= 2 && at <= 7
  const answered = at >= 5 && at <= 7
  const paid = beat === 'paid'
  const says = answered ? 'OK to pay' : beat === 'looking' ? 'Checking' : 'Who?'

  const token = (
    <span className="relay-token">
      <Coin className="h-full w-full" />
    </span>
  )
  const inWindow = (
    <span className="relay-token relay-token-window">
      <Coin className="h-full w-full" />
    </span>
  )

  return (
    <ol ref={list} className="shelf relay sm:grid-cols-2 lg:grid-cols-4" data-beat={beat}>
      <li>
        <div className="place rise bg-card text-card-foreground" style={nth(0)}>
          <h3 className="text-title font-semibold [text-wrap:balance]">An agent wants to pay.</h3>
          <p className="mt-3 text-body leading-snug text-card-foreground/80">It has a receiver and an amount.</p>
          <span aria-hidden="true" className="place-pic">
            <Slip top="An agent pays" foot="for research data" />
            {token}
          </span>
        </div>
      </li>
      <li>
        <div className="place rise bg-card text-card-foreground" style={nth(1)}>
          <h3 className="text-title font-semibold [text-wrap:balance]">Your limits.</h3>
          <p className="mt-3 text-body leading-snug text-card-foreground/80">How much, how often, who approves. Nothing changes.</p>
          <span aria-hidden="true" className="place-pic">
            {token}
            <GateBlock light ring={within ? 'ok' : 'ink'} rings={LIMITS} words={<span className={cn('gate-words gate-say', within ? 'text-[#046b4c]' : 'text-ink')} key={String(within)}>{within ? 'Within limits' : 'How much?'}</span>} className="place-gate">
              {inWindow}
            </GateBlock>
          </span>
        </div>
      </li>
      <li>
        <div className="place rise tone tone-violet" style={nth(2)}>
          <h3 className="text-title font-semibold [text-wrap:balance]">Our answer.</h3>
          <p className="mt-3 text-body leading-snug text-foreground/85">Who gets the money, with the reason.</p>
          <span aria-hidden="true" className="place-pic">
            {token}
            <GateBlock
              ring={answered ? 'ok' : 'violet'}
              rings={OURS}
              pose={answered ? 'ok' : beat === 'looking' ? 'down' : 'neutral'}
              poses={POSES}
              words={<span key={says} className={cn('gate-words gate-say', answered ? 'text-[#4ade9f]' : 'text-cream/90')}>{says}</span>}
              className="place-gate"
            >
              {inWindow}
            </GateBlock>
          </span>
        </div>
      </li>
      <li>
        <div className="place rise bg-card text-card-foreground" style={nth(3)}>
          <h3 className="text-title font-semibold [text-wrap:balance]">It goes out, or it waits.</h3>
          <p className="mt-3 text-body leading-snug text-card-foreground/80">Your rule decides. The money leaves from your own wallet.</p>
          <span aria-hidden="true" className="place-pic">
            <Slip
              top="Research data"
              tone={paid ? 'text-[#046b4c] font-medium' : undefined}
              foot={
                <span key={String(paid)} className="gate-words inline-flex items-center gap-1">
                  {paid ? <Check size={13} strokeWidth={3} /> : <Clock size={13} />}
                  {paid ? 'Paid' : 'Waiting'}
                </span>
              }
            />
            {token}
          </span>
        </div>
      </li>
    </ol>
  )
}
