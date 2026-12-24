import { useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Languages, Link2 } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import { Band, BandHead } from '../components/site/Band'
import { Fold, Folds } from '../components/site/Fold'
import { Shelf } from '../components/site/Shelf'
import { Button } from '../components/ui/button'
import { CoverScene } from '../components/BlogCover'
import { PostBlock } from '../components/blog/PostBlock'
import { ReadingRail } from '../components/blog/ReadingRail'
import { coverOf, holdsToken, isObject, type CoverTone } from '../components/blog/covers'
import { CALL } from '../components/blog/words'
import { getPost, localized, postDate, postsIn, hasTranslation, postPath, alternatesFor, type BlogPost as Post, type Lang } from '../lib/blog'
import { t } from '../lib/blog-strings'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'

/**
 * One post. The stage takes the ground of its own cover and the same scene stands on it. The text
 * runs on columns 5 to 12, and beside it, on 1 to 4, its headings are stops on an upright rail.
 * The last floor comes back to the ground of the cover, with one post in each other colour.
 */
const IN_POST = { en: 'In this post', tr: 'Bu yazıda' } as const

/** A paragraph that is a dated note about the post itself and not part of its story. */
const NOTE = /^\((Corrected|Added|\d{4}-\d{2}-\d{2} (düzeltmesi|notu))[^]*\)$/

/** Four grounds, and a floor of one of them always leaves three covers that stand out on it. */
const TONES: readonly CoverTone[] = ['ink', 'violet', 'lilac', 'sand']

/** One post in each colour that is not the floor's: the same topic first, then the newest. */
function keepReading(post: Post, lang: Lang, floor: CoverTone): Post[] {
  const others = postsIn(lang).filter((p) => p.slug !== post.slug)
  const near = others.filter((p) => p.chain === post.chain).concat(others.filter((p) => p.chain !== post.chain))
  return TONES.filter((x) => x !== floor)
    .flatMap((x) => near.find((p) => coverOf(p).tone === x) ?? [])
    .sort((a, b) => near.indexOf(a) - near.indexOf(b))
}

/** Code marks, hashes and our own addresses in the plain text of a post. A long hash is set in
 *  mono and may break anywhere, so it never makes the page wider than a phone. */
const MARKED = /(`[^`]+`|\b0x[0-9a-fA-F]{16,}\b|\b[A-Z0-9]{40,}\b|\ba-identity\.xyz\/[a-z/]*[a-z])/g
function words(text: string): ReactNode[] {
  return text.split(MARKED).map((part, i) =>
    i % 2 && part.startsWith('a-identity.xyz') ? (
      <Link key={i} to={part.slice('a-identity.xyz'.length)} data-names className="whitespace-nowrap underline decoration-foreground/40 underline-offset-4 hover:decoration-current">
        {part}
      </Link>
    ) : i % 2 ? (
      <code key={i} className="rounded-md box-decoration-clone bg-foreground/[0.06] px-[0.3em] py-[0.08em] font-mono text-[0.86em] [overflow-wrap:anywhere]">
        {part.replace(/`/g, '')}
      </code>
    ) : (
      part
    ),
  )
}

export default function BlogPost() {
  const { slug } = useParams()
  const { pathname } = useLocation()
  // The URL is the single source of truth for language. No cookie, no browser
  // sniffing: a given article must always be the same article at a given URL,
  // or the version a search engine indexed is not the one a reader is served.
  const lang: Lang = pathname.startsWith('/tr/') ? 'tr' : 'en'
  const post = slug ? getPost(slug) : undefined
  const missingTranslation = post && !hasTranslation(post, lang)

  // Falling back to English copy under a Turkish URL would be worse than a
  // redirect: duplicate content under two languages is the exact thing hreflang
  // exists to prevent, and it costs both pages their standing.
  usePageMeta({
    title: post ? `${localized(post, lang).title} | ${t(lang).metaSuffix}` : t(lang).blogTitle,
    description: post ? localized(post, lang).description : undefined,
    canonical: post ? `https://a-identity.xyz${postPath(post.slug, lang)}` : undefined,
    lang,
    alternates: post ? alternatesFor(post) : undefined,
    // BlogPosting structured data, per rendered language. The publisher is an @id
    // reference into the site-wide @graph that index.html ships on every page, so the
    // Organization node is defined once rather than duplicated here. Dates in blog.ts
    // are human-formatted; schema.org wants ISO 8601, hence the conversion, and an
    // unparseable date yields no datePublished rather than an invalid one.
    jsonLd: post
      ? {
          '@context': 'https://schema.org',
          '@type': 'BlogPosting',
          headline: localized(post, lang).title,
          description: localized(post, lang).description,
          inLanguage: lang,
          ...(Number.isFinite(new Date(post.date).getTime())
            ? { datePublished: new Date(post.date).toISOString().slice(0, 10) }
            : {}),
          author: { '@type': 'Person', name: post.author.name, jobTitle: post.author.role },
          publisher: { '@id': 'https://a-identity.xyz/#organization' },
          mainEntityOfPage: `https://a-identity.xyz${postPath(post.slug, lang)}`,
          url: `https://a-identity.xyz${postPath(post.slug, lang)}`,
        }
      : undefined,
  })

  if (!post) return <Navigate to={lang === 'tr' ? '/tr/blog' : '/blog'} replace />
  if (missingTranslation) return <Navigate to={`/blog/${post.slug}`} replace />
  return <Article key={`${lang}-${post.slug}`} post={post} lang={lang} />
}

