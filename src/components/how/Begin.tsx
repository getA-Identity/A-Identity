import { useEffect, useRef } from 'react'
import { Coin } from '../site/Rail'

/**
 * The four steps to begin with, down an upright rail. The token stands at the step you are
 * reading and rolls on to the next one as you scroll. Nothing about it is a state: the steps are
 * an order, so the list says it all for a screen reader and in the saved page.
 */
const STEPS = [
  { title: 'Show us who your agents pay.', text: 'Ten receivers are enough. An address, an agent number or a payment link is all we need.' },
  { title: 'See our answers.', text: 'We go through them with you: what we know about each receiver, what we do not know, and why.' },
  { title: 'Ask one question before each payment.', text: 'A developer adds our package, or asks our service directly. Your wallet and your limits stay as they are.' },
  { title: 'Write your rule.', text: "What happens after OK to pay, Be careful and Don't pay. Start with small amounts and change it whenever you like." },
] as const

export default function Begin() {
  const list = useRef<HTMLOListElement>(null)

  useEffect(() => {
    const el = list.current
    if (!el) return
    let frame = 0
    const read = () => {
      frame = 0
      const rows = [...el.querySelectorAll<HTMLElement>('[data-step]')]
      const line = window.innerHeight * 0.46
      let at = 0
      rows.forEach((r, i) => {
        if (r.getBoundingClientRect().top < line) at = i
      })
      el.style.setProperty('--down', `${rows[at].offsetTop - rows[0].offsetTop}px`)
      el.style.setProperty('--down-n', String(at * 230))
    }
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(read)
    }
    read()
    window.addEventListener('scroll', ask, { passive: true })
    window.addEventListener('resize', ask)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', ask)
      window.removeEventListener('resize', ask)
    }
  }, [])

  return (
    <ol ref={list} className="begin">
      <li aria-hidden="true" className="begin-rail">
        <span className="begin-token">
          <Coin size={56} />
        </span>
      </li>
      {STEPS.map((s) => (
        <li key={s.title} data-step>
          <h3 className="text-title font-semibold">{s.title}</h3>
          <p className="mt-2 max-w-[52ch] text-body text-foreground/80">{s.text}</p>
        </li>
      ))}
    </ol>
  )
}
