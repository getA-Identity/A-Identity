import LegalPage from '../components/legal/LegalPage'
import LegalPart from '../components/legal/LegalPart'
import { type Tone } from '../components/site/Band'
import { type Lang } from '../lib/legal/pages'
import { TERMS_COPY } from '../lib/legal/terms-copy'

/**
 * /terms and /tr/terms: the risk disclosure first, then the terms of use for the site, the
 * checks, the vault pilot and the Stellar paywall kit, then the pilot consent.
 *
 * Each part has an address of its own, so another page can link to it: #risk, #terms,
 * #pilot-consent and #kvkk. The words are in lib/legal/terms-copy.tsx, in English and Turkish.
 */

/** Cream and white in turn: all four parts are for reading. */
const TONE: Record<string, Tone> = { risk: 'cream', terms: 'white', 'pilot-consent': 'cream', kvkk: 'white' }

export default function Terms({ lang = 'en' }: { lang?: Lang }) {
  const copy = TERMS_COPY[lang]

  return (
    <LegalPage page="terms" lang={lang} copy={copy}>
      {copy.parts.map((part) => (
        <LegalPart key={part.id} part={part} tone={TONE[part.id] ?? 'cream'} />
      ))}
    </LegalPage>
  )
}
