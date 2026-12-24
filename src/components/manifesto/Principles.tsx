import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import { nth } from '../site/Band'
import { DisplayHeading } from '../ui/display'
import { OwlOnDisc, OwlSwitch, type OwlPose } from '../site/Owl'
import { Rail } from '../site/Rail'
import { PRINCIPLES } from './content'

/**
 * The ten laws, one after the other. Under each stands why it
 * is a law and the part of the product that keeps it.
 *
 * On a wide screen the owl stands beside them on its block and changes with the law you are at.
 * What it says there is a gloss on the law, not a new claim, and a screen reader is spared it.
 * The three poses with coloured eyes belong to the answers, so no law uses them.
 */
const SAYS: readonly { pose: OwlPose; words: string }[] = [
  { pose: 'down', words: 'Show me.' },
  { pose: 'thinking', words: 'For whom?' },
  { pose: 'neutral', words: 'This far, no further.' },
  { pose: 'pointing', words: 'You decide.' },
  { pose: 'down', words: 'Who did it?' },
  { pose: 'thinking', words: 'It depends.' },
  { pose: 'down', words: 'Where is the receipt?' },
  { pose: 'pointing', words: 'It goes with you.' },
  { pose: 'neutral', words: 'No one owns it.' },
  { pose: 'resting', words: 'One question.' },
]
const POSES: readonly OwlPose[] = ['down', 'thinking', 'neutral', 'pointing', 'resting']

export function Principles() {
  const list = useRef<HTMLOListElement>(null)
  const [at, setAt] = useState(0)

  useEffect(() => {
    let frame = 0
    const look = () => {
      frame = 0
      const line = window.innerHeight * 0.5
      let now = 0
      Array.from(list.current?.children ?? []).forEach((el, i) => {
        if (el.getBoundingClientRect().top <= line) now = i
      })
      setAt(now)
    }
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(look)
    }
    look()
    window.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('resize', soon)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', soon)
      window.removeEventListener('resize', soon)
    }
  }, [])

  const says = SAYS[at] ?? SAYS[0]
  return (
    <div className="grid-12">
      <div aria-hidden="true" className="hidden lg:col-span-4 lg:block">
        <div className="sticky top-[max(120px,calc(100svh-640px))]">
          <OwlOnDisc className="relative z-[1] mx-auto -mb-[7px] w-[94%]">
            <OwlSwitch pose={says.pose} poses={POSES} className="w-full" />
          </OwlOnDisc>
          <div className="tone tone-ink grid h-[168px] place-items-center rounded-t-panel px-6 text-center">
            <span key={at} className="gate-words max-w-[12ch] text-title font-semibold [text-wrap:balance]">
              {says.words}
            </span>
          </div>
          <Rail height={24} />
        </div>
      </div>

      <ol ref={list} className="lg:col-span-8">
        {PRINCIPLES.map((p, i) => (
          <li key={p.n} className={cn('relative pb-14 lg:pb-20', i > 0 && 'pt-14 lg:pt-20')}>
            {i > 0 && <span aria-hidden="true" className="draw-line absolute inset-x-0 top-0 h-px bg-border" />}
            <DisplayHeading as="h3" className="max-w-[18ch]">
              {p.law}
            </DisplayHeading>
            <p className="rise mt-5 max-w-[52ch] text-lead">{p.why}</p>
            <p className="rise mt-4 max-w-[66ch] text-body text-foreground/75" style={nth(1)}>
              <span className="font-medium text-foreground">In the product: </span>
              {p.product}
            </p>
          </li>
        ))}
      </ol>
    </div>
  )
}
