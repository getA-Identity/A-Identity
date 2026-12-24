import { LegalShell, Rows, type Lang } from './legal/LegalShell'
import { TERMS_COPY } from './legal/terms-copy'

/**
 * /terms and /tr/terms: the risk disclosure first, then the terms of use for the site, the
 * checks, the vault pilot and the Stellar paywall kit, then the pilot consent.
 *
 * Sections have addresses of their own, so another page can link to one: #risk, #terms,
 * #pilot-consent and #kvkk. The KVKK data notice itself is on the privacy page (/privacy#kvkk),
 * next to the facts it restates; #kvkk here is the row that leads to it.
 *
 * The words live in legal/terms-copy.tsx, in English and Turkish.
 */
export default function Terms({ lang = 'en' }: { lang?: Lang }) {
  const copy = TERMS_COPY[lang]

  return (
    <LegalShell
      page="terms"
      lang={lang}
      metaTitle={copy.metaTitle}
      metaDescription={copy.metaDescription}
      title={copy.title}
      lead={copy.lead}
    >
      <Rows id="risk" title={copy.riskTitle} intro={copy.riskIntro} rows={copy.risk} />
      <Rows id="terms" title={copy.termsTitle} intro={copy.termsIntro} rows={copy.terms} />
      <Rows id="pilot-consent" title={copy.pilotTitle} intro={copy.pilotIntro} rows={copy.pilot} />
      <Rows id="kvkk" title={copy.dataTitle} rows={copy.data} />
    </LegalShell>
  )
}
