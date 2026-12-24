import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Gate, type GateState } from '../site/Gate'
import { Rail } from '../site/Rail'
import { Lockup } from '../brand/Logo'
import { APP_NAME } from '../../lib/brand'
import ThemeScope from '../ThemeScope'
import MoodButton from '../site/MoodButton'
import '../../styles/entry.css'

/**
 * The door of the product: one violet stage over the whole window, because this is where you
 * act. The words stand on a card on columns 1 to 6, the gate with its owl on the right edge of
 * the frame, both on the same rail.
 *
 * Sign-in and the page an emailed link lands on share it, because they are the two sides of one
 * door. The page says what is really happening and the gate shows it; the card says the same
 * thing in words, so the picture is never needed to understand the page.
 */
export default function Door({ state, words, corner, children, floor, overlay }: { state: GateState; words: string; /** At the right end of the top line. */ corner?: ReactNode; children: ReactNode; /** One quiet line under the rail. */ floor?: ReactNode; /** A dialog. It sits outside the stage, so nothing on the page can cover it, and inside the theme. */ overlay?: ReactNode }) {
  return (
    <ThemeScope as="main">
      <div className="door tone tone-violet">
        <div className="frame flex h-[76px] shrink-0 items-center justify-between gap-3">
          <Link to="/" aria-label={`${APP_NAME} home`} className="-ml-1 inline-flex min-h-11 items-center rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            <Lockup height={40} eager alt="" on="colour" className="max-w-none" />
          </Link>
          <div className="flex items-center gap-1.5">
            <MoodButton />
            {corner}
          </div>
        </div>

        <div className="frame door-stage">
          <div className="door-gate-place">
            <Gate state={state} words={words} className="door-gate" />
          </div>
          <Rail height={18} className="door-rail-near rail-bleed" />
          <div className="door-card tone tone-white">{children}</div>
        </div>
        <Rail height={24} className="door-rail-end relative z-[1]" />
        <div className="frame shrink-0 pb-24 pt-5 text-small text-foreground/85 lg:min-h-[76px] lg:pb-5">{floor}</div>
      </div>
      {overlay}
    </ThemeScope>
  )
}
