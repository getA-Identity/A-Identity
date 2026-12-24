import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Button } from '../ui/button'
import { Flood, type Answer } from '../site/Flood'
import GateScene from '../site/GateScene'

/*
 * The first screen says one thing, and then lets you see it: before an AI agent pays, we check
 * who gets the money.
 *
 * Four quarters stand on one rail: three payments and the gate. When the gate has judged a
 * payment, the colour of its answer fills the whole screen, so a visitor learns what the
 * product does before reading a word of it. One claim, and one line under it for a reader who
 * already has limits: they say how much, we say who. The strong button is the check itself. The
 * quiet one beside it is for a company, which rarely has an address at hand. Then the two
 * promises a company asks about first (we never hold the money, the decision stays theirs).
 *
 * The words are in the page from the first paint and the headline does not animate in: it is
 * the largest thing on the screen, so it should be the first thing drawn.
 */
export default function Hero() {
  const [answer, setAnswer] = useState<Answer | null>(null)
  return (
    <section data-keeps-corner className="hero stage tone tone-lilac">
      <Flood answer={answer} at={{ x: 'var(--hero-x)', y: 'var(--hero-y)' }} />
      <div className="frame relative z-[6] lg:pointer-events-none">
        <div className="pt-9 sm:pt-12 lg:pointer-events-auto lg:w-[calc((100%-11*var(--gap))/12*8+7*var(--gap))] lg:pt-[clamp(1rem,4.6svh,3.25rem)]">
          <h1 className="text-[clamp(2.625rem,1.3rem+5.2vw,3.5rem)] font-semibold leading-[0.98] tracking-[-0.042em] [text-wrap:balance] lg:text-[min(5.5vw,5.25rem,9.4svh)]">
            Before your AI agent pays, we check who gets the money.
          </h1>
          <p className="mt-5 text-lead text-foreground/80 [text-wrap:balance] short:lg:mt-3">Your limits say how much. We say who, with the reason.</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-4 short:lg:mt-4">
            {/* On a phone the two share the row in halves, so the scene stays as near as it was. */}
            <div className="grid w-full grid-cols-2 gap-2 max-[349px]:grid-cols-1 sm:flex sm:w-auto sm:gap-3">
              <Button asChild size="lg" className="max-sm:px-2 max-sm:text-small">
                <Link to="/check">
                  Check an address <ArrowRight size={18} aria-hidden="true" className="max-sm:hidden" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary" className="max-sm:px-2 max-sm:text-small">
                <Link to="/how-it-works">See how it works</Link>
              </Button>
            </div>
            {/* Beside the buttons where there is room for it, in one line under them where there is not. */}
            <p className="text-small leading-snug text-foreground/80">
              We never hold your money.{' '}
              <br className="sm:max-xl:hidden" />
              The final decision is yours.
            </p>
          </div>
        </div>
      </div>
      <GateScene onAnswer={setAnswer} className="mt-8 sm:mt-10 lg:mt-0" />
    </section>
  )
}
