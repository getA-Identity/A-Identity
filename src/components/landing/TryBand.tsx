import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { AddressField } from '../site/AddressField'
import { Film } from '../site/Film'
import { DisplayHeading } from '../ui/display'

/*
 * Try it. The one place on the home page where a visitor's own address goes in.
 *
 * The film shows the same idea in another light: tokens waiting on a track, one look, one goes
 * through. Its left side is empty studio wall, so the field stands there, on the wall's own
 * colour, and the wall is the ground of the whole floor. The form is a plain GET to /check, so
 * it works before any script has arrived; once it has, the page changes without a reload.
 */
export default function TryBand() {
  const navigate = useNavigate()
  const [value, setValue] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const q = value.trim()
    navigate(q ? `/check?q=${encodeURIComponent(q)}` : '/check')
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
              hint="It reads Arbitrum One. The next page has the other networks."
              value={value}
              onChange={setValue}
              onSubmit={submit}
              className="mt-8"
            />
          </div>
        </div>
      </div>
    </section>
  )
}
