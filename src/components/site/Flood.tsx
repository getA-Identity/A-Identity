import { type CSSProperties } from 'react'

/**
 * The answer fills the room.
 *
 * When the gate has decided, the colour of the answer spreads from its window over the whole
 * stage and draws back when the answer is taken away. It says nothing the owl, the gate and the
 * words do not say as well, so it is hidden from a screen reader.
 */
export type Answer = 'ok' | 'careful' | 'stop'
const ALL: readonly Answer[] = ['ok', 'careful', 'stop']

export function Flood({ answer, at }: { answer: Answer | null; at?: { x: string; y: string } }) {
  return (
    <span aria-hidden="true" className="flood" style={at ? ({ '--fx': at.x, '--fy': at.y } as CSSProperties) : undefined}>
      {ALL.map((a) => (
        <i key={a} className={`flood-${a}`} data-on={answer === a || undefined} />
      ))}
    </span>
  )
}
