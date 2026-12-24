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
 * product does before reading a word of it. One claim, one line under it, one button, and the
 * two promises a company asks about first (we never hold the money, the decision stays theirs).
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
          <p className="mt-5 max-w-[40ch] text-lead text-foreground/80 short:lg:mt-3">One of three answers, and the reason for it.</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-4 short:lg:mt-4">
            <Button asChild size="lg">
              <Link to="/check">
                Check an address <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </Button>
            <p className="text-small leading-snug text-foreground/80">
              We never hold your money.
              <br />
              The final decision is yours.
            </p>
          </div>
        </div>
      </div>
      <GateScene onAnswer={setAnswer} className="mt-8 sm:mt-10 lg:mt-0" />
    </section>
  )
}
