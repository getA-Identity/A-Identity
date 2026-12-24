import { useCallback, useEffect, useState } from 'react'
import { ArrowUpRight, KeyRound, Loader2, TriangleAlert } from 'lucide-react'
import { DOCS_URL, SOCIALS } from '../../lib/brand'
import { deviceClassLabel, passkeyErrorMessage, readSigners, type PasskeyNetwork, type SignerSnapshot } from '../../lib/stellar/passkey'
import { Chip } from './bits'

/**
 * The recovery position, said before the vault exists and kept on screen after (D3.3, D3.7).
 *
 * A passkey smart account has no seed phrase and no custodian. Whoever holds a device with
 * one of its passkeys can sign; nobody else can, including us. That is the property and
 * also the risk, so the page says it in its first sentence, gates the vault deploy on an
 * explicit "I understand", and then shows, for as long as the wallet exists, how many
 * devices can still sign.
 */

/** The full document. The docs site renders docs/chains/stellar-passkey-recovery.mdx. */
export const RECOVERY_DOC_URL = `${DOCS_URL}/chains/stellar-passkey-recovery`
export const RECOVERY_DOC_SOURCE = `${SOCIALS.github}/blob/main/docs/chains/stellar-passkey-recovery.mdx`

export const RECOVERY_FIRST_SENTENCE =
  'If you lose every device that opens your account, the money in the vault is out of reach for you. Nobody can get it back, and that includes A-Identity.'

function DocLinks() {
  return (
    <span className="inline-flex flex-wrap gap-x-5">
      <a href={RECOVERY_DOC_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-md font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
        Everything about losing a device <ArrowUpRight size={15} aria-hidden="true" />
      </a>
      <a href={RECOVERY_DOC_SOURCE} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-foreground/75 underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
        The same text on GitHub <ArrowUpRight size={15} aria-hidden="true" />
      </a>
    </span>
  )
}

/** Step 2 of enrollment: the plain-language position and the required acknowledgement. */
export function RecoveryNotice({ accepted, onAccept, realMoney, disabled }: { accepted: boolean; onAccept: (v: boolean) => void; realMoney: boolean; disabled?: boolean }) {
  return (
    <div>
      <p className="flex gap-3.5 rounded-card bg-warn/10 p-4 text-body font-semibold text-foreground sm:p-5">
        <TriangleAlert size={22} aria-hidden="true" className="mt-0.5 shrink-0 text-warn" />
        {RECOVERY_FIRST_SENTENCE}
      </p>
      <ul className="mt-2 divide-y divide-border text-body text-foreground/80 [&>li]:py-3">
        <li>There are no recovery words to write down. The key stays on the device that made it, or in the password manager that syncs it.</li>
        <li>If a password manager syncs your key, you can lose one phone and still get in. If the key is only on one device or one security key, you cannot. This page tells you which kind you made.</li>
        <li>
          Add a second device in step 8, once your vault is set up. Then either one opens the account alone. Do not add it before:
          step 3 checks that only this device can open your account, and refuses an account that already has a second one.
        </li>
        <li>
          Our server holds a second key, for the agent. It can pay inside your limit for a day and for one payment. Once you sign the
          limit, your approved list is on, and it can pay only receivers you approved. It cannot take money out, change your limit,
          unfreeze the vault or let another device in.
        </li>
        {realMoney && <li>This is real money. We keep the amounts tiny on purpose.</li>}
      </ul>
      <p className="mt-1 text-small">
        <DocLinks />
      </p>
      <label className="mt-4 flex cursor-pointer items-start gap-4 rounded-card bg-soft p-4 text-body font-medium text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring sm:p-5">
        <input
          type="checkbox"
          checked={accepted}
          disabled={disabled}
          onChange={(e) => onAccept(e.target.checked)}
          className="h-6 w-6 shrink-0 accent-accent"
        />
        <span>I understand. If I lose every device that opens this account, I lose the money in the vault, and A-Identity cannot get it back.</span>
      </label>
    </div>
  )
}

/**
 * The permanent badge: how many passkeys can sign for this account, read live from its
 * context rules, with the single-device warning in the warn colour. `refreshKey` lets the
 * page ask for a re-read after adding a device. `vaultDeployed` sets the advice: a second
 * device is added after the vault deploy, which refuses an account with more than one rule.
 */
export function RecoveryBadge({
  net,
  contractId,
  refreshKey,
  vaultDeployed,
}: {
  net: PasskeyNetwork
  contractId: string
  refreshKey: number
  vaultDeployed: boolean
}) {
  const [snap, setSnap] = useState<SignerSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const read = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setSnap(await readSigners(net))
    } catch (e) {
      setError(passkeyErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [net])

  useEffect(() => {
    void read()
  }, [read, contractId, refreshKey])

  const n = snap?.passkeys.length ?? null
  const single = n === 1
  return (
    <div className={`rounded-panel p-5 sm:p-6 ${single ? 'bg-card ring-2 ring-inset ring-warn/45' : 'bg-card'}`} aria-live="polite">
      <div className="flex flex-wrap items-center gap-2">
        <KeyRound size={20} aria-hidden="true" className={single ? 'text-warn' : 'text-foreground/75'} />
        <span className="text-body font-semibold text-foreground">Who can open your account</span>
        {loading && <Loader2 size={16} aria-label="Reading" className="animate-spin text-foreground/75" />}
        {n !== null && <Chip tone={single ? 'warn' : 'ok'}>{n === 1 ? '1 device' : `${n} devices`}</Chip>}
        <Chip tone="muted">read live</Chip>
      </div>
      {single && (
        <p className="mt-2 flex items-start gap-2 text-body font-semibold text-warn">
          <TriangleAlert size={18} aria-hidden="true" className="mt-1 shrink-0" />
          Only one device. If you lose it, you cannot get in.{' '}
          {vaultDeployed ? 'Add a second one in step 8.' : 'Add a second one in step 8, once your vault is set up.'}
        </p>
      )}
      {snap && snap.passkeys.length > 0 && (
        <ul className="mt-2 grid gap-1 text-small text-foreground/80">
          {snap.passkeys.map((p) => (
            <li key={`${p.ruleId}-${p.credentialId ?? 'x'}`}>
              {p.label ? `"${p.label}": ` : ''}
              {p.thisBrowser ? deviceClassLabel(p.device) : 'a device this browser does not know'}
              {p.current ? ' (signed in now)' : ''}
              <span data-dev className="text-foreground/75">
                {' '}
                Rule {p.ruleId}, {p.ruleName}.
              </span>
            </li>
          ))}
        </ul>
      )}
      {snap && snap.otherSigners > 0 && (
        <p className="mt-2 text-small text-warn">
          {snap.otherSigners === 1 ? '1 other key' : `${snap.otherSigners} other keys`} can also open this account, and {snap.otherSigners === 1 ? 'it is' : 'they are'} not of the kind this page makes.
        </p>
      )}
      {error && <p className="mt-2 text-small text-danger">We could not read who can open your account: {error}</p>}
      <p className="mt-1 text-small">
        <DocLinks />
      </p>
    </div>
  )
}
