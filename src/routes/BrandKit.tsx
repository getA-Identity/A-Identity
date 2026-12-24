import { type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { Check, Download, X } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import MoodPicker from '../components/site/MoodPicker'
import PageStage from '../components/site/PageStage'
import StopsNav from '../components/site/StopsNav'
import { Band, BandHead, Split, nth } from '../components/site/Band'
import { Shelf } from '../components/site/Shelf'
import { StandingObject } from '../components/site/ObjectPicture'
import { OBJECTS, type ObjectName } from '../components/site/objects'
import OwlMark, { type OwlVerdict } from '../components/brand/OwlMark'
import OwlWindow from '../components/brandkit/OwlWindow'
import SceneMap from '../components/brandkit/SceneMap'
import OwlWardrobe from '../components/brandkit/OwlWardrobe'
import TokenAndRing from '../components/brandkit/TokenAndRing'
import FilmShelf from '../components/brandkit/FilmShelf'
import Colours from '../components/brandkit/Colours'
import TypeTester from '../components/brandkit/TypeTester'
import Easings from '../components/brandkit/Easings'
import LogoDesk from '../components/brandkit/LogoDesk'
import { Button } from '../components/ui/button'
import { Panel } from '../components/ui/panel'
import { APP_NAME } from '../lib/brand'
import { usePageMeta } from '../lib/head'
import '../styles/company.css'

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
  { id: 'type', label: 'Type' },
  { id: 'objects', label: 'Objects' },
  { id: 'colour', label: 'Colour' },
  { id: 'films', label: 'Films' },
  { id: 'motion', label: 'Motion' },
  { id: 'token', label: 'Token and ring' },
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

/** Saves a small owl just as it is drawn here. It is a drawing in the code and no file of its own. */
function saveOwl(e: MouseEvent<HTMLButtonElement>, name: string) {
  const drawn = e.currentTarget.closest('li')?.querySelector('svg')
  if (!drawn) return
  const svg = drawn.cloneNode(true) as SVGElement
  for (const a of ['class', 'width', 'height']) svg.removeAttribute(a)
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `a-identity-owl-${name}.svg`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** The small drawing in both sizes it is used in, on the pale disc it needs in every theme. */
function SmallOwls() {
  return (
    <div className="rise mt-[var(--gap)] grid items-center gap-x-[var(--gap)] gap-y-8 rounded-panel bg-card p-6 text-card-foreground sm:p-8 lg:grid-cols-2">
      <div>
        <h3 className="text-title font-semibold">Smaller than a thumbnail</h3>
        <p className="mt-3 max-w-[46ch] text-body text-card-foreground/75">Under 48 pixels the picture turns to mush, so the same owl exists as a drawing. Its eyes carry the same four states.</p>
      </div>
      <ul className="grid grid-cols-4 gap-3 sm:gap-6">
        {MARKS.map(({ v, label }) => (
          <li key={v} className="flex flex-col items-center gap-3 text-center text-small text-card-foreground/85">
            <span className="flex items-end gap-2">
              <span className="specimen-sand grid h-[72px] w-[72px] place-items-center rounded-full">
                <OwlMark verdict={v} size={46} title={label} />
              </span>
              <span className="specimen-sand hidden h-7 w-7 place-items-center rounded-full sm:grid">
                <OwlMark verdict={v} size={18} title={label} />
              </span>
            </span>
            {label}
            <Button type="button" variant="ghost" onClick={(e) => saveOwl(e, v)} aria-label={`Download the small owl: ${label}`} className="-mt-2 px-3 text-small">
              <Download size={15} aria-hidden="true" /> SVG
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The six pictures were lit on exactly this ink, so here they simply stand on the rail. */
function Objects() {
  return (
    <Shelf cols={3} from="right" className="grid-cols-2">
      {OBJECT_ORDER.map((name) => (
        <li key={name}>
          <div className="rise flex h-full flex-col justify-between gap-6">
            <div className="relative z-10 flex items-start justify-between gap-4">
              <h3 className="max-w-[17ch] text-body font-semibold sm:text-title">{OBJECTS[name].idea}</h3>
              <Button asChild variant="secondary" size="icon" className="shrink-0">
                <a href={`/objects/${name}-1436.webp`} download aria-label={`Download the picture: ${OBJECTS[name].idea}`}>
                  <Download size={17} aria-hidden="true" />
                </a>
              </Button>
            </div>
            <StandingObject name={name} size={0.6} sizes="(min-width: 1024px) 640px, 92vw" />
          </div>
        </li>
      ))}
    </Shelf>
  )
}

export default function BrandKit() {
  usePageMeta({
    title: `Brand | ${APP_NAME}`,
    description:
      'The A-Identity brand: the logo files, the owl in every pose, the token, the ring, six objects, three films, colours, type and motion, each with its file and its rule.',
    canonical: 'https://a-identity.xyz/brand',
  })

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage tone="sand" title="The brand, ready to use." lede="Every picture, film and colour we own, each with its file. Press things: they work." prop={{ node: <OwlWindow /> }} />
        <StopsNav stops={STOPS} />

        <Band id="scene" tone="cream">
          <BandHead title="One picture explains us." lede="A token rolls along a track. A gate stands in its way, and an owl looks at it first. Everything else on this page comes from that." />
          <SceneMap />
        </Band>

        <Band id="logo" tone="white">
          <BandHead title="The logo." lede="One mark in three forms. Press one to download it." />
          <LogoDesk />
        </Band>

        <Band id="owl" tone="lilac">
          <BandHead title="One owl, eight poses." lede="Each pose is one state of the product and is used for that state only." />
          <OwlWardrobe />
          <SmallOwls />
        </Band>

        <Band id="type" tone="cream">
          <BandHead title="One family." lede="Geist for words and Geist Mono for data. Both are open source, under the SIL Open Font License." />
          <TypeTester />
        </Band>

        <Band id="objects" tone="ink" stand>
          <BandHead title="Six objects, six ideas." lede="One idea each. They are lit on exactly our ink, so on an ink block they have no edges." />
          <Objects />
        </Band>

        <Band id="colour" tone="white">
          <BandHead title="Seven colours." lede="Press one to copy it." />
          <Colours />
          <p className="mt-[var(--head)] max-w-[64ch] text-body text-foreground/75">
            Green, amber and red belong to the three answers and to nothing else. Another company&apos;s name or token keeps its own colour next to ours.
          </p>
          <div className="mt-[var(--band)]">
            <BandHead size="title" title="The same colours, dealt again." lede="Press a theme and the whole site wears it." />
            <MoodPicker size="large" />
          </div>
        </Band>

        <Band id="films" tone="sand">
          <BandHead title="Three films and a GIF." lede="Silent, short and made to loop. They stand still for anyone whose device asks for less motion." />
          <FilmShelf />
        </Band>

        <Band id="motion" tone="white">
          <BandHead title="Things roll. They do not float." lede="Motion shows what is happening or it is not there. It plays once or it loops in silence." />
          <Easings />
        </Band>

        <Band id="token" tone="violet">
          <BandHead title="The token and the ring." lede="The two round things. One is what is being paid, the other is us looking at it." />
          <TokenAndRing />
        </Band>

        <Band id="rules" tone="white">
          <BandHead title="Rules." />
          <div className="grid gap-[var(--gap)] lg:grid-cols-2">
            {[
              { title: 'Do', items: DO, Icon: Check },
              { title: 'Do not', items: DONT, Icon: X },
            ].map((g, n) => (
              <Panel key={g.title} className="rise" style={nth(n)}>
                <h3 className="text-title font-semibold">{g.title}</h3>
                <ul className="mt-4 divide-y divide-border">
                  {g.items.map((t) => (
                    <li key={t} className="flex gap-4 py-4 text-body text-card-foreground/85 lg:min-h-[86px]">
                      <g.Icon size={20} aria-hidden="true" className="mt-[3px] shrink-0 text-accent" />
                      {t}
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
          </div>
        </Band>

        <Band id="made" tone="cream">
          <Split title="How it was made.">
            <div className="max-w-[68ch] space-y-5 text-body text-foreground/80">
              <p>
                The owl, the scene, the objects and the films were made with AI tools from our own descriptions: the pictures with ChatGPT, the films with video models. We then cut them out, evened the backgrounds, gave the ring its four colours and closed the loops.
              </p>
              <p>
                The original pictures carry content credentials that say so, and their own label says an invisible watermark was applied. The smaller web copies on this page do not carry that label, which is why it is written here.
              </p>
              <p>
                Need something that is not here?{' '}
                <Link to="/contact" className="rounded-sm font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                  Ask us for it
                </Link>
                .
              </p>
            </div>
          </Split>
        </Band>
      </main>
      <SiteFooter call={{ title: 'Need more than pictures?', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}
