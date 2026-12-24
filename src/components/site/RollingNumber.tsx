import { useEffect, useRef, useState } from 'react'
import { useInView } from 'framer-motion'
import { driven, useReducedMotion } from '../../lib/motion'

/**
 * A number whose digits roll to their place the first time it is seen, like the wheels of a
 * meter. The saved page, a screen reader and a visitor who asked for less motion get the number
 * itself, and it is the real one from the start: only the wheels move, never the value.
 */
export function RollingNumber({ value }: { value: string | number }) {
  const text = String(value)
  const ref = useRef<HTMLSpanElement>(null)
  const seen = useInView(ref, { once: true, amount: 0.8 })
  const reduced = useReducedMotion() ?? false
  const [wheels, setWheels] = useState(false)
  const [home, setHome] = useState(false)

  // The wheels go in while the number is still out of sight. One that is on screen as the page
  // opens stays as it is, because taking it away to bring it back would blink.
  useEffect(() => {
    if (reduced || driven() || !/\d/.test(text)) return
    const r = ref.current?.getBoundingClientRect()
    if (r && r.top > window.innerHeight) setWheels(true)
  }, [reduced, text])
  useEffect(() => {
    if (!wheels || !seen) return
    const id = requestAnimationFrame(() => setHome(true))
    return () => cancelAnimationFrame(id)
  }, [wheels, seen])

  if (!wheels) return <span ref={ref}>{text}</span>
  let d = 0
  return (
    <span ref={ref}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="whitespace-nowrap">
        {[...text].map((ch, i) =>
          /\d/.test(ch) ? (
            <span key={i} className="digit">
              <i>{ch}</i>
              <span style={{ ['--d' as string]: d++, translate: `-50% ${home ? -Number(ch) : 0}em` }}>
                {Array.from({ length: 10 }, (_, n) => (
                  <b key={n}>{n}</b>
                ))}
              </span>
            </span>
          ) : (
            <span key={i}>{ch}</span>
          ),
        )}
      </span>
    </span>
  )
}
