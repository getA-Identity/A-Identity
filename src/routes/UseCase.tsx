import { Link, useParams } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import StoryGate from '../components/product/StoryGate'
import { STORIES, type Story } from '../components/product/stories'
import { Band, BandHead, nth, Split } from '../components/site/Band'
import { Figures } from '../components/site/Figures'
import { Fold } from '../components/site/Fold'
import { Owl } from '../components/site/Owl'
import PageStage from '../components/site/PageStage'
import { Ring } from '../components/site/Ring'
import { Block, Shelf } from '../components/site/Shelf'
import { DisplayHeading } from '../components/ui/display'
import { getUseCase, USE_CASES, type UseCase as Case, type UseCaseProduct } from '../lib/usecases'
import { usePageMeta } from '../lib/head'
import NotFound from './NotFound'

/**
 * /use-cases/<slug>: one payment, told as a short story.
 *
 * All seven are built the same way: a picture of their own on the stage, the story playing at
 * the gate, the words of it, three facts on the rail, and the way on. The words come from
 * lib/usecases.ts; the picture and the three beats at the gate from product/stories.ts. The exact
 * names of the standards stand behind the one fold for developers.
 */

/** Who somebody is: the owl looking out of the ring. The one story without an object. */
function Face({ className }: { className?: string }) {
  return (
    <span className={`face block ${className ?? ''}`}>
      <Ring tones={['violet']} sizes="360px" windowClassName="bg-disc-face">
        <Owl pose="neutral" decorative blink={false} className="absolute left-[-7%] top-[7%] w-[114%]" />
      </Ring>
    </span>
  )
}

const stageOf = (s: Story) =>
  s.picture === 'face'
    ? {
        node: (
          <div className="stage-box stage-rise">
            <Face className="mx-auto w-[74%]" />
          </div>
        ),
      }
    : { object: s.picture }

const row = 'group flex min-h-[84px] items-center justify-between gap-4 py-4 text-sub font-medium transition-colors duration-200 hover:text-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
const go = 'shrink-0 transition-transform duration-200 ease-[var(--ease-enter)] group-hover:translate-x-1 motion-reduce:transition-none'

function ProductLink({ p }: { p: UseCaseProduct }) {
  if (p.external || p.href.startsWith('http')) {
    return (
      <a href={p.href} target="_blank" rel="noopener noreferrer" className={row}>
        {p.name} <ArrowUpRight size={20} aria-hidden="true" className={go} />
      </a>
    )
  }
  return (
    <Link to={p.href} className={row}>
      {p.name} <ArrowRight size={20} aria-hidden="true" className={go} />
    </Link>
  )
}

/** Another story, with the picture it opens with. On a phone the six are one short column of words. */
function StoryBlock({ u }: { u: Case }) {
  const { picture } = STORIES[u.slug]
  const to = `/use-cases/${u.slug}`
  if (picture === 'face') {
    return (
      <Block tone="ink" height="auto" className="story-block" title={u.title} to={to}>
        <span className="-mt-1 inline-flex items-center gap-2 text-base font-medium">
          Read it <ArrowRight size={17} aria-hidden="true" className={go} />
        </span>
        <span className="absolute inset-x-0 bottom-0 max-md:hidden">
          <Face className="mx-auto w-[56%]" />
        </span>
      </Block>
    )
  }
  return <Block tone="ink" height="auto" className="story-block max-md:[&_.block-pic]:hidden" title={u.title} to={to} more="Read it" object={picture} />
}

export default function UseCase() {
  const { slug } = useParams()
  const uc = slug ? getUseCase(slug) : undefined

  // Runs before the return below because a hook cannot be called conditionally. An unknown slug
  // shows the "not found" page, which sets its own title.
  usePageMeta({
    title: uc ? `${uc.title} · A-Identity` : 'Stories · A-Identity',
    description: uc?.teaser,
    canonical: uc ? `https://a-identity.xyz/use-cases/${uc.slug}` : undefined,
  })

  if (!uc) return <NotFound />

  const more = USE_CASES.filter((u) => u.slug !== uc.slug)

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage tone="violet" title={uc.title} lede={uc.teaser} prop={stageOf(STORIES[uc.slug])} />

        <StoryGate key={uc.slug} story={STORIES[uc.slug]} />

        <Band tone="white">
          <div className="border-b border-border">
            {uc.sections.map((s, i) => (
              <section key={s.heading} className="rise grid-12 !gap-y-4 border-t border-border py-10 sm:py-12" style={nth(i % 2)}>
                <DisplayHeading as="h2" size="title" className="lg:col-span-4">
                  {s.heading}
                </DisplayHeading>
                <div className="space-y-4 text-lead text-foreground/85 lg:col-span-8">
                  {s.body.map((p) => (
                    <p key={p} className="max-w-[62ch] [text-wrap:pretty]">
                      {p}
                    </p>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Band>

        <Band tone="lilac" stand>
          <BandHead title={uc.principle} />
          <Figures label="In numbers" size="sm" className="sm:grid-cols-1 lg:grid-cols-3" items={uc.metrics.map((m) => ({ value: m.value, label: m.label, note: m.note }))} />
        </Band>

        <Band>
          <Split title="Read on, or try it.">
            <ul className="border-t border-border">
              {uc.products.map((p, i) => (
                <li key={p.name} className="rise border-b border-border" style={nth(i)}>
                  <ProductLink p={p} />
                </li>
              ))}
            </ul>
            <div data-dev>
              <Fold title="For developers">
                {uc.dev.map((p) => (
                  <p key={p} className="mb-4 last:mb-0">
                    {p}
                  </p>
                ))}
              </Fold>
            </div>
          </Split>
        </Band>

        <Band tone="sand" stand>
          <BandHead title="Six more stories." />
          <Shelf from="right" label="More stories">
            {more.map((u) => (
              <StoryBlock key={u.slug} u={u} />
            ))}
          </Shelf>
        </Band>
      </main>
      <SiteFooter call={{ title: 'Put this check in your product.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}
