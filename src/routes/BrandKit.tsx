import { Link } from 'react-router-dom'
import { Check, Download, X } from 'lucide-react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import StopsNav from '../components/site/StopsNav'
import { LivingOwl } from '../components/site/LivingOwl'
import { ObjectPicture } from '../components/site/ObjectPicture'
import { OBJECTS, type ObjectName } from '../components/site/objects'
import OwlMark, { type OwlVerdict } from '../components/brand/OwlMark'
import SceneMap from '../components/brandkit/SceneMap'
import OwlWardrobe from '../components/brandkit/OwlWardrobe'
import TokenAndRing from '../components/brandkit/TokenAndRing'
import FilmShelf from '../components/brandkit/FilmShelf'
import Colours from '../components/brandkit/Colours'
import TypeTester from '../components/brandkit/TypeTester'
import Easings from '../components/brandkit/Easings'
import LogoDesk from '../components/brandkit/LogoDesk'
import { DisplayHeading, Lede } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { APP_NAME } from '../lib/brand'
import { usePageMeta } from '../lib/head'

/**
 * The brand page: every picture, film, colour and rule the brand owns, each one working.
 *
 * It exists so that "which owl, at what size, in which colour" is answered by looking and by
 * trying, not by asking. Everything here is the file the site itself uses. /brand-kit redirects
 * here, so there is one page and one address.
 */
const STOPS = [
  { id: 'scene', label: 'The picture' },
  { id: 'logo', label: 'Logo' },
  { id: 'owl', label: 'Owl' },
  { id: 'token', label: 'Token and ring' },
  { id: 'objects', label: 'Objects' },
  { id: 'films', label: 'Films' },
  { id: 'colour', label: 'Colour' },
  { id: 'type', label: 'Type' },
  { id: 'motion', label: 'Motion' },
  { id: 'rules', label: 'Rules' },
  { id: 'made', label: 'How it was made' },
] as const

const OBJECT_ORDER: readonly ObjectName[] = ['agent', 'reason', 'switch', 'safe', 'record', 'plug']

const MARKS: readonly { v: OwlVerdict; label: string }[] = [
  { v: 'neutral', label: 'No answer' },
  { v: 'allow', label: 'OK to pay' },
  { v: 'warn', label: 'Be careful' },
  { v: 'deny', label: "Don't pay" },
]

const DO = [
  'Write the name A-Identity: one word, a hyphen, a capital A and a capital I.',
  'Give the logo clear space, on cream or on ink.',
  'Keep violet for the one thing you want pressed.',
  'Write the answer in words every time the owl or the ring shows it in colour.',
]
const DONT = [
  'Stretch the logo, redraw it or tint it yourself. The one-colour cuts are above.',
  'Write Aidentity, A Identity or AIdentity.',
  'Put a logo, a letter or a number on the token.',
  'Use the owl with red eyes for anything but a real no.',
]

function Section({ id, title, text, children }: { id: string; title: string; text?: string; children: React.ReactNode }) {
  return (
    <SectionShell id={id}>
      <DisplayHeading>{title}</DisplayHeading>
      {text && <Lede className="mt-4">{text}</Lede>}
      <div className="mt-10 sm:mt-12">{children}</div>
    </SectionShell>
  )
}

