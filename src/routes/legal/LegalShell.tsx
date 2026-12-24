import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import PageHeader from '../../components/PageHeader'
import SiteFooter from '../../components/sections/SiteFooter'
import ThemeScope from '../../components/ThemeScope'
import { DisplayHeading } from '../../components/ui/display'
import { useHashScroll } from '../../hooks/useHashScroll'
import { CONTACT } from '../../lib/brand'
import { usePageMeta } from '../../lib/head'

/**
 * The shell the legal pages share: /privacy, /terms and their Turkish versions under /tr.
 *
 * Every legal page opens with the same three facts, in its own language: the A-Identity team
 * wrote it, it is not legal advice, and the day it last changed. The pages have had no lawyer's
 * review, and saying so at the top is part of the page.
 *
 * The date is one constant for all four pages, because the English and Turkish versions say the
 * same thing: a change to either changes both, and the date with them.
 */

export type Lang = 'en' | 'tr'

/** ISO day of the last change, and how each language writes it. */
export const UPDATED_ISO = '2026-12-24'
const UPDATED: Record<Lang, string> = { en: '24 December 2026', tr: '24 Aralık 2026' }

export const SITE = 'https://a-identity.xyz'

/** Where a legal page lives in each language. */
export const LEGAL_PATH = {
  privacy: { en: '/privacy', tr: '/tr/privacy' },
  terms: { en: '/terms', tr: '/tr/terms' },
} as const

export type LegalPage = keyof typeof LEGAL_PATH

export const LINK_CLASS = 'font-semibold text-foreground underline decoration-accent decoration-2 underline-offset-4'

export type Row = { label: string; text: ReactNode }

/** The address every request about personal data goes to: the one /privacy has always named. */
export function ContactLink() {
  return (
    <a href={`mailto:${CONTACT.hello}`} className={LINK_CLASS}>
      {CONTACT.hello}
    </a>
  )
}

/** A link to a legal page, or to one of its sections, in the reader's language. */
export function LegalLink({ page, lang, hash, children }: { page: LegalPage; lang: Lang; hash?: string; children: ReactNode }) {
  return (
    <Link to={`${LEGAL_PATH[page][lang]}${hash ? `#${hash}` : ''}`} className={LINK_CLASS}>
      {children}
    </Link>
  )
}

/** The open decision every page states instead of hiding: the company's legal name is not set yet. */
export function EntityPending({ lang }: { lang: Lang }) {
  return (
    <span className="font-semibold text-foreground">
      {lang === 'tr' ? 'Tüzel kişi unvanı eklenecek.' : 'Legal entity name to be added.'}
    </span>
  )
}

export function Rows({ id, title, intro, rows }: { id: string; title: string; intro?: ReactNode; rows: readonly Row[] }) {
  return (
    // The id is on the heading, not the section: index.css gives every section with an id a
    // 1.5rem scroll margin, which would leave the heading under the sticky header.
    <section aria-labelledby={id} className="mt-8">
      <DisplayHeading as="h2" size="sub" id={id} className="scroll-mt-24">
        {title}
      </DisplayHeading>
      {intro ? <p className="mt-3 max-w-[64ch] text-[15px] leading-[1.55] text-foreground/70">{intro}</p> : null}
      <dl className="mt-4 divide-y divide-border border-y border-border">
        {rows.map((row) => (
          <div key={row.label} className="grid gap-1 py-2.5 sm:grid-cols-[10rem_1fr] sm:gap-6">
            <dt className="text-[15px] font-semibold leading-[1.55] text-foreground">{row.label}</dt>
            <dd className="text-[15px] leading-[1.55] text-foreground/70">{row.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const NOTICE: Record<Lang, { by: string; updated: string; other: string }> = {
  en: {
    by: 'Written by the A-Identity team. This is not legal advice.',
    updated: 'Last updated',
    other: 'Türkçe',
  },
  tr: {
    by: 'Bu sayfayı A-Identity ekibi yazdı. Hukuki tavsiye değildir.',
    updated: 'Son güncelleme:',
    other: 'English',
  },
}

export function LegalShell({
  page,
  lang,
  metaTitle,
  metaDescription,
  title,
  lead,
  children,
}: {
  page: LegalPage
  lang: Lang
  metaTitle: string
  metaDescription: string
  title: string
  lead: string
  children: ReactNode
}) {
  const paths = LEGAL_PATH[page]
  const other: Lang = lang === 'en' ? 'tr' : 'en'

  usePageMeta({
    title: metaTitle,
    description: metaDescription,
    canonical: `${SITE}${paths[lang]}`,
    lang,
    alternates: [
      { hreflang: 'en', href: `${SITE}${paths.en}` },
      { hreflang: 'tr', href: `${SITE}${paths.tr}` },
      { hreflang: 'x-default', href: `${SITE}${paths.en}` },
    ],
  })

  // A link to a section (/privacy#kvkk, /terms#risk) opens the page on that section.
  useHashScroll()

  const notice = NOTICE[lang]

  return (
    <ThemeScope surface="background" className="w-full" style={{ fontFamily: 'var(--font-body)' }}>
      <PageHeader />

      <main lang={lang} className="mx-auto w-full max-w-[860px] px-5 pb-16 pt-10 sm:px-8 sm:pb-20 sm:pt-12">
        <DisplayHeading as="h1">{title}</DisplayHeading>
        <p className="mt-4 max-w-[56ch] text-lg leading-relaxed text-foreground/70">{lead}</p>
        <p className="mt-2 text-sm text-foreground/60">
          {notice.by} {notice.updated} <time dateTime={UPDATED_ISO}>{UPDATED[lang]}</time>.{' '}
          <Link to={paths[other]} hrefLang={other} lang={other} className={LINK_CLASS}>
            {notice.other}
          </Link>
        </p>

        {children}
      </main>

      <SiteFooter />
    </ThemeScope>
  )
}
