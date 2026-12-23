import { Link } from 'react-router-dom'
import { Button } from '../ui/button'
import GateScene from '../site/GateScene'

/*
 * The first screen says one thing, and then lets you do it: before an AI agent pays, we check
 * who gets the money.
 *
 * The words stand over the rail, the gate and its owl stand on it, and the three tokens under
 * the headline are the three answers. One claim, one line under it, one button, and the two
 * promises a company asks about first (we never hold the money, the decision stays theirs).
 *
 * The words are in the page from the first paint and do not animate in: the headline is the
 * largest thing on the screen, so it should be the first thing drawn. Only the scene moves.
 */
export default function Hero() {
  return (
    <section data-keeps-corner className="relative w-full overflow-x-clip bg-background text-foreground lg:h-[calc(min(100svh,1000px)-67px)] lg:min-h-[560px]">
      <div className="relative z-10 mx-auto w-full max-w-[1400px] px-5 pt-9 sm:px-8 sm:pt-12 lg:pointer-events-none lg:pt-[clamp(1.25rem,5.2svh,3.5rem)]">
        <div className="lg:pointer-events-auto lg:w-[min(56%,780px)]">
          <h1 className="text-[clamp(2.5rem,1.35rem+4.9vw,5.25rem)] font-semibold leading-[0.99] tracking-[-0.042em] [text-wrap:balance] lg:text-[min(clamp(2.5rem,0.6rem+5vw,5.25rem),9.6svh)]">
            Before your AI agent pays, we check who gets the money.
          </h1>
          <p className="mt-5 max-w-[36ch] text-[clamp(1.0625rem,0.98rem+0.45vw,1.3125rem)] leading-normal text-foreground/75 short:lg:mt-3">
            One of three answers, and the reason for it.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 short:lg:mt-4">
            <Button asChild size="lg">
              <Link to="/contact">Check my payees</Link>
            </Button>
            <p className="text-[15px] leading-snug text-foreground/70">
              We never hold your money.
              <br />
              The final decision is yours.
            </p>
          </div>
        </div>
      </div>
      <GateScene className="mt-8 sm:mt-10 lg:mt-0" />
    </section>
  )
}