export default function BrandKit() {
  usePageMeta({
    title: `Brand · ${APP_NAME}`,
    description:
      'The A-Identity brand: the logo files, the owl in every pose, the token, the ring, six objects, three films, colours, type and motion, each with its file and its rule.',
    canonical: 'https://a-identity.xyz/brand',
  })

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage
          title="The brand, ready to use."
          lede="Every picture, film and colour we own, each with its file. Press things: they work."
          prop={{ node: <LivingOwl className="w-[min(78vw,340px)] lg:w-[440px]" /> }}
        />
        <StopsNav stops={STOPS} />

        <Section id="scene" title="One picture explains us." text="A token rolls along a rail. A gate stands in its way, and an owl looks at it first. Everything else on this page comes from that.">
          <SceneMap />
        </Section>

        <Section id="logo" title="The logo." text="One mark in three forms. Press one to download it.">
          <LogoDesk />
        </Section>

        <Section id="owl" title="One owl, eight poses." text="Each pose is one state of the product and is used for that state only.">
          <OwlWardrobe />
          <div className="mt-16 grid items-center gap-x-12 gap-y-6 rounded-[32px] bg-card p-7 sm:p-9 lg:grid-cols-[1fr_auto]">
            <div>
              <h3 className="text-2xl font-semibold tracking-[-0.02em]">Smaller than a thumbnail</h3>
              <p className="mt-2 max-w-[46ch] text-[17px] leading-snug text-foreground/75">Under 48 pixels the picture turns to mush, so the same owl exists as a drawing. Its eyes carry the same four states.</p>
            </div>
            <ul className="grid grid-cols-4 gap-6">
              {MARKS.map(({ v, label }) => (
                <li key={v} className="flex flex-col items-center gap-3 text-center text-[15px] text-foreground/80">
                  <span className="grid h-[72px] w-[72px] place-items-center rounded-full bg-sand">
                    <OwlMark verdict={v} size={46} />
                  </span>
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-sand">
                    <OwlMark verdict={v} size={18} />
                  </span>
                  {label}
                </li>
              ))}
            </ul>
          </div>
        </Section>

        <Section id="token" title="The token and the ring." text="The two round things. One is what is being paid, the other is us looking at it.">
          <TokenAndRing />
        </Section>

        <Section id="objects" title="Six objects, six ideas." text="One idea each. They are lit on exactly our ink, so on an ink block they have no edges.">
          <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
            {OBJECT_ORDER.map((name) => (
              <li key={name} className="flex flex-col overflow-hidden rounded-[24px] bg-ink text-cream sm:rounded-[32px]">
                <ObjectPicture name={name} sizes="(min-width: 1024px) 380px, 92vw" className="-mb-[3%] mt-[-6%]" />
                <div className="flex flex-1 flex-col items-start justify-between gap-3 px-4 pb-4 sm:flex-row sm:items-end sm:gap-4 sm:px-7 sm:pb-6">
                  <h3 className="max-w-[17ch] text-[17px] font-semibold leading-snug tracking-[-0.015em] sm:text-xl">{OBJECTS[name].idea}</h3>
                  <a
                    href={`/objects/${name}-1436.webp`}
                    download
                    aria-label={`Download the picture: ${OBJECTS[name].idea}`}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10 transition-colors hover:bg-white/20 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]"
                  >
                    <Download size={17} aria-hidden="true" />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="films" title="Three films and a GIF." text="Silent, short and made to loop. A film never starts by itself for someone who asked for less motion.">
          <FilmShelf />
        </Section>

        <Section id="colour" title="Seven colours." text="The taller the block, the more of a page the colour may take. Press one to copy it.">
          <Colours />
          <p className="mt-10 max-w-[64ch] text-[17px] leading-relaxed text-foreground/75">
            Green, amber and red belong to the three answers and to nothing else. On the dark page they are lighter so that they can still be read: #34d399, #fbbf24 and #f87171. Another company&apos;s name or token keeps its own colour next to ours.
          </p>
        </Section>

        <Section id="type" title="One family." text="Geist for words and Geist Mono for data. Both are open source, under the SIL Open Font License.">
          <TypeTester />
        </Section>

        <Section id="motion" title="Things roll. They do not float." text="Motion shows what is happening or it is not there. It plays once, or it has a pause button.">
          <Easings />
        </Section>

        <Section id="rules" title="Rules.">
          <div className="grid gap-5 lg:grid-cols-2">
            {[
              { title: 'Do', items: DO, Icon: Check, tone: 'text-ok' },
              { title: 'Do not', items: DONT, Icon: X, tone: 'text-danger' },
            ].map((g) => (
              <div key={g.title} className="rounded-[32px] bg-card p-7 sm:p-9">
                <h3 className="text-2xl font-semibold tracking-[-0.02em]">{g.title}</h3>
                <ul className="mt-4 divide-y divide-foreground/10">
                  {g.items.map((t) => (
                    <li key={t} className="flex gap-3.5 py-3.5 text-[17px] leading-snug text-foreground/85">
                      <g.Icon size={20} aria-hidden="true" className={`mt-0.5 shrink-0 ${g.tone}`} />
                      {t}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Section>

        <SectionShell id="made" className="pb-28">
          <div className="grid gap-x-16 gap-y-6 lg:grid-cols-[0.8fr_1.2fr]">
            <DisplayHeading>How it was made.</DisplayHeading>
            <div className="max-w-[62ch] space-y-5 text-[17px] leading-relaxed text-foreground/80">
              <p>
                The owl, the scene, the objects and the films were made with AI tools from our own descriptions: the pictures with ChatGPT, the films with video models. We then cut them out, evened the backgrounds, gave the ring its four colours and closed the loops.
              </p>
              <p>
                The original pictures carry content credentials that say so, and their own label says an invisible watermark was applied. The smaller web copies on this page do not carry that label, which is why it is written here.
              </p>
              <p>
                Need something that is not here?{' '}
                <Link to="/contact" className="font-medium text-accent underline underline-offset-4 hover:no-underline dark:text-[#b79cff]">
                  Ask us for it
                </Link>
                .
              </p>
            </div>
          </div>
        </SectionShell>
      </main>
      <SiteFooter />
    </ThemeScope>
  )
}
