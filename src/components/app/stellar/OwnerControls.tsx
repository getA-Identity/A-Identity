/**
 * The owner's controls on a testnet vault whose owner is the wallet connected here.
 *
 * The page mounts this only after it has established, from a live read, that the connected
 * account IS the owner, that the wallet reports the vault's network, and that the vault is
 * on testnet. It is never mounted for a pubnet vault, so no pubnet control exists to be
 * enabled by mistake.
 *
 * Each action is prepared by the backend, signed by the wallet as a whole transaction whose
 * source is the owner account (so the owner pays the fee and no separate auth entry exists),
 * and submitted by the backend. The backend can build and broadcast; it cannot sign.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Loader2, LogIn } from 'lucide-react'
import { useLiveField } from '../arc/useLiveField'
import { ownerAction, STEP_LABEL } from '../../../lib/stellar/vault'
import { parseAmount, type VaultRead } from '../../../lib/stellar/vault-read'
import type { WalletSigner } from '../../../lib/wallet/types'
import FailureNotice from './FailureNotice'
import FreezeButton from './FreezeButton'
import type { Receipt } from './TxReceipt'
import WithdrawFlow from './WithdrawFlow'
import { Button } from '../../ui/button'
import { Action, ActionList } from './Action'
import { Mono, OpenMark } from './bits'
import { INPUT, LABEL, NOTE, SAY, SUMMARY, TICK, TICK_BOX } from './look'
import { useOwnerSession } from './useOwnerSession'
import { receiptOf, useOwnerRun } from './useOwnerRun'

export default function OwnerControls({
  vault,
  signer,
  onReceipt,
  pending = false,
}: {
  vault: VaultRead
  signer: WalletSigner
  onReceipt: (r: Receipt) => void
  /**
   * True while a transaction this page submitted for the vault has no ledger yet. Every
   * control is held until it lands or fails: the receipt says "do not sign it again", and a
   * button that stays live invites exactly that.
   */
  pending?: boolean
}) {
  const session = useOwnerSession(signer.address, signer)

  const signInButton = (
    <span className="mt-2 flex flex-wrap items-center gap-3">
      <Button onClick={() => void session.signIn()} disabled={session.signingIn}>
        {session.signingIn ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <LogIn size={16} aria-hidden="true" />}
        {session.signingIn ? 'Waiting for your wallet...' : 'Sign in with this wallet'}
      </Button>
      {session.error && <span className="text-[15px] font-medium text-danger">{session.error}</span>}
    </span>
  )

  if (session.cover === 'checking')
    return <p className={SAY}>Checking whether your session can prepare calls for this account...</p>

  if (session.cover !== 'covered')
    return (
      <div className="space-y-4">
        <FailureNotice
          failure={{ code: 'no_session', message: '' }}
          owner={vault.owner}
          network={vault.network}
          signIn={signInButton}
        />
        {session.cover === 'other-account' && (
          <p className={SAY}>
            You are signed in as {session.sessionAddress ? <Mono>{session.sessionAddress}</Mono> : 'another account'}, which is not this
            wallet and does not have it linked. Signing in with this wallet replaces that session. To keep it instead, link this wallet
            from your Profile page.
          </p>
        )}
      </div>
    )

  return (
    <div className="space-y-5">
      {pending && (
        <p className={NOTE.careful}>
          A transaction is still pending. The controls come back once it lands or fails, so nothing is signed twice.
        </p>
      )}
      <p className="max-w-[70ch] text-[16px] leading-relaxed text-foreground/80">
        Each action is one transaction from your own wallet. The network fee is a small amount of XLM, and your wallet prompt shows it before you sign anything.
      </p>
      <ActionList>
        <Action title="Freeze" about="Stops every payment by the agent, or lets the limits decide again. The money stays in the vault.">
          <FreezeButton
            network={vault.network}
            contract={vault.contract}
            owner={vault.owner}
            frozen={vault.frozen}
            onReceipt={onReceipt}
            signIn={signInButton}
            held={pending}
          />
        </Action>
        <Action title={`Withdraw ${vault.tokenSymbol || 'USDC'}`} about={`Sends ${vault.tokenSymbol || 'USDC'} out of the vault, to your account or to an address you type.`}>
          <WithdrawFlow
            network={vault.network}
            contract={vault.contract}
            owner={vault.owner}
            balance={vault.balance}
            decimals={vault.decimals}
            tokenSymbol={vault.tokenSymbol}
            onReceipt={onReceipt}
            signIn={signInButton}
            held={pending}
          />
        </Action>
        <PolicyForm vault={vault} onReceipt={onReceipt} signIn={signInButton} held={pending} />
      </ActionList>
    </div>
  )
}

