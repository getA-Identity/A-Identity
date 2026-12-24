import { OutLink, tapRow } from '../proof/parts'
import { nth } from '../site/Band'
import { SOCIALS } from '../../lib/brand'
import { PAST_CHECKS, STATUS_WORDS } from '../../lib/status-words'

/**
 * The record of past checks. It is linked and not read: the run history lives on GitHub, and a
 * page that summed it up would be making a claim about it. What it is not (continuous
 * monitoring, an uptime figure) is said in the open.
 */
const W = STATUS_WORDS.past

export default function PastChecks() {
  return (
    <>
      <p className="max-w-[68ch] text-body text-foreground/80">{W.how}</p>
      <ul className="mt-8 border-t border-border">
        {PAST_CHECKS.map((c, i) => (
          <li key={c.file} className="proof-row rise grid min-h-[84px] items-center gap-x-[var(--gap)] gap-y-1.5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" style={nth(i)}>
            <span className="text-body">
              <span data-names className="block font-semibold">
                {c.name}
              </span>
              <OutLink href={`${SOCIALS.github}/actions/workflows/${c.file}`} mono={false} className={tapRow} label={`${c.name}: ${W.history}`}>
                {W.history}
              </OutLink>
            </span>
            <span className="text-small text-foreground/80">{c.does}</span>
          </li>
        ))}
      </ul>
      <p className="mt-8 max-w-[68ch] text-small text-foreground/80">{W.often}</p>
      <p className="mt-3 max-w-[68ch] text-small font-medium">{W.noPercent}</p>
    </>
  )
}
