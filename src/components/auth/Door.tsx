import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Gate, type GateState } from '../site/Gate'
import { Rail } from '../site/Rail'
import { Lockup } from '../brand/Logo'
import { APP_NAME } from '../../lib/brand'
import ThemeScope from '../ThemeScope'
import ThemeToggle from '../ThemeToggle'
import '../../styles/entry.css'

/**
 * The door of the product: the gate on the left, a block with the words on the right, both on
 * the same rail.
 *
 * Sign-in and the page an emailed link lands on share it, because they are the two sides of one
 * door. The page says what is really happening and the gate shows it; the block says the same
 * thing in words, so the picture is never needed to understand the page.
 */
export default function Door({ state, words, corner, children, floor, overlay }: { state: GateState; words: string; /** At the right end of the top line. */ corner?: ReactNode; children: ReactNode; /** One quiet line under the rail. */ floor?: ReactNode; /** A dialog. It sits outside the blocks, so nothing on the page can cover it, and inside the theme. */ overlay?: ReactNode }) {
  return (
    <ThemeScope as="main" className="door">
      <div className="mx-auto flex h-[76px] w-full max-w-[1400px] shrink-0 items-center justify-between gap-3 px-5 sm:px-8">
        <Link to="/" aria-label={`${APP_NAME} home`} className="-ml-1 inline-flex min-h-11 items-center rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
          <Lockup height={40} eager alt="" className="max-w-none" />
        </Link>
        <div className="flex items-center gap-1.5">
          <ThemeToggle />
          {corner}
        </div>
      </div>

      <div className="door-stage">
        <div className="relative flex justify-center lg:justify-start xl:pl-6">
          <Gate state={state} words={words} className="door-gate" />
        </div>
        <Rail height={18} className="door-rail-near -mx-5 w-auto sm:-mx-8" />
        <div className="relative z-10 pb-4 pt-9 lg:rounded-t-[36px] lg:bg-card lg:px-10 lg:pb-9 lg:pt-10">{children}</div>
      </div>
      <Rail height={20} className="door-rail-end" />
      <div className="mx-auto w-full max-w-[1160px] shrink-0 px-5 pb-24 pt-5 text-[15px] leading-relaxed text-foreground/70 sm:px-8 lg:min-h-[76px] lg:pb-4">
        <div className="lg:ml-auto lg:w-[480px] lg:pl-10">{floor}</div>
      </div>
      {overlay}
    </ThemeScope>
  )
}
