import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ScrollTopButton from '../components/layout/ScrollTopButton'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import StopsNav from '../components/site/StopsNav'
import { Fold, Folds } from '../components/site/Fold'
import { OwlOnDisc, OwlSwitch, type OwlPose } from '../components/site/Owl'
import { Rail } from '../components/site/Rail'
import { Ring } from '../components/site/Ring'
import { Button } from '../components/ui/button'
import { DisplayHeading } from '../components/ui/display'
import { GROUPS, FAQ_ITEMS, PRINCIPLE, faqSlug, plainAnswer, type Item } from '../lib/faq'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'
import { LANDING_FAQ } from '../components/sections/LandingFaq'

/**
 * Every question the site answers, on one page you can search.
 *
 * The questions are lines that open. The answers are in the page from the start, inside the
 * browser's own <details>, so a search engine, an answer engine, the browser's find command and
 * a link to one question all reach them without a script having to run first. The FAQPage data in
 * the head carries the same answers as plain text.
 *
 * The content is not authored here. The groups come from lib/faq and the closing set from the
 * landing component, so the two pages can never disagree.
 */

const CANONICAL = 'https://a-identity.xyz/faq'

/** The landing's objections, presented as a closing group rather than dropped. */
const OBJECTIONS = {
  category: 'Before You Connect an Agent',
  blurb: 'The questions worth asking before anything moves money on your behalf.',
}

/** The group names are written in title case at the source; a page heading reads as a sentence. */
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase()

type Entry = { id: string; q: string; body: ReactNode; text: string }
type Section = { id: string; title: string; blurb?: string; entries: Entry[] }

function Answer({ item }: { item: Item }) {
  return (
    <>
      <p>{item.a}</p>
      {item.bullets && (
        <ul className="mt-3 space-y-1.5">
          {item.bullets.map((b) => (
            <li key={b} className="flex gap-3">
              <span aria-hidden="true" className="mt-[0.62em] h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/45" />
              {b}
            </li>
          ))}
        </ul>
      )}
      {item.after && <p className="mt-3">{item.after}</p>}
      {item.tag && <p className="mt-3 font-medium text-foreground">{item.tag}</p>}
    </>
  )
}

/** The row of stops has room for a word or two. These two names are shortened there. */
const SHORT: Record<string, string> = { 'trust-and-permissions': 'Trust', 'before-you-connect-an-agent': 'Before you connect' }

const SECTIONS: readonly Section[] = [
  ...GROUPS.map((g) => ({
    id: faqSlug(g.category),
    title: sentence(g.category),
    entries: g.items.map((item) => ({ id: faqSlug(item.q), q: item.q, body: <Answer item={item} />, text: `${item.q} ${plainAnswer(item)}`.toLowerCase() })),
  })),
  {
    id: faqSlug(OBJECTIONS.category),
    title: sentence(OBJECTIONS.category),
    blurb: OBJECTIONS.blurb,
    entries: LANDING_FAQ.map((item) => ({ id: faqSlug(item.q), q: item.q, body: <p>{item.a}</p>, text: `${item.q} ${item.plain}`.toLowerCase() })),
  },
]

const TOTAL = FAQ_ITEMS.length + LANDING_FAQ.length

/** Words people come with. Each one is only typed into the field for them. */
const TRY = ['cost', 'keys', 'limits', 'mainnet'] as const

const POSES: readonly OwlPose[] = ['thinking', 'ok', 'resting']

const say = (n: number) => (n === 1 ? '1 question' : `${n} questions`)

