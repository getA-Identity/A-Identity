import SiteHeader from '../components/site/SiteHeader'
import Hero from '../components/landing/Hero'
import ChainRow from '../components/landing/ChainRow'
import RailStory from '../components/landing/RailStory'
import TryBand from '../components/landing/TryBand'
import LandingFaq from '../components/sections/LandingFaq'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import { MEETING_URL } from '../lib/brand'

/**
 * The home page: one line of track, read from left to right and top to bottom.
 *
 * What we do (the first screen, which you can press), what happens to one payment (six stops),
 * your own address (one field), the doubts a careful person has (five questions), and one way
 * to talk to us. Everything else the project has lives one press away in the menu, so this page
 * can stay this short.
 */
export default function Landing() {
  return (
    <ThemeScope className="w-full">
      <SiteHeader />
      <main>
        <Hero />
        <ChainRow />
        <RailStory />
        <TryBand />
        <LandingFaq />
      </main>
      <SiteFooter
        call={{
          title: 'Tell us who your agent pays.',
          to: '/contact',
          label: 'Talk to us',
          second: { href: MEETING_URL, label: 'Book a call', external: true },
          text: 'Write to us or pick a time, and we will look at your payees together.',
        }}
      />
    </ThemeScope>
  )
}
