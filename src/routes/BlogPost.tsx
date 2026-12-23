import { useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Languages, Link2 } from 'lucide-react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import { Shelf } from '../components/site/Shelf'
import { SectionShell } from '../components/ui/section'
import { DisplayHeading } from '../components/ui/display'
import { Button } from '../components/ui/button'
import { CoverScene } from '../components/BlogCover'
import { PostBlock } from '../components/blog/PostBlock'
import { ReadingRail } from '../components/blog/ReadingRail'
import { coverOf, holdsToken, TONE } from '../components/blog/covers'
import { getPost, POSTS, localized, hasTranslation, postPath, alternatesFor, type BlogPost as Post, type Lang } from '../lib/blog'
import { t } from '../lib/blog-strings'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'

/**
 * One post, laid out for reading: its scene stands on the rail in the header, the text runs in
 * one column, and on a wide screen its headings are stops on an upright rail beside it.
 */
const CALL = {
  en: { title: 'Check before you pay.', label: 'Check now', second: 'Get your Agent ID', inPost: 'In this post' },
  tr: { title: 'Ödemeden önce kontrol edin.', label: 'Kontrol et', second: 'Ajan kimliğini al', inPost: 'Bu yazıda' },
} as const

/** Code marks, hashes and our own addresses in the plain text of a post. A long hash is set in
 *  mono and may break anywhere, so it never makes the page wider than a phone. */
const MARKED = /(`[^`]+`|\b0x[0-9a-fA-F]{16,}\b|\b[A-Z0-9]{40,}\b|\ba-identity\.xyz\/[a-z/]*[a-z])/g
function words(text: string): ReactNode[] {
  return text.split(MARKED).map((part, i) =>
    i % 2 && part.startsWith('a-identity.xyz') ? (
      <Link key={i} to={part.slice('a-identity.xyz'.length)} className="whitespace-nowrap underline decoration-foreground/40 underline-offset-4 hover:decoration-current">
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
    title: post ? `${localized(post, lang).title} · ${t(lang).metaSuffix}` : t(lang).blogTitle,
    description: post ? localized(post, lang).excerpt : undefined,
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
          description: localized(post, lang).excerpt,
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
  const C = CALL[lang]
  const view = localized(post, lang)
  const other: Lang = lang === 'tr' ? 'en' : 'tr'
  const { scene, tone } = coverOf(post)
  const stops = useMemo(() => view.sections.map((s, i) => ({ id: `part-${i + 1}`, label: s.heading })), [view])

  // The same topic first, then the newest of the rest.
  const more = POSTS.filter((p) => p.slug !== post.slug && hasTranslation(p, lang) && p.chain === post.chain)
    .concat(POSTS.filter((p) => p.slug !== post.slug && hasTranslation(p, lang) && p.chain !== post.chain))
    .slice(0, 3)

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main lang={lang}>
        <PageStage
          above={
            <Link to={lang === 'tr' ? '/tr/blog' : '/blog'} className="-ml-1 inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-base text-foreground/75 transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft size={17} aria-hidden="true" />
              {L.blog}, {view.chain}
            </Link>
          }
          title={<span className="block max-w-[21ch] text-[0.82em] leading-[1.06]">{view.title}</span>}
          coin={!holdsToken(scene)}
          prop={{
            node: (
              <div className={cn('relative h-[250px] w-full overflow-hidden rounded-t-[28px] sm:h-[320px] sm:w-[400px] sm:rounded-t-[36px] lg:h-[380px] lg:w-[440px]', TONE[tone])}>
                <CoverScene scene={scene} className="cover-scene-header !absolute inset-x-0 bottom-0" />
              </div>
            ),
          }}
        >
          <p className="text-base text-foreground/75">
            {post.date}, {view.readingTime}
          </p>
          {hasTranslation(post, other) && (
            <Button asChild variant="secondary" className="mt-5">
              <Link to={postPath(post.slug, other)} hrefLang={other} lang={other}>
                <Languages size={17} aria-hidden="true" />
                {other === 'tr' ? L.readInTurkish : L.readInEnglish}
              </Link>
            </Button>
          )}
        </PageStage>

        <div className="mx-auto grid max-w-[1224px] gap-x-20 px-5 pb-20 pt-10 sm:px-8 sm:pb-28 sm:pt-16 lg:grid-cols-[264px_minmax(0,640px)]">
          <div className="hidden lg:block">
            <ReadingRail stops={stops} label={C.inPost} className="no-scrollbar sticky top-[108px] max-h-[calc(100svh-140px)] overflow-y-auto" />
          </div>

          <article className="min-w-0 [overflow-wrap:break-word]">
            <p className="text-[clamp(1.25rem,1.14rem+0.5vw,1.5rem)] font-medium leading-[1.42] tracking-[-0.014em]">{view.excerpt}</p>
            {view.sections.map((s, i) => (
              <section key={s.heading} aria-labelledby={`part-${i + 1}`} className="mt-14">
                <h2 id={`part-${i + 1}`} className="text-[clamp(1.625rem,1.4rem+0.9vw,2.125rem)] font-semibold leading-[1.14] tracking-[-0.028em] [text-wrap:balance]">
                  {s.heading}
                </h2>
                {s.body.map((p, k) => (
                  <p key={k} className="mt-5 text-lg leading-[1.68] text-foreground/85 sm:text-[19px]">
                    {words(p)}
                  </p>
                ))}
              </section>
            ))}

            <div className="mt-16 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-t border-foreground/15 pt-6">
              <p className="text-base">
                <span className="font-medium">{post.author.name}</span>
                <span className="text-foreground/75">, {post.author.role}</span>
              </p>
              <ShareRow title={view.title} lang={lang} />
            </div>
          </article>
        </div>

        <SectionShell size="tight">
          <DisplayHeading>{L.keepReading}</DisplayHeading>
          <Shelf cols={3} className="mt-10" label={L.keepReading}>
            {more.map((p, i) => (
              <PostBlock key={p.slug} post={p} lang={lang} as="h3" shape={(['low', 'tall', 'mid'] as const)[i]} className={i === 2 ? 'md:max-lg:col-span-2' : undefined} />
            ))}
          </Shelf>
        </SectionShell>
      </main>
      <SiteFooter call={{ title: C.title, to: '/check', label: C.label, second: { href: '/login', label: C.second } }} />
    </ThemeScope>
  )
}

const round = 'grid h-11 w-11 place-items-center rounded-full text-[15px] font-semibold text-foreground/80 transition-colors hover:bg-foreground/[0.08] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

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
      <span className="mr-2 text-base text-foreground/75">{L.share}</span>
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
