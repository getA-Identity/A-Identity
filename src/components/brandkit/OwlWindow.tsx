import { cn } from '../../lib/utils'
import { Film } from '../site/Film'
import { RingPictures } from '../site/Ring'

/**
 * The living owl, seen through the gate's round window.
 *
 * The film was shot in a cream studio. On a page of that cream it needs no frame, on a coloured
 * stage it does, and the ring is the only frame the brand has. The owl stands whole in it, feet
 * and all.
 */
export default function OwlWindow({ className }: { className?: string }) {
  return (
    <div className={cn('owl-window stage-rise', className)}>
      <Film
        first
        name="owl-idle"
        label="The A-Identity owl stands in a round window, blinks slowly, looks to the side and back"
        className="owl-window-film absolute"
      />
      <RingPictures tone="violet" tones={['violet']} eager sizes="(min-width: 1024px) 480px, 330px" />
    </div>
  )
}
