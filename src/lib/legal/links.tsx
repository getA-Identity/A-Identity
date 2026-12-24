import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CONTACT } from '../brand'
import { LEGAL_PATH, type Lang, type LegalPage } from './pages'

/**
 * The three things a legal sentence carries besides words: our address, a link to another legal
 * part, and the one open decision. They are here, next to the copy that uses them, so the copy
 * stays a list of sentences and no page writes a link by hand.
 */
export const LEGAL_LINK = 'font-medium text-accent underline underline-offset-4 hover:no-underline'

/** The address every request about personal data goes to: the one /privacy has always named. */
export function ContactLink() {
  return (
    <a href={`mailto:${CONTACT.hello}`} className={`whitespace-nowrap ${LEGAL_LINK}`}>
      {CONTACT.hello}
    </a>
  )
}

/** A link to a legal page, or to one of its parts, in the reader's language. */
export function LegalLink({ page, lang, hash, children }: { page: LegalPage; lang: Lang; hash?: string; children: ReactNode }) {
  return (
    <Link to={`${LEGAL_PATH[page][lang]}${hash ? `#${hash}` : ''}`} className={LEGAL_LINK}>
      {children}
    </Link>
  )
}

/** A link to a part of the page the reader is on. */
export function PartLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <a href={`#${id}`} className={LEGAL_LINK}>
      {children}
    </a>
  )
}

/** The open decision every page states instead of hiding: the company's legal name is not set yet. */
export function EntityPending({ lang }: { lang: Lang }) {
  return <strong className="font-semibold text-foreground">{lang === 'tr' ? 'Tüzel kişi unvanı eklenecek.' : 'Legal entity name to be added.'}</strong>
}
