/**
 * The two pieces the readiness checklist page and the SoW 3 section of /proof/stellar share: the
 * status chip and the captioned link. One copy, so a status reads the same in both places.
 */
import { ArrowUpRight } from 'lucide-react'
import type { EvidenceKind, ReadinessEvidence, ReadinessStatus } from '../../lib/stellar-readiness'

const STATUS_LABEL: Record<ReadinessStatus, string> = {
  done: 'done',
  'in-progress': 'in progress',
  open: 'open',
}

/** Open is neutral on purpose: it states that a result does not exist yet, which is not a fault. */
const STATUS_CLASS: Record<ReadinessStatus, string> = {
  done: 'bg-ok/10 text-ok',
  'in-progress': 'bg-warn/10 text-warn',
  open: 'bg-foreground/[0.06] text-foreground/70',
}

export function ReadinessChip({ status }: { status: ReadinessStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_CLASS[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  )
}

const KIND_LABEL: Record<EvidenceKind, string> = {
  tx: 'transaction',
  file: 'repository',
  endpoint: 'live endpoint',
  page: 'page',
  run: 'workflow run',
}

/** A link that opens in a new tab, with what it is and the one line that says what to look for. */
export function CaptionedLink({ link }: { link: ReadinessEvidence }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
        >
          {link.label} <ArrowUpRight size={12} className="shrink-0" />
        </a>
        <span className="font-mono text-[11px] text-foreground/50">{KIND_LABEL[link.kind]}</span>
      </div>
      <p className="mt-0.5 text-xs leading-relaxed text-foreground/60">{link.caption}</p>
    </div>
  )
}
