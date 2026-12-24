import { LegalShell, Rows, type Lang } from './legal/LegalShell'
import { PRIVACY_COPY } from './legal/privacy-copy'

/**
 * /privacy and /tr/privacy: what we keep about a visitor, who else sees it, the short terms and
 * the KVKK data notice, on one page per language.
 *
 * The full terms have a page of their own (/terms, routes/Terms.tsx). The Terms section here
 * stays, with its #terms address, as the short version that leads there.
 *
 * The words live in legal/privacy-copy.tsx. Every sentence states what the code does today, so a
 * change to what we send, store or show changes the sentence there too, and the date with it.
 */
export default function Privacy({ lang = 'en' }: { lang?: Lang }) {
  const copy = PRIVACY_COPY[lang]

  return (
    <LegalShell
      page="privacy"
      lang={lang}
      metaTitle={copy.metaTitle}
      metaDescription={copy.metaDescription}
      title={copy.title}
      lead={copy.lead}
    >
      <Rows id="privacy" title={copy.privacyTitle} rows={copy.privacy} />
      <Rows id="terms" title={copy.termsTitle} intro={copy.termsIntro} rows={copy.terms} />
      <Rows id="kvkk" title={copy.kvkkTitle} intro={copy.kvkkIntro} rows={copy.kvkk} />
    </LegalShell>
  )
}
