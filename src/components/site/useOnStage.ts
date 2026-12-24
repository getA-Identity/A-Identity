import { useEffect, useState, type RefObject } from 'react'
import { useInView } from 'framer-motion'

/**
 * Whether a scene should be playing.
 *
 * It starts when enough of it is on screen, and goes on until all of it has left: a reader who
 * scrolls a little down and back up finds it where it was, and never sees an answer jump in without
 * the check before it. A scene in a tab behind another one waits.
 */
export function useOnStage(ref: RefObject<Element | null>, amount = 0.5): boolean {
  const enough = useInView(ref, { amount })
  const there = useInView(ref)
  const [on, setOn] = useState(false)
  const [awake, setAwake] = useState(true)

  useEffect(() => {
    if (enough) setOn(true)
    else if (!there) setOn(false)
  }, [enough, there])

  useEffect(() => {
    const look = () => setAwake(document.visibilityState === 'visible')
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [])

  return on && awake
}