export default function Faq() {
  usePageMeta({
    title: 'FAQ · A-Identity',
    description: `${TOTAL} questions on agent identity, KYA verification, ERC-8004, x402 payments and the limits an agent runs inside. Every answer in full, on one page you can search.`,
    canonical: CANONICAL,
    // FAQPage covering every question on the page, reference set and objections alike. The
    // site lost this entirely when the FAQ was unmounted from the landing on 25 July.
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${CANONICAL}#faq`,
      url: CANONICAL,
      mainEntity: [
        ...FAQ_ITEMS.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: plainAnswer(item) },
        })),
        ...LANDING_FAQ.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: item.plain },
        })),
      ],
    },
  })

  const [query, setQuery] = useState('')
  const field = useRef<HTMLInputElement>(null)

  // Every word has to be somewhere in the question or its answer. Plain text, nothing clever.
  const looked = useDeferredValue(query)
  const words = useMemo(() => looked.toLowerCase().split(/\s+/).filter(Boolean), [looked])
  const searching = words.length > 0
  const hits = useMemo(() => new Set(SECTIONS.flatMap((s) => s.entries).filter((e) => words.every((w) => e.text.includes(w))).map((e) => e.id)), [words])
  const stops = useMemo(() => SECTIONS.filter((s) => s.entries.some((e) => hits.has(e.id))).map((s) => ({ id: s.id, label: SHORT[s.id] ?? s.title })), [hits])

  // The owl thinks while someone types and answers when they stop.
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    if (!query) return
    setTyping(true)
    const t = window.setTimeout(() => setTyping(false), 420)
    return () => window.clearTimeout(t)
  }, [query])
  const pose: OwlPose = !searching || typing ? 'thinking' : hits.size > 0 ? 'ok' : 'resting'

  // Every question has its own address, so a link can open the page on one answer. The answer is
  // opened first and then brought into view; a link clicked twice works twice.
  const { hash, key } = useLocation()
  useEffect(() => {
    if (!hash) return
    setQuery('')
    const frame = window.requestAnimationFrame(() => {
      const el = document.getElementById(hash.slice(1))
      if (el instanceof HTMLDetailsElement) el.open = true
      el?.scrollIntoView()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [hash, key])

  /** Enter goes to the first answer and opens it. */
  const onSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault()
      if (!searching) return
      const first = document.querySelector<HTMLDetailsElement>('[data-hit="yes"] details')
      if (!first) return
      first.open = true
      first.querySelector('summary')?.focus({ preventScroll: true })
      first.scrollIntoView({ block: 'center' })
    },
    [searching],
  )
  const clear = () => {
    setQuery('')
    field.current?.focus()
  }

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main>
        <PageStage
          title="What would you like to know?"
          prop={{
            node: (
              <OwlOnDisc className="-mb-[5px] w-[230px] sm:w-[300px] lg:w-[380px]">
                <OwlSwitch pose={pose} poses={POSES} eager className="w-full" />
              </OwlOnDisc>
            ),
          }}
        >
          <form role="search" onSubmit={onSubmit} className="w-full max-w-[560px]">
            <label htmlFor="faq-search" className="text-[17px] text-foreground/80">
              Search {TOTAL} questions and their answers
            </label>
            <div className="mt-3 flex items-center gap-1.5 rounded-full bg-white p-1.5 text-ink shadow-[0_1px_0_rgba(25,40,55,0.12),0_14px_34px_-14px_rgba(25,40,55,0.4)] focus-within:ring-[3px] focus-within:ring-accent dark:focus-within:ring-[#a884ff]">
              <Search size={19} aria-hidden="true" className="ml-4 shrink-0 text-ink/70" />
              <input
                ref={field}
                id="faq-search"
                type="text"
                role="searchbox"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
                enterKeyHint="search"
                className="min-h-11 min-w-0 flex-1 bg-transparent pl-1.5 pr-1 text-[17px] text-ink outline-hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={clear}
                  aria-label="Clear the search"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink/70 transition-colors duration-150 hover:bg-ink/[0.07] hover:text-ink focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="mt-4 flex min-h-11 flex-wrap items-center gap-2 text-[15px]">
              {searching ? (
                <p className="text-foreground/80">
                  {hits.size > 0 ? `${say(hits.size)} below.` : 'Nothing found.'}
                  {hits.size > 0 && <span className="hidden sm:inline">{hits.size === 1 ? ' Press Enter to open it.' : ' Press Enter to open the first one.'}</span>}
                </p>
              ) : (
                <>
                  <span className="mr-1 text-foreground/75">Try</span>
                  {TRY.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setQuery(w)}
                      className="min-h-11 rounded-full bg-foreground/[0.07] px-4 font-medium transition-colors duration-150 hover:bg-foreground/[0.13] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {w}
                    </button>
                  ))}
                </>
              )}
            </div>
            <p className="sr-only" aria-live="polite">
              {searching && !typing ? (hits.size > 0 ? `${say(hits.size)} found` : 'Nothing found') : ''}
            </p>
          </form>
        </PageStage>

        {stops.length > 0 && <StopsNav stops={stops} label="Groups of questions" />}

        <div className="mx-auto max-w-[1224px] px-5 pb-20 sm:px-8 sm:pb-28">
          {searching && hits.size === 0 && (
            <div className="py-16 sm:py-24">
              <DisplayHeading size="section" className="max-w-[24ch] [overflow-wrap:anywhere]">
                No question here has &quot;{looked.trim()}&quot; in it.
              </DisplayHeading>
              <p className="mt-4 max-w-[52ch] text-[17px] leading-relaxed text-foreground/75">Try one other word, or ask us.</p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Button asChild size="lg">
                  <Link to="/contact">Write to us</Link>
                </Button>
                <Button size="lg" variant="secondary" onClick={clear}>
                  Clear the search
                </Button>
              </div>
            </div>
          )}

          {SECTIONS.map((s) => {
            const here = s.entries.filter((e) => hits.has(e.id)).length
            return (
              <section key={s.id} id={s.id} hidden={here === 0} className={cn('gap-x-14 gap-y-5 lg:grid-cols-[minmax(0,0.6fr)_minmax(0,1.4fr)]', here === 0 ? 'hidden' : 'grid', searching ? 'pt-12 sm:pt-16' : 'pt-16 sm:pt-24')}>
                <div className="self-start lg:sticky lg:top-[148px]">
                  <h2 className="max-w-[12ch] text-[clamp(1.75rem,1.45rem+1.2vw,2.375rem)] font-semibold leading-[1.08] tracking-[-0.028em]">{s.title}</h2>
                  {s.blurb && !searching && <p className="mt-3 max-w-[30ch] text-[17px] leading-snug text-foreground/75">{s.blurb}</p>}
                  {searching && <p className="mt-2 text-[15px] text-foreground/75">{`${here} of ${s.entries.length}`}</p>}
                </div>
                <Folds className="max-w-[728px] self-start">
                  {s.entries.map((e) => (
                    <Question key={e.id} entry={e} hit={hits.has(e.id)} searching={searching} />
                  ))}
                </Folds>
              </section>
            )
          })}
        </div>

        {/* The closing principle: six questions that must have answers before an agent acts. */}
        <section aria-labelledby="principle" className="relative overflow-x-clip">
          <div className="mx-auto max-w-[1224px] px-3 sm:px-8">
            <div className="grid gap-x-14 gap-y-8 rounded-t-[32px] bg-ink px-6 pb-10 pt-10 text-cream sm:rounded-t-[36px] sm:px-12 sm:pb-14 sm:pt-14 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
              <div className="flex flex-col">
                <h2 id="principle" className="max-w-[14ch] text-[clamp(1.875rem,1.35rem+2.1vw,3rem)] font-semibold leading-[1.06] tracking-[-0.03em]">
                  {PRINCIPLE.title}
                </h2>
                <p className="mt-4 max-w-[34ch] text-[17px] leading-relaxed text-cream/85">{PRINCIPLE.intro}</p>
                <p className="mt-auto hidden pt-8 text-[17px] text-cream/85 lg:block">{PRINCIPLE.tag}</p>
              </div>
              <ol className="divide-y divide-white/15">
                {PRINCIPLE.questions.map((q) => (
                  <li key={q} className="flex items-center gap-4 py-3.5 text-[clamp(1.125rem,1.05rem+0.4vw,1.375rem)] font-medium leading-snug tracking-[-0.012em]">
                    <Ring sizes="32px" className="w-8 shrink-0" />
                    {q}
                  </li>
                ))}
              </ol>
              <p className="text-[17px] text-cream/85 lg:hidden">{PRINCIPLE.tag}</p>
            </div>
          </div>
          <Rail height={20} />
          <div className="h-8" />
        </section>
      </main>
      <ScrollTopButton />
      <SiteFooter
        call={{
          title: 'Not answered here?',
          text: 'Write to us. A person on the team reads it.',
          to: '/contact',
          label: 'Ask your question',
          second: { href: '/login', label: 'Get your agent ID' },
        }}
      />
    </ThemeScope>
  )
}

/** One line. Its links are inside a sentence, so on the dark page they take the lighter violet. */
function Question({ entry, hit, searching }: { entry: Entry; hit: boolean; searching: boolean }) {
  return (
    <div data-hit={hit && searching ? 'yes' : undefined} className={cn('dark:[&_a]:text-[#b79cff]', !hit && 'hidden')}>
      <Fold id={entry.id} size="sm" title={entry.q}>
        {entry.body}
      </Fold>
    </div>
  )
}
