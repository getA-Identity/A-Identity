import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { AddressField } from '../site/AddressField'
import { Film } from '../site/Film'

/*
 * Try it. The one place on the home page where a visitor's own address goes in.
 *
 * The film shows the same idea in another light: tokens waiting on a track, one look, one goes
 * through. Its left side is empty studio wall, so the field stands there, on the wall's own
 * colour. The form is a plain GET to /check, so it works before any script has arrived; once it
 * has, the page changes without a reload.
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
    <section aria-labelledby="try-title" className="w-full bg-background px-3 pb-6 pt-16 sm:px-6 sm:pt-24">
      <div className="try-band relative mx-auto max-w-[1352px] overflow-hidden rounded-[32px] text-ink sm:rounded-[44px] lg:min-h-[620px]">
        <Film
          name="track"
          label="Three glass tokens wait on a white track. One rolls into the round window of a white machine, the window looks at it, and it passes."
          className="lg:absolute lg:inset-y-0 lg:right-[-7%] lg:w-[86%]"
          videoClassName="try-film aspect-[4/3] object-cover object-[62%_50%] sm:aspect-video lg:aspect-auto lg:object-[50%_50%]"
          control="right-4 top-4 sm:right-6 sm:top-6 lg:right-[calc(8.2%+24px)] lg:top-auto lg:bottom-6"
        />
        <div className="relative px-6 pb-9 pt-7 sm:px-10 sm:pb-12 lg:flex lg:min-h-[620px] lg:w-[min(46%,520px)] lg:flex-col lg:justify-center lg:py-14 lg:pl-16 lg:pr-0">
          <h2 id="try-title" className="text-[clamp(2.125rem,1.3rem+2.6vw,3.5rem)] font-semibold leading-[1.02] tracking-[-0.036em]">
            Try it on a real address.
          </h2>
          <p className="mt-4 max-w-[30ch] text-[clamp(1.0625rem,1rem+0.3vw,1.1875rem)] leading-normal text-ink/85">Free, no account. Paste the address your agent is about to pay.</p>
          <AddressField id="try-q" action="/check" label="Address, agent number or payment link" value={value} onChange={setValue} onSubmit={submit} className="mt-7 max-w-[430px]" />
        </div>
      </div>
    </section>
  )
}
