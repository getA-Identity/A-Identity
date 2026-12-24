/**
 * The small pieces the readiness checklist page and the third-sprint floor of /proof/stellar
 * share: the tag of a status, a link with what it opens and what to look for, and the line of
 * progress of one item. One copy, so a status reads the same in both places. The words are
 * lib/stellar-readiness-words.ts; the colours are the ground's own.
 */
import '../../styles/proof.css'
import type { ReadinessCounts, ReadinessEvidence, ReadinessStatus } from '../../lib/stellar-readiness'
import { KIND_WORDS, STATUS_ORDER, STATUS_WORDS, progressWords } from '../../lib/stellar-readiness-words'
import { cn } from '../../lib/utils'
import { Tag } from '../site/Tag'
import { OutLink } from './parts'

/** Open is plain on purpose: it says that a result does not exist yet, which is not a fault. */
const STATUS_TONE = { done: 'live', 'in-progress': 'careful', open: 'plain' } as const

export function StatusTag({ status, className }: { status: ReadinessStatus; className?: string }) {
  return (
    <Tag tone={STATUS_TONE[status]} className={cn('shrink-0 whitespace-nowrap', className)}>
      {STATUS_WORDS[status].label}
    </Tag>
  )
}

/** A link that opens in a new tab, with what it is and the one line that says what to look for. */
export function CaptionedLink({ link }: { link: ReadinessEvidence }) {
  return (
    <div className="text-small">
      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <OutLink href={link.href} mono={false}>
          {link.label}
        </OutLink>
        <span className="text-tiny text-foreground/70">{KIND_WORDS[link.kind]}</span>
      </span>
      <p className="mt-1 leading-relaxed [overflow-wrap:anywhere]">{link.caption}</p>
    </div>
  )
}

/**
 * How far one item is: one short length for every result it names, and the same in words. The
 * lengths are only a picture of the sentence beside them, so a screen reader gets the sentence.
 */
export function Progress({ counts, className }: { counts: ReadinessCounts; className?: string }) {
  const lengths = STATUS_ORDER.flatMap((s) => Array.from({ length: s === 'done' ? counts.done : s === 'in-progress' ? counts.inProgress : counts.open }, () => s))
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', className)}>
      <span aria-hidden="true" className="ready-meter" style={{ ['--n' as string]: counts.total }}>
        {lengths.map((s, i) => (
          <span key={i} data-state={s} />
        ))}
      </span>
      <span className="text-small text-foreground/80">{progressWords(counts)}</span>
    </div>
  )
}
