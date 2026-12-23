import { useEffect, useRef, useState } from 'react'
import { Gate, type GateState } from '../site/Gate'
import { Rail } from '../site/Rail'
import { DisplayHeading } from '../ui/display'
import { type UseCaseSection } from '../../lib/usecases'
import '../../styles/product.css'

/**
 * A story with the gate beside it.
 *
 * While the problem is told the gate waits. At "how it works" the token rolls in and is looked
 * at, and at the part after that the answer of this story is on the gate. The reader's own
 * scrolling moves it and nothing else does. On a phone the gate stands above the story and
 * shows the look and then the answer once, when it comes on screen.
 */
export type StoryEnd = { state: Extract<GateState, 'ok' | 'careful' | 'stop'>; words: string }

export default function StoryGate({ sections, end }: { sections: readonly UseCaseSection[]; end: StoryEnd }) {
  const gate = useRef<HTMLDivElement>(null)
  const parts = useRef<(HTMLElement | null)[]>([])
  const [state, setState] = useState<GateState>('idle')

  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1024px)')
    let frame = 0
    let timer = 0
    let shown = false
    const measure = () => {
      frame = 0
      if (!wide.matches) {
        const r = gate.current?.getBoundingClientRect()
        if (!r || shown || r.bottom > window.innerHeight * 1.05) return
        shown = true
        setState('looking')
        timer = window.setTimeout(() => setState(end.state), 2100)
        return
      }
      const line = window.innerHeight * 0.62
      let at = 0
      parts.current.forEach((el, i) => {
        if (el && el.getBoundingClientRect().top <= line) at = i
      })
      setState(at === 0 ? 'idle' : at === 1 ? 'looking' : end.state)
    }
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('resize', soon)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      window.removeEventListener('scroll', soon)
      window.removeEventListener('resize', soon)
    }
  }, [end.state])

  return (
    <div className="grid gap-x-20 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="lg:order-2">
        <div ref={gate} className="lg:sticky lg:top-[108px]">
          <div className="overflow-hidden rounded-[32px] bg-card pt-8 sm:rounded-[40px]">
            <div className="flex justify-center">
              <Gate state={state} words={state === end.state ? end.words : undefined} className="story-gate" eager={false} />
            </div>
            <Rail height={22} />
            <p className="px-6 pb-5 pt-7 text-center text-[15px] text-foreground/75">Example, made-up data.</p>
          </div>
        </div>
      </div>
      <div className="lg:pb-[10vh] lg:pt-6">
        {sections.map((s, i) => (
          <section key={s.heading} ref={(el) => { parts.current[i] = el }} className={i ? 'mt-14 lg:mt-[15vh]' : ''}>
            <DisplayHeading size="section" className="text-[clamp(1.75rem,1.35rem+1.5vw,2.5rem)]">
              {s.heading}
            </DisplayHeading>
            {s.body.map((p) => (
              <p key={p} className="mt-4 max-w-[54ch] text-[clamp(1.0625rem,1rem+0.3vw,1.1875rem)] leading-[1.6] text-foreground/80 [text-wrap:pretty]">
                {p}
              </p>
            ))}
          </section>
        ))}
      </div>
    </div>
  )
}
