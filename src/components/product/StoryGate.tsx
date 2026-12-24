import { useEffect, useRef, useState } from 'react'
import { nth } from '../site/Band'
import { type GateState } from '../site/Gate'
import { useOnStage } from '../site/useOnStage'
import { DisplayHeading } from '../ui/display'
import { driven, useReducedMotion } from '../../lib/motion'
import { cn } from '../../lib/utils'
import GateFloor from './GateFloor'
import { type Story } from './stories'

/**
 * The story of the page, played at the gate.
 *
 * Three beats: what the agent wants, what is looked at, how it ends. While the scene is in view
 * it plays by itself, rests on its ending for five seconds and starts again. A beat that is
 * pressed stays, until the visitor leaves the floor and comes back. The beats are printed in full
 * from the start, so nobody has to press or wait to read them. For a visitor who asked for less
 * motion nothing plays by itself: the scene stands on its ending.
 */
const LOOK_AT = 1400
const ANSWER_AT = 3800
const REST = 5000

export default function StoryGate({ story }: { story: Story }) {
  const [at, setAt] = useState(0)
  /** True from a press until the floor is out of view: the scene waits, and the ending is said aloud. */
  const [held, setHeld] = useState(false)
  const list = useRef<HTMLOListElement>(null)
  const seen = useOnStage(list, 0.4)
  const reduced = useReducedMotion() ?? false

  useEffect(() => {
    if (!seen) setHeld(false)
  }, [seen])
  useEffect(() => {
    if (reduced) setAt(2)
  }, [reduced])
  useEffect(() => {
    if (!seen || held || reduced || driven()) return
    let timers: number[] = []
    const play = () => {
      setAt(0)
      timers = [window.setTimeout(() => setAt(1), LOOK_AT), window.setTimeout(() => setAt(2), ANSWER_AT), window.setTimeout(play, ANSWER_AT + REST)]
    }
    play()
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [seen, held, reduced])

  const state: GateState = at === 0 ? 'idle' : at === 1 ? 'looking' : story.end.state
  return (
    <GateFloor
      tone="ink"
      state={state}
      words={at === 0 ? story.asks : at === 2 ? story.end.words : undefined}
      head={
        <>
          <DisplayHeading>Watch it happen.</DisplayHeading>
          <p className="mt-4 text-body text-foreground/80">Example, made-up data.</p>
        </>
      }
    >
      <ol ref={list} className="grid gap-3">
        {story.beats.map((b, i) => (
          <li key={b.title} className="rise" style={nth(i)}>
            <button
              type="button"
              aria-pressed={at === i}
              onClick={() => {
                setHeld(true)
                setAt(i)
              }}
              className={cn('story-beat w-full rounded-card px-6 py-4 text-left focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:px-8 sm:py-5', at === i ? 'lit' : 'story-beat-off')}
            >
              <span className="block text-sub font-semibold">{b.title}</span>
              <span className="mt-1 block text-body text-current/85">{b.text}</span>
            </button>
          </li>
        ))}
      </ol>
      <p role="status" className="sr-only">
        {held && at === 2 ? `${story.end.words}. ${story.beats[2].text}` : ''}
      </p>
    </GateFloor>
  )
}
