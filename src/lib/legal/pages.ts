import type { ReactNode } from 'react'
import type { Lang } from '../blog'

/**
 * The legal pages: where each one lives, when they last changed, and the words around them.
 *
 * There are two pages, privacy and terms, each in English and in Turkish, so four addresses.
 * Turkish lives under /tr like the blog, so every version can be linked and crawled by itself.
 *
 * The date is one constant for all four, because the English and Turkish versions say the same
 * thing: a change to either changes both, and the date with them.
 */
export type { Lang }

export const SITE = 'https://a-identity.xyz'

/** ISO day of the last change, and how each language writes it. */
export const UPDATED_ISO = '2026-12-24'
export const UPDATED: Record<Lang, string> = { en: '24 December 2026', tr: '24 Aralık 2026' }

export const LEGAL_PATH = {
  privacy: { en: '/privacy', tr: '/tr/privacy' },
  terms: { en: '/terms', tr: '/tr/terms' },
} as const

export type LegalPage = keyof typeof LEGAL_PATH

/** One line of a part: what it is about, and the sentence. */
export type Row = { label: string; text: ReactNode }

/**
 * One part of a legal page. It has an address of its own (/terms#risk, /privacy#kvkk), so
 * another page can link to it, and a short name for the row of stops under the title.
 */
export type Part = { id: string; title: string; stop: string; intro?: ReactNode; rows: readonly Row[] }

/** What the head of a legal page says besides its title: its language, and where the other one is. */
export function legalHead(page: LegalPage, lang: Lang) {
  const paths = LEGAL_PATH[page]
  return {
    canonical: `${SITE}${paths[lang]}`,
    lang,
    alternates: [
      { hreflang: 'en', href: `${SITE}${paths.en}` },
      { hreflang: 'tr', href: `${SITE}${paths.tr}` },
      { hreflang: 'x-default', href: `${SITE}${paths.en}` },
    ],
  }
}

/** The closing call of a legal page, in the shape SiteFooter takes. */
type LegalCall = { title: string; text: string; to: string; label: string; second?: { href: string; label: string } }

/**
 * The words every legal page carries in its own language. Each page opens with three facts: the
 * A-Identity team wrote it, it is not legal advice, and the day it last changed. No lawyer has
 * reviewed the pages, and saying so at the top is part of the page.
 */
export const LEGAL_WORDS: Record<
  Lang,
  { by: string; updated: string; other: string; stops: string; write: string; call: LegalCall }
> = {
  en: {
    by: 'Written by the A-Identity team. This is not legal advice.',
    updated: 'Last updated',
    other: 'Türkçe',
    stops: 'On this page',
    write: 'Write to us',
    call: {
      title: 'Something still unclear?',
      text: 'Write to us. A person on the team reads it.',
      to: '/contact',
      label: 'Talk to us',
      second: { href: '/how-it-works', label: 'See how it works' },
    },
  },
  tr: {
    by: 'Bu sayfayı A-Identity ekibi yazdı. Hukuki tavsiye değildir.',
    updated: 'Son güncelleme:',
    other: 'English',
    stops: 'Bu sayfada',
    write: 'Bize yazın',
    call: {
      title: 'Hâlâ net olmayan bir şey mi var?',
      text: 'Bize yazın. Ekipten biri okur.',
      to: '/contact',
      label: 'Bize yazın',
    },
  },
}
