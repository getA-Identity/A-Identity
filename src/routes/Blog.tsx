import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Languages } from 'lucide-react'
import SiteFooter from '../components/sections/SiteFooter'
import ThemeScope from '../components/ThemeScope'
import PageStage from '../components/site/PageStage'
import { Band } from '../components/site/Band'
import { Button } from '../components/ui/button'
import { Topics } from '../components/blog/Topics'
import { Wall } from '../components/blog/Wall'
import { CALL, topicsOf } from '../components/blog/words'
import { postsIn, localized, type Lang } from '../lib/blog'
import { t } from '../lib/blog-strings'
import { usePageMeta } from '../lib/head'

/**
 * The blog: a wall of covers standing on the rail, the newest one large on top. The topics are
 * stops on a rail of their own; choosing one rolls the token there and builds the wall again.
 */
const WORDS = {
  en: { all: 'All', topics: 'Browse by topic', newest: 'Newest', shown: (n: number) => `${n} ${n === 1 ? 'post' : 'posts'}` },
  tr: { all: 'Tümü', topics: 'Konuya göre', newest: 'En yeni', shown: (n: number) => `${n} yazı` },
} as const

export default function Blog() {
  const { pathname } = useLocation()
  const lang: Lang = pathname.startsWith('/tr/') ? 'tr' : 'en'
  const L = t(lang)
  const W = WORDS[lang]
  const posts = useMemo(() => postsIn(lang), [lang])
  const topics = useMemo(() => topicsOf(posts, lang), [posts, lang])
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

  const shown = useMemo(() => (topic ? posts.filter((p) => localized(p, lang).chain === topic) : posts), [posts, topic, lang])

  const pick = (to: string | null) => {
    setPicked(to)
    setMoved(true)
  }

  return (
    <ThemeScope className="min-h-screen">
      <main lang={lang}>
        <PageStage tone="sand" title={L.blogTitle} lede={L.blogIntro} prop={{ owl: 'down' }}>
          <Button asChild variant="secondary">
            <Link to={lang === 'tr' ? '/blog' : '/tr/blog'} hrefLang={lang === 'tr' ? 'en' : 'tr'} lang={lang === 'tr' ? 'en' : 'tr'}>
              <Languages size={17} aria-hidden="true" />
              {lang === 'tr' ? L.readInEnglish : L.readInTurkish}
            </Link>
          </Button>
        </PageStage>

        <Band stand className="!pt-[calc(var(--band)*0.5)]">
          <Topics topics={topics} picked={topic} onPick={pick} label={W.topics} all={W.all} />
          <p aria-live="polite" className="sr-only">
            {moved ? W.shown(shown.length) : ''}
          </p>
          <div className="mt-[var(--head)]">
            <Wall key={topic ?? 'all'} posts={shown} lang={lang} label={topic ?? L.blogTitle} newest={shown[0] === posts[0] ? W.newest : undefined} again={moved} />
          </div>
        </Band>
      </main>
      <SiteFooter call={CALL[lang]} />
    </ThemeScope>
  )
}
