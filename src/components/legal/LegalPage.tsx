import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Languages } from 'lucide-react'
import SiteFooter from '../sections/SiteFooter'
import ThemeScope from '../ThemeScope'
import PageStage from '../site/PageStage'
import StopsNav from '../site/StopsNav'
import { Button } from '../ui/button'
import { useHashScroll } from '../../hooks/useHashScroll'
import { usePageMeta } from '../../lib/head'
import { LEGAL_PATH, LEGAL_WORDS, UPDATED, UPDATED_ISO, legalHead, type Lang, type LegalPage as Page, type Part } from '../../lib/legal/pages'
import '../../styles/reading.css'

/**
 * The page the four legal addresses share: /privacy, /terms and their Turkish versions under /tr.
 *
 * A calm page on purpose and without a picture: every one of our pictures says something, and
 * none of them says "this is what we keep". It stands on sand, the ground of the company, and
 * opens with three facts in its own language: who wrote it, that it is not legal advice, and the
 * day it last changed. Under the title, one stop for each part.
 *
 * The content and the head say which language they are in, so a reader's software and a search
 * engine both know, and each version names the other.
 */
export default function LegalPage({
  page,
  lang,
  copy,
  children,
}: {
  page: Page
  lang: Lang
  copy: { metaTitle: string; metaDescription: string; title: string; lead: string; parts: readonly Part[] }
  /** The parts, one LegalPart each. */
  children: ReactNode
}) {
  usePageMeta({ title: copy.metaTitle, description: copy.metaDescription, ...legalHead(page, lang) })

  // A link to a part (/privacy#kvkk, /terms#risk) opens the page on that part.
  useHashScroll()

  const words = LEGAL_WORDS[lang]
  const other: Lang = lang === 'en' ? 'tr' : 'en'
  // The row of stops listens for this list, so it has to be the same one on every render.
  const stops = useMemo(() => copy.parts.map((p) => ({ id: p.id, label: p.stop })), [copy.parts])

  return (
    <ThemeScope className="min-h-screen">
      <main lang={lang}>
        <PageStage tone="sand" title={copy.title} lede={copy.lead}>
          {/* Any link to the page by its own name (/privacy#privacy) lands at the top. */}
          <p id={page === 'privacy' ? 'privacy' : undefined} className="max-w-[72ch] text-small text-foreground/80">
            {words.by} {words.updated}{' '}
            <time dateTime={UPDATED_ISO} className="whitespace-nowrap">
              {UPDATED[lang]}
            </time>
            .
          </p>
          <Button asChild variant="secondary" className="mt-5">
            <Link to={LEGAL_PATH[page][other]} hrefLang={other} lang={other}>
              <Languages size={17} aria-hidden="true" />
              {words.other}
            </Link>
          </Button>
        </PageStage>
        <StopsNav stops={stops} label={words.stops} />
        {children}
      </main>
      <SiteFooter call={words.call} />
    </ThemeScope>
  )
}
