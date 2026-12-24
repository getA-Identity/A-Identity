import { useCallback, useEffect, useRef, useState } from 'react'
import { useInView, useReducedMotion } from 'framer-motion'
import { Play, RotateCcw } from 'lucide-react'
import { nth } from '../site/Band'
import { type GateState } from '../site/Gate'
import { Button } from '../ui/button'
import { DisplayHeading } from '../ui/display'
import { driven } from '../../lib/motion'
import { cn } from '../../lib/utils'
import GateFloor from './GateFloor'
import { type Story } from './stories'

/**
 * The story of the page, played at the gate.
 *
 * Three beats: what the agent wants, what is looked at, how it ends. The scene plays once when
 * the visitor reaches it and then rests on its ending; "Play" runs it again and each beat can be
 * pressed on its own. The beats are printed in full from the start, so nobody has to press or
 * wait to read them. For a visitor who asked for less motion nothing plays by itself.
 */
const LOOK_AT = 1100
const ANSWER_AT = 3300

export default function StoryGate({ story }: { story: Story }) {
  const [at, setAt] = useState(0)
  /** False until somebody pressed something: the status line stays quiet for the first run. */
  const [asked, setAsked] = useState(false)
  const [ended, setEnded] = useState(false)
  const timers = useRef<number[]>([])
  const list = useRef<HTMLOListElement>(null)
  const seen = useInView(list, { once: true, amount: 0.5 })
  const reduced = useReducedMotion() ?? false

  const stop = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t))
    timers.current = []
  }, [])
  const go = useCallback((i: number) => {
    setAt(i)
    if (i === 2) setEnded(true)
  }, [])
  const play = useCallback(() => {
    stop()
    go(0)
    timers.current = [window.setTimeout(() => go(1), LOOK_AT), window.setTimeout(() => go(2), ANSWER_AT)]
  }, [go, stop])

  useEffect(() => stop, [stop])
  useEffect(() => {
    if (seen && !reduced && !driven()) play()
  }, [seen, reduced, play])

  const state: GateState = at === 0 ? 'idle' : at === 1 ? 'looking' : story.end.state
  return (
    <GateFloor
      tone="ink"
      state={state}
      words={at === 2 ? story.end.words : undefined}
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
                stop()
                setAsked(true)
                go(i)
              }}
              className={cn('story-beat w-full rounded-card px-6 py-4 text-left focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:px-8 sm:py-5', at === i ? 'lit' : 'story-beat-off')}
            >
              <span className="block text-sub font-semibold">{b.title}</span>
              <span className="mt-1 block text-body text-current/85">{b.text}</span>
            </button>
          </li>
        ))}
      </ol>
      <Button
        size="lg"
        className="mt-6"
        onClick={() => {
          setAsked(true)
          play()
        }}
      >
        {ended ? <RotateCcw size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
        {ended ? 'Play again' : 'Play the story'}
      </Button>
      <p role="status" className="sr-only">
        {asked && at === 2 ? `${story.end.words}. ${story.beats[2].text}` : ''}
      </p>
    </GateFloor>
  )
}
