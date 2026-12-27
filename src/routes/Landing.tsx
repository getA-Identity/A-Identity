import Hero from '../components/landing/Hero'
import InsideProduct from '../components/landing/InsideProduct'
import ChainRow from '../components/landing/ChainRow'
import RailStory from '../components/landing/RailStory'
import TryBand from '../components/landing/TryBand'
import AgentCards from '../components/site/AgentCards'
import LandingFaq from '../components/sections/LandingFaq'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'

/**
 * The home page: one line of track, read from left to right and top to bottom.
 *
 * What we do (the first screen, where one payment gets its answer), our answer inside a product like yours,
 * the networks our checks are paid for on, what happens to one payment (six stops), your own
 * address (one field), the public IDs we hold (cards that turn), the doubts a careful person has
 * (six questions), and one way to talk to us. Everything else the project has lives one press
 * away in the menu, so this page can stay this short.
 */
export default function Landing() {
  return (
    <ThemeScope className="w-full">
      <main>
        <Hero />
        <InsideProduct />
        <ChainRow />
        <RailStory />
        <TryBand />
        <AgentCards />
        <LandingFaq />
      </main>
      <SiteFooter
        call={{
          title: 'Tell us who your agent pays.',
          to: '/contact',
          label: 'Talk to us',
          second: { href: '/how-it-works', label: 'See how it works' },
          text: 'Write to us, and we look at the receivers together.',
        }}
      />
    </ThemeScope>
  )
}
