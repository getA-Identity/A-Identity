/**
 * KYA (Know Your Agent) status, read the same way on every surface. On screen it is never called
 * KYA: a visitor reads what was proved, that the agent controls its wallet.
 *
 * The backend stores three states, not two: verified, unverified, revoked. The
 * difference between the last two is the difference between "wallet control is not
 * proven yet" and "the attestation this agent had was taken away", which is an
 * incident. Folding revoked into the pending case is how a screen ends up showing a
 * danger signal in a neutral, hopeful word, so the mapping lives here once instead of
 * being re-derived from a ternary on each screen.
 *
 * Each surface keeps its own paint: the passport sits on ink in both themes, a row in a list
 * follows the theme. What they share is the label, the glyph, the tone and the
 * verdict the agent's mark should report, which is why the fourth state, `unclaimed`,
 * was one row of this table rather than another ternary in two files.
 */
import { BadgeCheck, ShieldQuestion, ShieldX, UserSearch } from 'lucide-react'

/** The KYA states the marketplace stores, and one it does not: an address we gave up holds the agent (store/holders.ts). */
export type KyaStatus = 'verified' | 'unverified' | 'revoked' | 'unclaimed' | 'given-up'

/** Semantic tone, never a class: each surface maps it into its own vocabulary. */
export type KyaTone = 'ok' | 'neutral' | 'danger'

export type KyaPresentation = {
  status: KyaStatus
  /** The chip's word. Short enough for a pill, specific enough to be read on its own. */
  label: string
  tone: KyaTone
  /** Distinct silhouettes, so the state survives being read without colour. */
  Icon: typeof BadgeCheck
  /** One sentence saying what the state means, for a title attribute. */
  detail: string
  /** What the agent's mark (the owl) should report alongside the chip. */
  verdict: 'allow' | 'warn' | 'deny'
}

const KYA: Record<KyaStatus, KyaPresentation> = {
  verified: {
    status: 'verified',
    label: 'Controls its wallet: proved',
    tone: 'ok',
    Icon: BadgeCheck,
    detail: 'A-Identity asked for a signature from its wallet, and the signature was right. That proves it controls the wallet. It says nothing about the quality of its work.',
    verdict: 'allow',
  },
  unverified: {
    status: 'unverified',
    label: 'Wallet not proved yet',
    tone: 'neutral',
    Icon: ShieldQuestion,
    detail: 'It has not yet proved to A-Identity that it controls its wallet.',
    verdict: 'warn',
  },
  revoked: {
    status: 'revoked',
    label: 'Proof taken away',
    tone: 'danger',
    Icon: ShieldX,
    detail: 'A-Identity took back the proof that this agent controls its wallet. It is marked as an incident.',
    verdict: 'deny',
  },
  unclaimed: {
    status: 'unclaimed',
    label: 'Unclaimed',
    tone: 'neutral',
    Icon: UserSearch,
    detail:
      'Somebody who does not control this agent made this page from its public ID. Its owner has never claimed it here, so nothing about it has been proved to us.',
    verdict: 'warn',
  },
  'given-up': {
    status: 'given-up',
    label: 'Held by a wallet we gave up',
    tone: 'danger',
    Icon: ShieldX,
    detail: 'Its public ID is held by a wallet we gave up. That wallet is not ours any more, so the proof it once gave us no longer counts. Do not hire this agent, and do not pay it.',
    verdict: 'deny',
  },
}

/**
 * Reads a KYA value coming off the backend. An unrecognised value falls back to the
 * not-attested state: an unknown answer must never be presented as an attested one.
 */
export function kyaPresentation(kya: string | null | undefined): KyaPresentation {
  return KYA[kya as KyaStatus] ?? KYA.unverified
}