function Article({ post, lang }: { post: Post; lang: Lang }) {
  const L = t(lang)
  const view = localized(post, lang)
  const other: Lang = lang === 'tr' ? 'en' : 'tr'
  const { scene, tone } = coverOf(post)
  const stops = useMemo(() => view.sections.map((s, i) => ({ id: `part-${i + 1}`, label: s.heading })), [view])

  // The page ends on the ground it began on. Violet is the one exception: the call that follows
  // is violet already.
  const floor: CoverTone = tone === 'violet' ? 'sand' : tone
  const more = keepReading(post, lang, floor)
  // Two sizes of the scale, so that a long title keeps to three lines and the rail to its place.
  const long = view.title.length > 50

  return (
    <ThemeScope className="min-h-screen">
      <main lang={lang}>
        <PageStage
          tone={tone}
          above={
            <Link to={lang === 'tr' ? '/tr/blog' : '/blog'} className="-ml-1 inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-foreground/80 transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft size={17} aria-hidden="true" />
              {L.blog}, {view.chain}
            </Link>
          }
          title={long ? <span className="block text-section">{view.title}</span> : view.title}
          coin={!holdsToken(scene)}
          prop={isObject(scene) ? { object: scene } : { node: <CoverScene scene={scene} className="cover-scene-stage cover-block stage-rise w-full" /> }}
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {hasTranslation(post, other) && (
              <Button asChild variant="secondary">
                <Link to={postPath(post.slug, other)} hrefLang={other} lang={other}>
                  <Languages size={17} aria-hidden="true" />
                  {other === 'tr' ? L.readInTurkish : L.readInEnglish}
                </Link>
              </Button>
            )}
            <p className="text-small text-foreground/80">
              {postDate(post, lang)}, {view.readingTime}
            </p>
          </div>
        </PageStage>

        <Band as="div">
          <div className="grid-12">
            <div className="hidden lg:col-span-4 lg:block" data-dev={post.forDevelopers}>
              <ReadingRail stops={stops} label={IN_POST[lang]} className="no-scrollbar sticky top-[104px] max-h-[calc(100svh-140px)] overflow-y-auto pr-6" />
            </div>

            <article className="min-w-0 [overflow-wrap:break-word] lg:col-span-8">
              {/* The whole post in a few plain sentences, for whoever does not need the rest. */}
              <div className="rounded-panel bg-card p-6 sm:p-8">
                <p className="text-sub font-semibold">{L.inShort}</p>
                <p className="mt-3 max-w-[60ch] text-lead">{view.excerpt}</p>
              </div>
              {post.forDevelopers && <p className="mt-6 text-small text-foreground/80">{L.forDevelopers}</p>}

              <Folds className="mt-8 lg:hidden">
                <Fold size="sm" title={IN_POST[lang]}>
                  <ol className="-mt-2" data-dev={post.forDevelopers}>
                    {stops.map((s) => (
                      <li key={s.id}>
                        <a href={`#${s.id}`} className="flex min-h-11 items-center rounded-lg underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                          {s.label}
                        </a>
                      </li>
                    ))}
                  </ol>
                </Fold>
              </Folds>

              {view.sections.map((s, i) => (
                <section key={s.heading} aria-labelledby={`part-${i + 1}`} data-dev={post.forDevelopers} className="mt-12 sm:mt-16">
                  <span aria-hidden="true" className={cn('draw-line mb-8 block h-px bg-foreground/20', i === 0 && 'max-lg:hidden')} />
                  <h2 id={`part-${i + 1}`} className="rise max-w-[28ch] text-title font-semibold [text-wrap:balance]">
                    {s.heading}
                  </h2>
                  {s.body.map((p, k) => (
                    <p key={k} className={cn('max-w-[68ch] text-body', NOTE.test(p) ? 'mt-6 rounded-card bg-row p-6 font-medium' : 'mt-5 text-foreground/85')}>
                      {words(NOTE.test(p) ? p.slice(1, -1) : p)}
                    </p>
                  ))}
                </section>
              ))}

              <div className="rise mt-16 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-panel bg-card px-6 py-5 text-body sm:px-8">
                <p className="font-medium">{post.author.name}</p>
                <ShareRow title={view.title} lang={lang} />
              </div>
            </article>
          </div>
        </Band>

        <Band tone={floor} stand>
          <BandHead title={L.keepReading} />
          <Shelf cols={3} label={L.keepReading} from="right">
            {more.map((p, i) => (
              <PostBlock key={p.slug} post={p} lang={lang} as="h3" className={i === 2 ? 'md:max-lg:col-span-2' : undefined} />
            ))}
          </Shelf>
        </Band>
      </main>
      <SiteFooter call={CALL[lang]} />
    </ThemeScope>
  )
}

const round = 'grid h-11 w-11 place-items-center rounded-full text-small font-semibold text-foreground/80 transition-colors hover:bg-foreground/[0.08] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

/** Copy-link plus X and LinkedIn share intents, on the canonical site origin. The page's own
 *  origin would be the prerender server's while the snapshot is taken, and hydration keeps
 *  the attribute it finds, so a shared link would point at localhost. */
function ShareRow({ title, lang }: { title: string; lang: Lang }) {
  const L = t(lang)
  const { pathname } = useLocation()
  const [copied, setCopied] = useState(false)
  const url = `https://a-identity.xyz${pathname}`

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <div className="-mr-2 flex items-center gap-1">
      <span className="mr-2 text-foreground/75">{L.share}</span>
      <button type="button" onClick={copy} aria-label={L.copyLink} className={round}>
        {copied ? <Check size={18} className="text-ok" aria-hidden="true" /> : <Link2 size={18} aria-hidden="true" />}
      </button>
      <a href={`https://x.com/intent/post?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer" aria-label={L.shareOnX} className={round}>
        X
      </a>
      <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer" aria-label={L.shareOnLinkedIn} className={round}>
        in
      </a>
    </div>
  )
}
