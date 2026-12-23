import { useEffect, useRef, useState } from 'react'
import { OwlOnDisc, OwlSwitch, type OwlPose } from '../site/Owl'
import { Rail } from '../site/Rail'
import { PRINCIPLES } from './content'

/**
 * The ten laws, one after the other, in the largest type of the page. Under each stands why it
 * is a law and the part of the product that keeps it.
 *
 * On a wide screen the owl stands beside them on its block and changes with the law you are at.
 * What it says there is a gloss on the law, not a new claim, and a screen reader is spared it.
 */
const SAYS: readonly { pose: OwlPose; words: string }[] = [
  { pose: 'down', words: 'Show me.' },
  { pose: 'thinking', words: 'For whom?' },
  { pose: 'stop', words: 'This far, no further.' },
  { pose: 'neutral', words: 'You decide.' },
  { pose: 'down', words: 'Who did it?' },
  { pose: 'careful', words: 'It depends.' },
  { pose: 'thinking', words: 'Where is the receipt?' },
  { pose: 'ok', words: 'It goes with you.' },
  { pose: 'neutral', words: 'No one owns it.' },
  { pose: 'ok', words: 'One question.' },
]
const POSES: readonly OwlPose[] = ['down', 'thinking', 'stop', 'neutral', 'careful', 'ok']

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
    <div className="grid gap-x-20 lg:grid-cols-[minmax(0,1fr)_340px]">
      <ol ref={list} className="space-y-20 sm:space-y-28">
        {PRINCIPLES.map((p) => (
          <li key={p.n}>
            <h3 className="max-w-[15ch] text-[clamp(2.125rem,1.25rem+3.3vw,3.875rem)] font-semibold leading-[1.02] tracking-[-0.036em] [text-wrap:balance]">{p.law}</h3>
            <p className="mt-5 max-w-[46ch] text-[clamp(1.125rem,1.05rem+0.4vw,1.3125rem)] leading-[1.5]">{p.why}</p>
            <p className="mt-4 max-w-[62ch] text-[17px] leading-[1.62] text-foreground/75">
              <span className="font-medium text-foreground">In the product: </span>
              {p.product}
            </p>
          </li>
        ))}
      </ol>

      <div aria-hidden="true" className="hidden lg:block">
        <div className="sticky top-[max(150px,calc(100svh-600px))]">
          <OwlOnDisc className="relative z-[1] mx-auto -mb-[7px] w-[312px]">
            <OwlSwitch pose={says.pose} poses={POSES} width={312} />
          </OwlOnDisc>
          <div className="grid h-[132px] place-items-center rounded-t-[26px] bg-ink px-6 text-center text-cream">
            <span key={at} className="gate-words max-w-[12ch] [text-wrap:balance] text-[1.75rem] font-semibold leading-[1.05] tracking-[-0.03em]">
              {says.words}
            </span>
          </div>
          <Rail height={18} className="relative -left-6 w-[calc(100%+48px)] rounded-[3px]" />
        </div>
      </div>
    </div>
  )
}
