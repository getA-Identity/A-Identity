import { Mail } from 'lucide-react'
import LegalPage from '../components/legal/LegalPage'
import LegalPart from '../components/legal/LegalPart'
import { type Tone } from '../components/site/Band'
import { Button } from '../components/ui/button'
import { CONTACT } from '../lib/brand'
import { LEGAL_WORDS, type Lang } from '../lib/legal/pages'
import { PRIVACY_COPY } from '../lib/legal/privacy-copy'

/**
 * /privacy and /tr/privacy: what we keep about a visitor, who else sees it, the terms in short
 * and the KVKK data notice. The full terms are a page of their own (/terms).
 *
 * The words are in lib/legal/privacy-copy.tsx, in English and Turkish. Every sentence there
 * states what the code does today, so a change to what we send, store or show changes the
 * sentence too, and the date with it.
 */

/** White and cream in turn; asking us for something stands on the ground where things are asked. */
const TONE: Record<string, Tone> = { visit: 'cream', account: 'white', checks: 'cream', messages: 'white', companies: 'cream', delete: 'lilac', terms: 'cream', kvkk: 'white' }

export default function Privacy({ lang = 'en' }: { lang?: Lang }) {
  const copy = PRIVACY_COPY[lang]

  return (
    <LegalPage page="privacy" lang={lang} copy={copy}>
      {copy.parts.map((part) => (
        <LegalPart key={part.id} part={part} tone={TONE[part.id] ?? 'cream'}>
          {part.id === 'delete' && (
            <Button asChild size="lg" className="mt-8">
              <a href={`mailto:${CONTACT.hello}`}>
                <Mail size={18} aria-hidden="true" />
                {LEGAL_WORDS[lang].write}
              </a>
            </Button>
          )}
        </LegalPart>
      ))}
    </LegalPage>
  )
}
