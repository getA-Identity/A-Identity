import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Languages } from 'lucide-react'
import SiteHeader from '../components/site/SiteHeader'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import { Shelf } from '../components/site/Shelf'
import { Coin } from '../components/site/Rail'
import { SectionShell } from '../components/ui/section'
import { Button } from '../components/ui/button'
import { CoverScene } from '../components/BlogCover'
import { PostBlock, type BlockShape } from '../components/blog/PostBlock'
import { coverOf, holdsToken, TONE } from '../components/blog/covers'
import { postsIn, localized, postPath, type BlogPost, type Lang } from '../lib/blog'
import { t } from '../lib/blog-strings'
import { usePageMeta } from '../lib/head'
import { cn } from '../lib/utils'

/**
 * The blog: the newest post stands large in the header, the others stand on the rail below it
 * as blocks of different heights, each with its own small scene (components/BlogCover).
 */
const WORDS = {
  en: { all: 'All', topics: 'Browse by topic', newest: 'Newest', shown: (n: number) => `${n} ${n === 1 ? 'post' : 'posts'}` },
  tr: { all: 'Tümü', topics: 'Konuya göre', newest: 'En yeni', shown: (n: number) => `${n} yazı` },
} as const

/** The topics that exist in this language, so a Turkish reader is never offered an empty one. */
const topicsFor = (lang: Lang) => Array.from(new Set(postsIn(lang).map((p) => localized(p, lang).chain)))

const THREE: readonly (readonly BlockShape[])[] = [
  ['tall', 'low', 'mid'],
  ['low', 'mid', 'tall'],
  ['mid', 'tall', 'low'],
]

/** Rows of three and of two in turn, with a wide block in every row of two and never a hole at the end. */
function shapes(n: number): BlockShape[] {
  const out: BlockShape[] = []
  if (n === 1) return ['wide']
  let left = n
  let row = 0
  while (left > 0) {
    const want = row % 2 ? 2 : 3
    const take = left === 4 || left === 2 ? 2 : left === 3 ? 3 : left - want === 1 ? 5 - want : want
    if (take === 2) out.push(...((row % 4 === 1 ? ['wide', 'tall'] : ['tall', 'wide']) as BlockShape[]))
    else out.push(...THREE[row % 3])
    left -= take
    row += 1
  }
  return out
}

function Newest({ post, lang, label }: { post: BlogPost; lang: Lang; label: string }) {
  const view = localized(post, lang)
  const { scene, tone } = coverOf(post)
  return (
    <div className="flex w-full items-end gap-8 lg:pt-12">
      {!holdsToken(scene) && <Coin size={84} eager className="stage-coin mb-[-3px] hidden shrink-0 xl:block" />}
      <Link
        to={postPath(post.slug, lang)}
        className={cn('cover-block group relative flex w-full flex-col overflow-hidden rounded-t-[30px] focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:rounded-t-[36px] lg:w-[520px] xl:w-[660px]', TONE[tone])}
      >
        <span className="relative z-10 block px-7 pt-7 sm:px-10 sm:pt-10">
          <span className="block text-[15px] opacity-85">
            {label}, {post.date}
          </span>
          <h2 className="mt-3 max-w-[24ch] text-[clamp(1.625rem,1.1rem+1.6vw,2.375rem)] font-semibold leading-[1.08] tracking-[-0.032em] [text-wrap:balance] underline-offset-[6px] group-hover:underline group-hover:decoration-2">{view.title}</h2>
          <span className="mt-4 block text-[15px] opacity-85">
            {view.chain}, {view.readingTime}
          </span>
        </span>
        <CoverScene scene={scene} className="cover-scene-newest w-full" />
      </Link>
    </div>
  )
}

export default function Blog() {
  const { pathname } = useLocation()
  const lang: Lang = pathname.startsWith('/tr/') ? 'tr' : 'en'
  const L = t(lang)
  const W = WORDS[lang]
  const topics = useMemo(() => topicsFor(lang), [lang])
  // null is "all". Both languages share this component, so a topic that does not exist in the
  // language just switched to falls back to all instead of showing nothing.
  const [picked, setPicked] = useState<string | null>(null)
  const [moved, setMoved] = useState(false)
  const topic = picked && topics.includes(picked) ? picked : null

  usePageMeta({
    title: `${L.blogTitle} · A-Identity`,
    description: L.blogIntro,
    canonical: `https://a-identity.xyz${lang === 'tr' ? '/tr/blog' : '/blog'}`,
    lang,
    alternates: [
      { hreflang: 'en', href: 'https://a-identity.xyz/blog' },
      { hreflang: 'tr', href: 'https://a-identity.xyz/tr/blog' },
      { hreflang: 'x-default', href: 'https://a-identity.xyz/blog' },
    ],
  })

  const posts = useMemo(() => postsIn(lang), [lang])
  // The newest one stands in the header, so the full list starts after it. A topic lists all
  // of its posts, that one included.
  const shown = useMemo(() => (topic ? posts.filter((p) => localized(p, lang).chain === topic) : posts.slice(1)), [posts, topic, lang])
  const form = shapes(shown.length)

  const pick = (to: string | null) => {
    setPicked(to)
    setMoved(true)
  }

  return (
    <ThemeScope className="min-h-screen">
      <SiteHeader />
      <main lang={lang}>
        <PageStage title={L.blogTitle} lede={L.blogIntro} coin={false} prop={posts[0] ? { node: <Newest post={posts[0]} lang={lang} label={W.newest} /> } : null}>
          <Button asChild variant="secondary">
            <Link to={lang === 'tr' ? '/blog' : '/tr/blog'} hrefLang={lang === 'tr' ? 'en' : 'tr'} lang={lang === 'tr' ? 'en' : 'tr'}>
              <Languages size={17} aria-hidden="true" />
              {lang === 'tr' ? L.readInEnglish : L.readInTurkish}
            </Link>
          </Button>
        </PageStage>

        <SectionShell size="tight" className="pb-10 sm:pb-16">
          <div role="group" aria-label={W.topics} className="no-scrollbar -mx-5 flex gap-0.5 overflow-x-auto px-3 sm:mx-0 sm:-ml-3 sm:-mr-4 sm:flex-wrap sm:px-0">
            {[null, ...topics].map((name) => {
              const on = topic === name
              return (
                <button
                  key={name ?? 'all'}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pick(name)}
                  className={cn(
                    'inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-[15px] transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                    on ? 'bg-foreground font-medium text-background' : 'text-foreground/75 hover:bg-foreground/[0.07] hover:text-foreground',
                  )}
                >
                  {name ?? W.all}
                </button>
              )
            })}
          </div>
          <p aria-live="polite" className="sr-only">
            {moved ? W.shown(shown.length) : ''}
          </p>

          <Shelf key={topic ?? 'all'} cols={3} className="mt-10 sm:mt-12" label={topic ?? L.blogTitle}>
            {shown.map((post, i) => (
              <PostBlock
                key={post.slug}
                post={post}
                lang={lang}
                shape={form[i]}
                className={i === shown.length - 1 && shown.length % 2 ? 'md:max-lg:col-span-2' : undefined}
                linkClassName={moved ? 'block-rise' : undefined}
              />
            ))}
          </Shelf>
        </SectionShell>
      </main>
      <SiteFooter />
    </ThemeScope>
  )
}
