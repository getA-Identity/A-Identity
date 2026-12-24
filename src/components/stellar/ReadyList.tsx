import type { PasskeyStatus } from '../../lib/stellar/passkey-api'
import { plainStep, readinessHeadline, readinessOf } from '../../lib/stellar/passkey-readiness'
import { cn } from '../../lib/utils'
import { Chip } from './bits'

/**
 * What is ready on the real-money side, before its first step.
 *
 * The list is the service's own answer, drawn as it came: each part is ready or waiting. This
 * component decides nothing. While the answer is being read, when the service did not answer and
 * when it lists no parts, the panel says so and calls nothing ready. The plain words are in
 * lib/stellar/passkey-readiness.ts; the service's own sentences stay here too, for a developer.
 */
export default function ReadyList({ status, answered, className }: { status: PasskeyStatus | null; answered: boolean | null; className?: string }) {
  const view = readinessOf(status?.raw.readiness)
  const head = readinessHeadline(view, answered)
  return (
    <section aria-labelledby="stellar-ready" className={cn('min-w-0 rounded-panel bg-card p-6 sm:p-8', className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-live="polite">
        <h3 id="stellar-ready" className="text-body font-semibold text-foreground">
          What is ready with real money
        </h3>
        <Chip tone={head.tone}>{head.chip}</Chip>
        {status && <Chip tone="muted">read live</Chip>}
      </div>
      {head.says && <p className={cn('mt-3 text-body', head.tone === 'warn' ? 'text-warn' : 'text-foreground/80')}>{head.says}</p>}
      {view.steps.length > 0 && (
        <ul className="mt-3 divide-y divide-border">
          {view.steps.map((s) => {
            const plain = plainStep(s)
            return (
              <li key={s.id} className="grid gap-x-4 gap-y-1.5 py-3.5 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
                <span>
                  <Chip tone={s.ready ? 'ok' : 'warn'}>{s.ready ? 'ready' : 'waiting'}</Chip>
                </span>
                <span className="min-w-0">
                  <span className="block text-body font-medium text-foreground">{plain.what}</span>
                  {plain.says && <span className="mt-0.5 block break-words text-small text-foreground/80">{plain.says}</span>}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {(view.steps.length > 0 || view.summary) && (
        <details data-dev className="group mt-1">
          <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-md text-small font-medium text-accent underline underline-offset-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            For developers: what the service said
          </summary>
          <div className="mt-2 space-y-2.5 break-words text-small text-foreground/80">
            {view.summary && <p>{view.summary}</p>}
            {view.steps.map((s) => (
              <p key={s.id}>
                <span className="font-medium text-foreground">{s.label}.</span> {s.note}
              </p>
            ))}
            <p className="text-foreground/75">Read live from GET /api/stellar/passkey/status, readiness.steps.</p>
          </div>
        </details>
      )}
    </section>
  )
}