/**
 * The policy itself, as a secondary form: daily cap, the single-payment ceiling, and
 * whether the allowlist is enforced. All three are sent together because set_policy takes
 * all three; every field follows the latest read until the owner edits it, and an edit lasts only
 * while the value it was made against holds, so an untouched field stays as it is.
 */
function PolicyForm({
  vault,
  onReceipt,
  signIn,
  held,
}: {
  vault: VaultRead
  onReceipt: (r: Receipt) => void
  signIn: ReactNode
  /** A transaction for this vault is still pending: nothing new is prepared until it is not. */
  held: boolean
}) {
  const [cap, setCap, clearCap] = useLiveField(vault.dailyCap.display)
  const [ceiling, setCeiling, clearCeiling] = useLiveField(vault.autoApproveMax.display)
  const [allowlist, setAllowlist, clearAllowlist] = useLiveField(vault.allowlistEnabled)
  const [invalid, setInvalid] = useState<string | null>(null)
  const { busy, step, failure, run } = useOwnerRun()
  const sym = vault.tokenSymbol || 'USDC'
  const id = vault.contract.slice(0, 8)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const c = parseAmount(cap, vault.decimals)
    const a = parseAmount(ceiling, vault.decimals)
    if (c === null || a === null) {
      setInvalid(`Enter amounts above 0, with at most ${vault.decimals} decimal places.`)
      return
    }
    if (c === 0n || a === 0n) {
      setInvalid('A limit of 0 means NO LIMIT in this contract, not no spending, so this page refuses it. Set both above 0. To stop the agent, freeze the vault.')
      return
    }
    setInvalid(null)
    void run('policy', async (onStep) => {
      const r = await ownerAction({
        network: vault.network,
        contract: vault.contract,
        source: vault.owner,
        action: 'set_policy',
        args: { dailyCapUsd: Number(cap.trim()), autoApproveUsd: Number(ceiling.trim()), allowlistEnabled: allowlist },
        onStep,
      })
      onReceipt(receiptOf('Policy change', vault.network, r))
      clearCap()
      clearCeiling()
      clearAllowlist()
      return r
    })
  }

  return (
    <details className="group py-4 last:pb-0">
      <summary className={SUMMARY}>
        Change the policy (daily cap, per-payment ceiling, allowlist)
        <OpenMark />
      </summary>
      <form onSubmit={submit} className="grid gap-x-5 gap-y-5 pb-4 pt-3 xl:grid-cols-3 xl:items-end">
        <div>
          <label htmlFor={`cap-${id}`} className={LABEL}>
            Daily cap ({sym}, above 0)
          </label>
          <input
            id={`cap-${id}`}
            inputMode="decimal"
            value={cap}
            onChange={(e) => setCap(e.target.value)}
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor={`ceiling-${id}`} className={LABEL}>
            Largest auto-approved payment ({sym}, above 0)
          </label>
          <input
            id={`ceiling-${id}`}
            inputMode="decimal"
            value={ceiling}
            onChange={(e) => setCeiling(e.target.value)}
            className={INPUT}
          />
        </div>
        <label className={`${TICK} min-h-12 items-center`}>
          <input type="checkbox" checked={allowlist} onChange={(e) => setAllowlist(e.target.checked)} className={`${TICK_BOX} mt-0`} />
          Enforce the allowlist
        </label>
        {!allowlist && vault.allowlistEnabled && (
          <p className={`${NOTE.careful} xl:col-span-3`}>
            This turns the allowlist off: the agent key can then pay any address, within the cap and the ceiling. The list itself stays on the
            contract, so turning it on again brings the same payees back.
          </p>
        )}
        <p className="max-w-[75ch] text-[15px] leading-relaxed text-foreground/75 xl:col-span-3">
          The day resets at 00:00 UTC. Around that reset up to twice the cap can go within seconds, so set it to half the most you would accept
          losing quickly. Lowering it does not undo what was already spent today, and the new cap applies again after 00:00 UTC. To stop the
          agent now, freeze the vault. A payment you send as the owner (owner_pay) counts toward the agent's day and can stop the agent until
          00:00 UTC, unless you raise the cap. A withdrawal does not count.
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 xl:col-span-3">
          <Button type="submit" variant="inverse" disabled={busy !== null || held}>
            {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
            {busy ? `${step ? STEP_LABEL[step] : 'Working'}...` : 'Set the policy'}
          </Button>
          <span className="text-[15px] text-foreground/75">Your wallet prompt shows the call and the fee before anything is signed.</span>
        </div>
      </form>
      {invalid && (
        <p role="alert" className="pb-3 text-[15px] font-medium text-danger">
          {invalid}
        </p>
      )}
      {failure && (
        <div className="pb-4">
          <FailureNotice failure={failure} owner={vault.owner} network={vault.network} signIn={signIn} />
        </div>
      )}
    </details>
  )
}
