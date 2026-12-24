import { type ReactNode } from 'react'
import { Band, type Tone } from '../site/Band'
import { Flood, type Answer } from '../site/Flood'
import { Gate, type GateState } from '../site/Gate'
import { Rail } from '../site/Rail'
import { cn } from '../../lib/utils'
import '../../styles/product.css'

/**
 * A floor with the gate on it: what can be pressed on columns 1 to 7, the gate on columns 8 to
 * 12, and under both the rail that ends the floor.
 *
 * The token rolls in from the left edge of the window, under the things to press and never
 * through them, and the colour of the answer fills the whole floor. On a phone the gate comes before the things to press, on a
 * length of rail of its own, so a press and its answer are on screen together.
 */
export default function GateFloor({
  tone,
  head,
  children,
  state,
  words,
  id,
}: {
  tone: Extract<Tone, 'ink' | 'lilac'>
  head: ReactNode
  children: ReactNode
  state: GateState
  words?: string
  id?: string
}) {
  const answer: Answer | null = state === 'ok' || state === 'careful' || state === 'stop' ? state : null
  return (
    <Band id={id} tone={tone} stand className={cn('gate-floor z-[1]', tone === 'ink' && 'gate-floor-night')} innerClassName="static">
      <Flood answer={answer} at={{ x: '84%', y: '84%' }} />
      <div className="grid-12 relative z-[2] !gap-y-0 lg:grid-rows-[auto_1fr]">
        <div className="lg:col-span-7">{head}</div>
        <div className="relative z-[2] mt-8 flex justify-center lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:justify-end lg:self-end">
          <Gate state={state} words={words} eager={false} />
        </div>
        <Rail height={22} className="rail-bleed lg:hidden" />
        <div className="relative z-[3] pb-[var(--band)] pt-10 lg:col-span-7 lg:row-start-2 lg:pb-[128px]">{children}</div>
      </div>
      <Rail height={24} className="rail-bleed relative z-[1] max-lg:hidden" />
    </Band>
  )
}
