import { cn } from '../../lib/utils'
import { Film } from './Film'

/**
 * The owl as a film: it breathes, blinks and looks to the side. Its picture is cut at the feet,
 * so it stands on whatever Rail comes right under it. On the light page the film's backdrop is
 * the page's own colour and melts into it; on the dark page it becomes the pale disc the owl
 * always stands in front of.
 */
export function LivingOwl({ className }: { className?: string }) {
  return (
    <div className={cn('living-owl relative overflow-hidden', className)}>
      <Film name="owl-idle" label="The A-Identity owl stands, blinks slowly, looks to the side and back" className="absolute inset-x-0 top-[-11.5%]" control="right-[11%] bottom-[19.5%]" onPage />
    </div>
  )
}
