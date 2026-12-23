import { Link, useParams } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import StoryGate, { type StoryEnd } from '../components/product/StoryGate'
import { Figures } from '../components/site/Figures'
import PageStage from '../components/site/PageStage'
import { Block, Shelf } from '../components/site/Shelf'
import { DisplayHeading } from '../components/ui/display'
import { SectionShell } from '../components/ui/section'
import { getUseCase, USE_CASES, type UseCaseProduct } from '../lib/usecases'
import { usePageMeta } from '../lib/head'
import NotFound from './NotFound'

/**
 * /use-cases/<slug>: one payment, told as a short story.
 *
 * The agent about to pay stands in the header, the gate stands
 * beside the text and shows how this story ends, and three facts of it stand on the rail after. The words come
 * from lib/usecases.ts; only the ending on the gate is written here.
 */
const GO: StoryEnd = { state: 'ok', words: 'OK to pay' }
const ENDS: Record<string, StoryEnd> = {
  // Over the owner's approval line: nothing is wrong, a person has to say yes.
  'gpu-hours-rented-by-agent': { state: 'careful', words: 'Waits for your yes' },
  // The budget is used up, so the next call is refused.
  'pay-per-inference': { state: 'stop', words: 'Budget is used up' },
}

/** A row of blocks reads as a skyline, not as six equal cards. On a phone they are one low column. */
const LOOK = [
  { tone: 'ink', rise: 'min-h-[176px] md:min-h-[290px]' },
  { tone: 'card', rise: 'min-h-[176px] md:min-h-[230px]' },
  { tone: 'sand', rise: 'min-h-[176px] md:min-h-[260px]' },
  { tone: 'card', rise: 'min-h-[176px] md:min-h-[240px]' },
  { tone: 'sand', rise: 'min-h-[176px] md:min-h-[290px]' },
  { tone: 'ink', rise: 'min-h-[176px] md:min-h-[250px]' },
] as const

const chip = 'inline-flex min-h-11 items-center gap-2 rounded-full bg-foreground/[0.07] px-4 text-[15px] font-medium transition-colors duration-150 hover:bg-foreground/[0.13] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

function ProductLink({ p }: { p: UseCaseProduct }) {
  if (p.external || p.href.startsWith('http')) {
    return (
      <a href={p.href} target="_blank" rel="noopener noreferrer" className={chip}>
        {p.name} <ArrowUpRight size={15} aria-hidden="true" />
      </a>
    )
  }
  return (
    <Link to={p.href} className={chip}>
      {p.name} <ArrowRight size={15} aria-hidden="true" />
    </Link>
  )
}

export default function UseCase() {
  const { slug } = useParams()
  const uc = slug ? getUseCase(slug) : undefined

  // Runs before the redirect below because a hook cannot be called conditionally. On an
  // unknown slug the fallback values are never seen: the component redirects on this render.
  usePageMeta({
    title: uc ? `${uc.title} · A-Identity` : 'Use cases · A-Identity',
    description: uc?.teaser,
    canonical: uc ? `https://a-identity.xyz/use-cases/${uc.slug}` : undefined,
  })

  if (!uc) return <NotFound />

  const more = USE_CASES.filter((u) => u.slug !== uc.slug)

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage title={uc.title} lede={uc.teaser} prop={{ object: 'agent' }} />

        <section className="w-full bg-background px-5 py-12 text-foreground sm:px-8 sm:py-20">
          <div className="mx-auto max-w-[1160px]">
            <StoryGate key={uc.slug} sections={uc.sections} end={ENDS[uc.slug] ?? GO} />
          </div>
        </section>

        <SectionShell size="tight">
          <Figures label="In numbers" size="sm" items={uc.metrics.map((m) => ({ value: m.value, label: m.label, note: m.note }))} />
        </SectionShell>

        <SectionShell size="tight">
          <p className="max-w-[26ch] text-[clamp(1.625rem,1.2rem+1.8vw,2.625rem)] font-semibold leading-[1.14] tracking-[-0.028em] [text-wrap:balance]">{uc.principle}</p>
          <h2 className="mt-10 text-[15px] font-medium text-foreground/75">What this story uses</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {uc.products.map((p) => (
              <ProductLink key={p.name} p={p} />
            ))}
          </div>
        </SectionShell>

        <SectionShell className="pb-8 sm:pb-8">
          <DisplayHeading>Six more stories.</DisplayHeading>
          <Shelf className="mt-12" label="More use cases">
            {more.map((u, i) => (
              <Block key={u.slug} tone={LOOK[i % LOOK.length].tone} height="auto" className={LOOK[i % LOOK.length].rise} title={u.title} to={`/use-cases/${u.slug}`} more="Read it" />
            ))}
          </Shelf>
        </SectionShell>
      </main>
      <SiteFooter call={{ title: 'Run this with your own agent.', text: 'Register it, set the permissions, and watch it in Agent House. Arc testnet, real rails, and you decide.', to: '/login', label: 'Get an ID' }} />
    </ThemeScope>
  )
}
