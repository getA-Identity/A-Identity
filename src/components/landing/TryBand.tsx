import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { AddressField } from '../site/AddressField'
import { Film } from '../site/Film'
import { travelTo } from '../site/usePageTravel'
import { DisplayHeading } from '../ui/display'

/*
 * Try it. The one place on the home page where a visitor's own address goes in.
 *
 * The film shows the same idea in another light: tokens waiting on a track, one look, one goes
 * through. Its left side is empty studio wall, so the field stands there, on the wall's own
 * colour, and the wall is the ground of the whole floor. The form is a plain GET to /check, so
 * it works before any script has arrived; once it has, the page changes without a reload.
 *
 * This check does not read past payments, so most addresses a visitor knows get "Be careful".
 * The hint says so before the press, and the link under it leads to the check that does read them.
 */
export default function TryBand() {
  const navigate = useNavigate()
  const [value, setValue] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const q = value.trim()
    const to = q ? `/check?q=${encodeURIComponent(q)}` : '/check'
    if (!travelTo(to)) navigate(to)
  }
  return (
    <section aria-labelledby="try-title" className="try-band relative w-full overflow-hidden text-ink">
      <Film
        name="track"
        label="Three glass tokens wait on a white track. One rolls into the round window of a white machine, the window looks at it, and it passes."
        className="try-film-box lg:absolute"
        videoClassName="try-film aspect-[4/3] object-cover object-[62%_50%] sm:aspect-video lg:aspect-auto"
      />
      <div className="frame relative">
        <div className="grid-12 pb-14 pt-9 sm:pb-20 lg:py-24">
          <div className="lg:col-span-5">
            <DisplayHeading id="try-title" className="text-ink">Try it on a real address.</DisplayHeading>
            <p className="mt-4 max-w-[34ch] text-lead text-ink/85">Free, no account. Paste the address your agent is about to pay.</p>
            <AddressField
              id="try-q"
              action="/check"
              label="Address, agent number or payment link"
              hint="It reads the coin and the public list of agents on Arbitrum One. An address on no list gets Be careful."
              value={value}
              onChange={setValue}
              onSubmit={submit}
              className="mt-8"
            />
            <Link
              to="/check/algorand"
              className="group mt-1 inline-flex min-h-11 items-center gap-2 rounded-md text-small font-medium text-ink underline decoration-1 underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              See a check with a real history
              <ArrowRight size={16} aria-hidden="true" className="transition-transform duration-200 ease-[var(--ease-enter)] group-hover:translate-x-1 motion-reduce:transition-none" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
