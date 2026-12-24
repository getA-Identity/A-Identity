import { useState } from 'react'
import { middleOf, putMood, useTheme } from '../ThemeProvider'
import { moodOf, type Mood } from '../../lib/moods'
import { cn } from '../../lib/utils'

/** A mood as a small round picture: its first floor, the rail, its page. */
export function MoodFace({ mood, className }: { mood: Mood; className?: string }) {
  const m = moodOf(mood)
  return <span aria-hidden="true" className={cn('mood-face', className)} style={{ ['--mood-stage' as string]: m.stage, ['--mood-paper' as string]: m.paper }} />
}

/**
 * One press, another set of colours. Which one is drawn by chance, but every mood comes by before
 * one comes back, and the face of the button already shows what you are about to get.
 */
export default function MoodButton({ className }: { className?: string }) {
  const { next } = useTheme()
  const [turns, setTurns] = useState(0)
  const name = moodOf(next).name
  return (
    <button
      type="button"
      onClick={(e) => {
        setTurns((n) => n + 1)
        putMood(next, middleOf(e.currentTarget))
      }}
      aria-label={`Change the colours. Next: ${name}`}
      title={`Colours: ${name}`}
      className={cn('mood-btn', className)}
    >
      <span key={turns} className={cn(turns > 0 && 'mood-turn')}>
        <MoodFace mood={next} />
      </span>
    </button>
  )
}
