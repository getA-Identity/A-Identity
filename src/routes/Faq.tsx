import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Search, X } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ScrollTopButton from '../components/layout/ScrollTopButton'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import StopsNav from '../components/site/StopsNav'
import { Band, BandHead, Split, nth, type Tone } from '../components/site/Band'
import { Fold, Folds } from '../components/site/Fold'
import { OwlOnDisc, OwlSwitch, type OwlPose } from '../components/site/Owl'
import { Coin } from '../components/site/Rail'
import { Ring } from '../components/site/Ring'
import { Shelf } from '../components/site/Shelf'
import { Button } from '../components/ui/button'
import { GROUPS, FAQ_ITEMS, PRINCIPLE, faqSlug, plainAnswer, type Item } from '../lib/faq'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'
import { LANDING_FAQ } from '../components/sections/LandingFaq'
import '../styles/reading.css'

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
              <span aria-hidden="true" className="mt-[0.62em] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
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

/** The row of stops has room for a word or two. Longer names are shortened there. */
const SHORT: Record<string, string> = { 'trust-and-permissions': 'Trust', 'wallets-and-keys': 'Wallets', 'current-status': 'Status', 'before-you-connect-an-agent': 'Connecting' }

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

/** The objections: the group that gets the ink floor. */
const LAST = faqSlug(OBJECTIONS.category)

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

  // The groups stand on cream and white in turn, counted over the ones on show; the last one is the
  // ink floor. A group with no answer keeps its place in the page, on a ground no neighbour has.
  const floors = useMemo(() => {
    let n = 0
    return SECTIONS.map((section) => {
      const here = section.entries.filter((e) => hits.has(e.id)).length
      const tone: Tone = section.id === LAST ? 'ink' : here === 0 ? 'lilac' : n++ % 2 ? 'white' : 'cream'
      return { section, here, tone }
    })
  }, [hits])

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
      <main>
        <PageStage tone="lilac"
          title="What would you like to know?"
          prop={{
            node: (
              <OwlOnDisc className="stage-rise stage-owl">
                <OwlSwitch pose={pose} poses={POSES} eager className="w-full" />
              </OwlOnDisc>
            ),
          }}
        >
          <form role="search" onSubmit={onSubmit} className="w-full max-w-[560px]">
            <label htmlFor="faq-search" className="text-small font-medium">
              Search {TOTAL} questions and their answers
            </label>
            <div className="mt-2 flex items-center gap-1.5 rounded-full bg-card p-1.5 text-card-foreground shadow-[0_1px_0_rgba(25,40,55,0.12),0_14px_34px_-14px_rgba(25,40,55,0.4)] focus-within:ring-[3px] focus-within:ring-ring">
              <Search size={19} aria-hidden="true" className="ml-4 shrink-0 text-card-foreground/75" />
              <input
                ref={field}
                id="faq-search"
                type="text"
                role="searchbox"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
                enterKeyHint="search"
                className="min-h-11 min-w-0 flex-1 bg-transparent pl-1.5 pr-1 text-body outline-hidden"
              />
              {query && (
                <button
                  type="button"
                  onClick={clear}
                  aria-label="Clear the search"
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-card-foreground/75 transition-colors duration-150 hover:bg-row hover:text-card-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="mt-4 flex min-h-11 flex-wrap items-center gap-2 text-small">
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
                      className="min-h-11 rounded-full bg-foreground/[0.07] px-4 max-[430px]:last:hidden font-medium transition-colors duration-150 hover:bg-foreground/[0.13] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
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

        {searching && hits.size === 0 && (
          <Band>
            <BandHead className="!mb-8" title={<span className="[overflow-wrap:anywhere]">No question here has &quot;{looked.trim()}&quot; in it.</span>} lede="Try one other word, or ask us." />
            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link to="/contact">Write to us</Link>
              </Button>
              <Button size="lg" variant="secondary" onClick={clear}>
                Clear the search
              </Button>
            </div>
          </Band>
        )}

        {floors.map(({ section: s, here, tone }) => {
          const ink = s.id === LAST
          return (
            <Band key={s.id} id={s.id} tone={tone} className={here === 0 ? 'hidden' : undefined}>
              <Split title={s.title} lede={searching ? `${here} of ${s.entries.length}` : (s.blurb ?? say(s.entries.length))}>
                <Folds>
                  {s.entries.map((e, i) => (
                    <Question key={e.id} entry={e} hit={hits.has(e.id)} words={words} large={ink} i={i} />
                  ))}
                </Folds>
              </Split>
            </Band>
          )
        })}

        {/* The closing principle: six questions that must have answers before an agent acts. */}
        <Band id="principle" stand label={PRINCIPLE.title}>
          <BandHead title={PRINCIPLE.title} lede={PRINCIPLE.intro} aside={<p className="max-w-[24ch] text-body font-medium lg:text-right">{PRINCIPLE.tag}</p>} />
          <Shelf cols={3} from="right" label={PRINCIPLE.intro}>
            {PRINCIPLE.questions.map((q) => (
              <li key={q}>
                <div className="asked rise tone tone-lilac flex h-full items-center justify-between gap-6 rounded-t-panel p-6 sm:min-h-[240px] sm:flex-col sm:items-start sm:p-8">
                  <h3 className="max-w-[16ch] text-title font-semibold [text-wrap:balance]">{q}</h3>
                  <Ring sizes="112px" className="w-20 shrink-0 sm:w-28">
                    <span className="asked-token block">
                      <Coin size={112} className="h-full w-full" />
                    </span>
                  </Ring>
                </div>
              </li>
            ))}
          </Shelf>
        </Band>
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

/** The words someone looked for, marked where they stand in a question. */
function Marked({ text, words }: { text: string; words: readonly string[] }) {
  if (words.length === 0) return <>{text}</>
  const parts = text.split(new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'i'))
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <mark key={i} className="rounded-md bg-row px-[0.15em] text-foreground">
            {p}
          </mark>
        ) : (
          p
        ),
      )}
    </>
  )
}

/** One line that opens. */
function Question({ entry, hit, words, large, i }: { entry: Entry; hit: boolean; words: readonly string[]; large: boolean; i: number }) {
  return (
    <div data-hit={hit && words.length > 0 ? 'yes' : undefined} className={cn('rise', !hit && 'hidden')} style={nth(Math.min(i, 5))}>
      <Fold id={entry.id} size={large ? 'default' : 'sm'} title={<Marked text={entry.q} words={words} />}>
        {entry.body}
      </Fold>
    </div>
  )
}
