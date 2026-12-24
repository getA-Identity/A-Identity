/**
 * One place that shows a stopped write: what happened and what to do next. The words are in
 * lib/arc/failure-explain.ts.
 */
import { explainFailure } from '../../../lib/arc/failure-explain'
import type { TxFailure } from '../../../lib/arc/vault-write'
import { Notice } from '../../site/Notice'

/** `next` replaces the usual next step when what comes after is not simply trying again. */
export default function FailureNotice({ failure, next: instead }: { failure: TxFailure; next?: string }) {
  const { title, body, next: usual, tone } = explainFailure(failure)
  const next = instead ?? usual
  return (
    <Notice tone={tone === 'warn' ? 'careful' : 'stop'} role="alert" title={title}>
      {body && <div className="break-words">{body}</div>}
      <div className={body ? 'mt-2' : undefined}>
        <span className="font-semibold text-foreground">Next step: </span>
        {next}
      </div>
    </Notice>
  )
}
