import { useEffect, useLayoutEffect, useRef } from 'react'
import { driven } from '../../lib/motion'

/**
 * The answer fills the room.
 *
 * When the gate has decided, the colour of the answer spreads from its window over the whole
 * stage and draws back when the answer is taken away. On a dark floor it is a light, so it has to
 * come out of that window exactly, wherever the gate stands at this width: the place is measured
 * from the element marked data-window on the same ground. It says nothing the owl, the gate and
 * the words do not say as well, so it is hidden from a screen reader.
 */
export type Answer = 'ok' | 'careful' | 'stop'
const ALL: readonly Answer[] = ['ok', 'careful', 'stop']

function aim(room: HTMLElement | null) {
  const pane = room?.closest('.tone')?.querySelector('[data-window]')?.getBoundingClientRect()
  if (!room || !pane?.width) return
  const floor = room.getBoundingClientRect()
  room.style.setProperty('--fx', `${Math.round(pane.left + pane.width / 2 - floor.left)}px`)
  room.style.setProperty('--fy', `${Math.round(pane.top + pane.height / 2 - floor.top)}px`)
}

export function Flood({ answer }: { answer: Answer | null }) {
  const room = useRef<HTMLSpanElement>(null)

  // Aimed before the first answer and whenever the floor changes its size. Not while we save the
  // pages: a saved page carries no place that was measured in our own window.
  useEffect(() => {
    if (!room.current || driven()) return
    const resized = new ResizeObserver(() => aim(room.current))
    resized.observe(room.current)
    return () => resized.disconnect()
  }, [])

  // And once more as an answer comes in, because the gate may have moved by itself since.
  useLayoutEffect(() => {
    if (answer) aim(room.current)
  }, [answer])

  return (
    <span ref={room} aria-hidden="true" className="flood">
      {ALL.map((a) => (
        <i key={a} className={`flood-${a}`} data-on={answer === a || undefined} />
      ))}
    </span>
  )
}
