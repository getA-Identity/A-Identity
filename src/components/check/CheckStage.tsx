import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import { type Answer } from '../site/Flood'
import { Gate, type GateState } from '../site/Gate'
import PageStage from '../site/PageStage'
import '../../styles/check.css'

/**
 * The first screen of every check page: the same room with the same gate.
 *
 * On the left the question, one sentence, the field and the row of networks; on the right the
 * gate, on the rail that runs under both. It is the stage of every other page (PageStage) and
 * nothing is added to its height, so when you go from one network to the next the gate stays
 * where it is and only the words change. When there is an answer its colour fills the stage.
 * Anything that is not an answer (nothing found, could not read) has no colour.
 */
const COLOUR: Partial<Record<GateState, Answer>> = { ok: 'ok', careful: 'careful', stop: 'stop' }

export default function CheckStage({
  title,
  lede,
  children,
  gate,
  words,
  stageRef,
}: {
  title: ReactNode
  lede: ReactNode
  /** The field and the row of networks. */
  children: ReactNode
  gate: GateState
  /** What is written on the gate. Leave it out for the plain words of the state. */
  words?: string
  stageRef?: Ref<HTMLDivElement>
}) {
  const room = useRef<HTMLDivElement>(null)

  // In a low window (a laptop at 200 percent zoom) the feedback button would lie over the end of
  // the field, on the one button of the page. There the stage keeps that corner for itself.
  useEffect(() => {
    const low = window.matchMedia('(max-height: 560px)')
    const say = () => {
      room.current?.toggleAttribute('data-keeps-corner', low.matches)
      window.dispatchEvent(new Event('resize'))
    }
    say()
    low.addEventListener('change', say)
    return () => low.removeEventListener('change', say)
  }, [])

  return (
    <div ref={stageRef}>
      <div ref={room} className="check-room">
        <PageStage tone="lilac" title={title} lede={lede} coin={false} answer={COLOUR[gate] ?? null} prop={{ node: <Gate state={gate} words={words} /> }}>
          {children}
        </PageStage>
      </div>
    </div>
  )
}
