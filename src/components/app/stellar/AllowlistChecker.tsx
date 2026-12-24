/**
 * The allowlist, as a checker rather than a list.
 *
 * The contract exposes a per-address is_allowed view and no view that enumerates payees,
 * so the panel asks the question a reader actually has ("would a payment to THIS address
 * pass?") and answers it live, with its own ledger and time. A list could only be rebuilt
 * from the contract's events, and public RPC nodes keep roughly a week of event history,
 * so a list built that way would silently miss older entries. An indexer that has followed
 * the contract from its deploy can see every entry; this page does not pretend to be one.
 */
import { useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import {
  ACCOUNT_ID,
  CONTRACT_ID,
  READ_FAILURE_TITLE,
  localTime,
  readIsAllowed,
  type IsAllowedRead,
  type ReadFailure,
} from '../../../lib/stellar/vault-read'
import { Button } from '../../ui/button'
import ReadStamp from './ReadStamp'
import { Chip, Mono } from './bits'
import { INPUT_MONO, LABEL, LINK } from './look'

export default function AllowlistChecker({ network, contract }: { network: string; contract: string }) {
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<IsAllowedRead | null>(null)
  const [failure, setFailure] = useState<ReadFailure | null>(null)
  const [invalid, setInvalid] = useState<string | null>(null)

  const check = async (e: FormEvent) => {
    e.preventDefault()
    const a = address.trim()
    setAnswer(null)
    setFailure(null)
    if (!ACCOUNT_ID.test(a) && !CONTRACT_ID.test(a)) {
      setInvalid('Paste a Stellar address. It starts with G or C and is 56 characters long.')
      return
    }
    setInvalid(null)
    setBusy(true)
    const r = await readIsAllowed(network, contract, a)
    setBusy(false)
    if (r.ok) setAnswer(r.data)
    else setFailure(r.failure)
  }

  const inputId = `allowlist-check-${contract.slice(0, 8)}`
  return (
    <div className="mt-4 max-w-[640px]">
      <form onSubmit={check} className="flex flex-wrap items-end gap-3 sm:flex-nowrap">
        <div className="min-w-0 flex-1 basis-[240px]">
          <label htmlFor={inputId} className={LABEL}>
            Is a receiver on the list?
          </label>
          <input
            id={inputId}
            type="text"
            spellCheck={false}
            autoComplete="off"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="G... or C..."
            className={INPUT_MONO}
          />
        </div>
        <Button type="submit" variant="secondary" disabled={busy} className="min-h-[52px] shrink-0">
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Check
        </Button>
      </form>

      <div aria-live="polite">
        {invalid && <p className="mt-3 text-small font-medium text-danger">{invalid}</p>}
        {answer && (
          <div className="mt-3 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {answer.effective === 'allowed' ? (
                <Chip tone="ok">Allowed</Chip>
              ) : answer.effective === 'blocked' ? (
                <Chip tone="danger">Not on the list, so a payment to it is refused</Chip>
              ) : (
                <Chip tone="muted">The list is off, so anyone can be paid</Chip>
              )}
              <Mono>{answer.address}</Mono>
            </div>
            {answer.effective === 'not-enforced' && (
              <p className="text-small text-foreground/75">
                This address is {answer.allowed ? '' : 'not '}on the list, but the list is off, so it decides nothing right now. The daily
                limit and the limit for one payment still apply.
              </p>
            )}
            <ReadStamp ledger={answer.ledger} readAt={answer.readAt} />
          </div>
        )}
        {failure && (
          <p className="mt-2 text-small text-danger">
            <span className="font-semibold">
              Check failed at {localTime(failure.at)} ({READ_FAILURE_TITLE[failure.kind].toLowerCase()}):
            </span>{' '}
            {failure.reason}. No answer is shown until a check succeeds.
          </p>
        )}
      </div>

      <details className="group mt-3">
        <summary className={`${LINK} inline-flex min-h-11 cursor-pointer list-none items-center text-small [&::-webkit-details-marker]:hidden`}>Why you cannot see the whole list here</summary>
        <p className="text-small text-foreground/75">
          The vault answers yes or no for one address. It does not give out the whole list. A list put together from the public record would
          only go back about a week here, so it could miss older receivers without saying so. We show no list rather than one with holes.
        </p>
      </details>
    </div>
  )
}
