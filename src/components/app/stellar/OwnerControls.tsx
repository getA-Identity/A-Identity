/**
 * The owner's controls on a vault whose owner is the wallet connected here.
 *
 * The page mounts this only after it has established, from a live read, that the connected
 * account IS the owner and that the wallet reports the vault's network. For a mainnet vault
 * it asks for more first: the owner is read from the ledger in this browser, the vault must
 * not run the first contract version, and the real-money box must be ticked. The signing
 * code checks that box again on its own (vault.ts), so no mainnet control signs without it.
 *
 * When our backend cannot prepare calls (no session, or it is not reachable), the freeze is
 * still offered: built here, signed by the wallet, sent straight to a public RPC.
 *
 * Each action is prepared by the backend, signed by the wallet as a whole transaction whose
 * source is the owner account (so the owner pays the fee and no separate auth entry exists),
 * and submitted by the backend. The backend can build and broadcast; it cannot sign.
 *
 * On a real-money network none of the backend part applies. Every owner call is built in
 * this browser and sent straight to a public RPC (vault.ts), so the controls wait for no
 * session with our backend and are all shown without one: an owner can freeze, withdraw and
 * change the policy with our server switched off.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Loader2, LogIn } from 'lucide-react'
import { useLiveField } from '../arc/useLiveField'
import { ownerAction, STEP_LABEL } from '../../../lib/stellar/vault'
import { vaultBuildFor } from '../../../lib/stellar/vault-direct'
import { parseAmount, type VaultRead } from '../../../lib/stellar/vault-read'
import type { WalletSigner } from '../../../lib/wallet/types'
import DepositForm from './DepositForm'
import FailureNotice from './FailureNotice'
import FreezeButton from './FreezeButton'
import type { Receipt } from './TxReceipt'
import WithdrawFlow from './WithdrawFlow'
import { Mono } from './bits'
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
  // Real money: nothing below asks our backend to prepare or submit, so a session is not
  // what stands between the owner and a withdrawal. On testnet the backend builds the calls
  // and only does that for a signed-in session.
  const needsSession = !vault.realMoney

  const signInButton = (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => void session.signIn()}
        disabled={session.signingIn}
        className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        {session.signingIn ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <LogIn size={12} aria-hidden="true" />}
        {session.signingIn ? 'Waiting for your wallet...' : 'Sign in with this wallet'}
      </button>
      {session.error && <span className="text-xs font-semibold text-danger">{session.error}</span>}
    </span>
  )

  if (needsSession && session.cover === 'checking')
    return <p className="text-sm text-foreground/65">Checking whether your session can prepare calls for this account...</p>

  if (needsSession && session.cover !== 'covered')
    return (
      <div className="space-y-2">
        <FailureNotice
          failure={{ code: 'no_session', message: '' }}
          owner={vault.owner}
          network={vault.network}
          signIn={signInButton}
        />
        {session.cover === 'other-account' && (
          <p className="text-xs text-foreground/65">
            You are signed in as {session.sessionAddress ? <Mono>{session.sessionAddress}</Mono> : 'another account'}, which is not this
            wallet and does not have it linked. Signing in with this wallet replaces that session. To keep it instead, link this wallet
            from your Profile page.
          </p>
        )}
        <section aria-label="Freeze without our backend" className="rounded-xl border border-border bg-background/60 p-4">
          <h4 className="text-sm font-semibold text-foreground">Freeze without our backend</h4>
          <p className="mt-1 text-xs text-foreground/65">
            A freeze does not need a session or our server: the call is built in this browser, your wallet signs it, and it goes straight
            to a public Stellar RPC.
          </p>
          <div className="mt-2">
            <FreezeButton
              network={vault.network}
              contract={vault.contract}
              owner={vault.owner}
              frozen={vault.frozen}
              onReceipt={onReceipt}
              held={pending}
              transport="direct"
            />
          </div>
        </section>
        <DepositForm vault={vault} depositor={signer.address} onReceipt={onReceipt} held={pending} />
      </div>
    )

  return (
    <div className="space-y-4">
      {pending && (
        <p className="rounded-xl border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-foreground/85">
          A transaction is still pending. The controls come back once it lands or fails, so nothing is signed twice.
        </p>
      )}
      <section aria-label="Freeze" className="rounded-xl border border-border bg-background/60 p-4">
        <h4 className="text-sm font-semibold text-foreground">Freeze</h4>
        <div className="mt-2">
          <FreezeButton
            network={vault.network}
            contract={vault.contract}
            owner={vault.owner}
            frozen={vault.frozen}
            onReceipt={onReceipt}
            signIn={signInButton}
            held={pending}
          />
        </div>
      </section>

      <section aria-label="Withdraw" className="rounded-xl border border-border bg-background/60 p-4">
        <h4 className="text-sm font-semibold text-foreground">Withdraw {vault.tokenSymbol || 'USDC'} to an account</h4>
        <div className="mt-2">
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
        </div>
      </section>

      <DepositForm vault={vault} depositor={signer.address} onReceipt={onReceipt} held={pending} />

      <PolicyForm vault={vault} onReceipt={onReceipt} signIn={signInButton} held={pending} />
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
  // Real money: the same coded limits a vault created from this page starts with.
  const limits = vault.realMoney ? (vaultBuildFor(vault.network)?.newVaultLimits ?? null) : null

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
    if (limits) {
      const maxCap = parseAmount(limits.dailyCap, vault.decimals)
      const maxPay = parseAmount(limits.perPayment, vault.decimals)
      if (maxCap === null || maxPay === null || c > maxCap || a > maxPay) {
        setInvalid(`On mainnet this page sets at most ${limits.dailyCap} ${sym} a day and ${limits.perPayment} ${sym} a payment.`)
        return
      }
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
    <details className="rounded-xl border border-border bg-background/60 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        Change the policy (daily cap, per-payment ceiling, allowlist)
      </summary>
      <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-3 sm:items-end">
        <div>
          <label htmlFor={`cap-${id}`} className="text-[11px] font-semibold text-foreground/65">
            Daily cap ({sym}, above 0)
          </label>
          <input
            id={`cap-${id}`}
            inputMode="decimal"
            value={cap}
            onChange={(e) => setCap(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div>
          <label htmlFor={`ceiling-${id}`} className="text-[11px] font-semibold text-foreground/65">
            Largest auto-approved payment ({sym}, above 0)
          </label>
          <input
            id={`ceiling-${id}`}
            inputMode="decimal"
            value={ceiling}
            onChange={(e) => setCeiling(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={allowlist} onChange={(e) => setAllowlist(e.target.checked)} className="h-4 w-4 accent-accent" />
          Enforce the allowlist
        </label>
        {!allowlist && vault.allowlistEnabled && (
          <p className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-foreground/85 sm:col-span-3">
            This turns the allowlist off: the agent key can then pay any address, within the cap and the ceiling. The list itself stays on the
            contract, so turning it on again brings the same payees back.
          </p>
        )}
        {limits && (
          <p className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-foreground/85 sm:col-span-3">
            Mainnet, real money: this page sets a daily cap of at most {limits.dailyCap} {sym} and a single payment of at most{' '}
            {limits.perPayment} {sym}.
          </p>
        )}
        <p className="text-xs text-foreground/75 sm:col-span-3">
          The day resets at 00:00 UTC. Around that reset up to twice the cap can go within seconds, so set it to half the most you would accept
          losing quickly. Lowering it does not undo what was already spent today, and the new cap applies again after 00:00 UTC. To stop the
          agent now, freeze the vault. A payment you send as the owner (owner_pay) counts toward the agent's day and can stop the agent until
          00:00 UTC, unless you raise the cap. A withdrawal does not count.
        </p>
        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={busy !== null || held}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            {busy ? `${step ? STEP_LABEL[step] : 'Working'}...` : 'Set the policy'}
          </button>
          <span className="ml-2 text-xs text-foreground/60">Your wallet prompt shows the call and the fee before anything is signed.</span>
        </div>
      </form>
      {invalid && (
        <p role="alert" className="mt-2 text-xs font-semibold text-danger">
          {invalid}
        </p>
      )}
      {failure && (
        <div className="mt-3">
          <FailureNotice failure={failure} owner={vault.owner} network={vault.network} signIn={signIn} />
        </div>
      )}
    </details>
  )
}
