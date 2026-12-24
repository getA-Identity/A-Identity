/**
 * Add USDC to a vault from the wallet connected here: a form, a review screen, the wallet.
 *
 * A deposit is one call of the token's own transfer(from, to, amount), with the connected
 * account as the sender, the transaction source and the fee payer. It is built in this
 * browser, simulated on a public RPC and sent straight there, so it needs no session and no
 * backend of ours. Anyone can add money to a vault and only the owner can take it out, which
 * the form says when the connected account is not the owner.
 *
 * What the sender holds is read from the ledger (the token's balance view). While that read
 * has not answered, or after it failed, nothing can be reviewed: a failed read is shown as
 * failed and never as zero. On mainnet one deposit carries at most the coded ceiling and the
 * real-money box has to be ticked; the signing code checks that box again on its own.
 */
import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { depositExpired, prepareDepositVault, signAndSubmitDeposit, STEP_LABEL, type PreparedDeposit } from '../../../lib/stellar/vault'
import { isRealMoney, loadVaultTx, rpcUrlsFor, vaultBuildFor } from '../../../lib/stellar/vault-direct'
import type { StellarVaultBuild } from '../../../lib/stellar/vault-builds.generated'
import type { TokenBalance } from '../../../lib/stellar/vault-tx'
import { networkWord, type VaultRead } from '../../../lib/stellar/vault-read'
import FailureNotice from './FailureNotice'
import type { Receipt } from './TxReceipt'
import { useMainnetAck } from './useMainnetAck'
import { receiptOf, useOwnerRun } from './useOwnerRun'
import { Mono } from './bits'

const INPUT =
  'mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-ring'

type VaultTx = Awaited<ReturnType<typeof loadVaultTx>>

/** What the form knows from the ledger about the sender, once the read has answered. */
type Facts =
  | { state: 'unavailable'; reason: string }
  | { state: 'ready'; tx: VaultTx; build: StellarVaultBuild; balance: TokenBalance | null; balanceFailure: string | null }

async function readFacts(network: string, depositor: string): Promise<Facts> {
  const build = vaultBuildFor(network)
  if (!build || !build.token) return { state: 'unavailable', reason: 'No USDC contract is recorded for this network, so nothing can be added here.' }
  let tx: VaultTx
  try {
    tx = await loadVaultTx()
  } catch {
    return { state: 'unavailable', reason: 'The transaction builder did not load, so nothing can be added right now.' }
  }
  try {
    const balance = await tx.readTokenBalance({
      rpcUrls: rpcUrlsFor(build),
      networkPassphrase: build.networkPassphrase,
      token: build.token.address,
      account: depositor,
    })
    return { state: 'ready', tx, build, balance, balanceFailure: null }
  } catch (e) {
    return { state: 'ready', tx, build, balance: null, balanceFailure: e instanceof Error ? e.message : 'the ledger read did not answer' }
  }
}

export default function DepositForm({
  vault,
  depositor,
  onReceipt,
  held = false,
}: {
  vault: VaultRead
  /** The account connected here: the sender. It does not have to be the vault's owner. */
  depositor: string
  onReceipt: (r: Receipt) => void
  /** A transaction for this vault is still pending: nothing new is prepared or signed. */
  held?: boolean
}) {
  const [amount, setAmount] = useState('')
  const [prepared, setPrepared] = useState<PreparedDeposit | null>(null)
  const [round, setRound] = useState(0)
  const [read, setRead] = useState<{ key: string; facts: Facts } | null>(null)
  const { busy, step, failure, setFailure, run } = useOwnerRun()
  const ticked = useMainnetAck()

  const sym = vault.tokenSymbol || 'USDC'
  const realMoney = vault.realMoney || isRealMoney(vault.network)
  const needsTick = realMoney && !ticked
  const notOwner = depositor !== vault.owner
  const amountId = `deposit-amount-${vault.contract.slice(0, 8)}`
  const where = `Stellar ${networkWord(vault.network)}`

  // The sender's balance, read from the ledger when the form opens, when the account or the
  // network changes, and after each deposit. A read made for another key is not shown.
  const key = `${vault.network}:${depositor}:${round}`
  useEffect(() => {
    let alive = true
    void readFacts(vault.network, depositor).then((facts) => {
      if (alive) setRead({ key, facts })
    })
    return () => {
      alive = false
    }
  }, [key, vault.network, depositor])
  const facts = read && read.key === key ? read.facts : null

  const ready = facts?.state === 'ready' ? facts : null
  const ceilingSentence = ready ? ready.tx.depositCeilingSentence(ready.build) : null
  // The field is judged while it is typed in, with the same checks the plan runs before a
  // transaction is built. An empty field is not an error yet.
  const balanceRead = ready?.balance ?? null
  // Only a balance the ledger answered with a number is compared with the amount. A missing
  // trustline and a failed read have their own sentence above the field and block the review.
  const holds = balanceRead?.state === 'read' ? balanceRead : null
  const problem = ready && amount.trim() !== '' ? ready.tx.depositFieldProblem({ build: ready.build, amount, balance: holds ?? undefined }) : null

  const input = () => ({ network: vault.network, contract: vault.contract, owner: vault.owner, depositor, amount: amount.trim() })

  const review = (e: FormEvent) => {
    e.preventDefault()
    setFailure(null)
    if (!holds || problem || amount.trim() === '') return
    void run('prepare', async (onStep) => {
      const p = await prepareDepositVault(input(), onStep)
      setPrepared(p)
      return p
    })
  }

  const confirm = () => {
    if (!prepared) return
    void run('confirm', async (onStep) => {
      // A review screen can sit open past the envelope's time bound. Prepare it again rather
      // than hand the wallet something the network will refuse as too late.
      const current = depositExpired(prepared) ? await prepareDepositVault(prepared.input, onStep) : prepared
      const r = await signAndSubmitDeposit(current, onStep)
      onReceipt(receiptOf(`Deposit of ${current.amount} ${current.tokenSymbol}`, vault.network, r))
      setPrepared(null)
      setAmount('')
      setRound((n) => n + 1)
      return r
    })
  }

  const working = busy !== null
  const stepLabel = step ? `${STEP_LABEL[step]}...` : 'Working...'

  if (prepared) {
    return (
      <section aria-label={`Add ${sym}`} className="rounded-xl border border-border bg-background/60 p-4">
        <h4 className="text-sm font-semibold text-foreground">Review the deposit</h4>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-foreground/50">Amount</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
              {prepared.amount} {prepared.tokenSymbol}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-foreground/50">Network fee (paid by your account)</dt>
            <dd className="mt-0.5 text-foreground">{prepared.feeXlm} XLM</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-foreground/50">From your connected account</dt>
            <dd className="mt-0.5">
              <Mono>{prepared.input.depositor}</Mono>
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-foreground/50">To vault, on {where}</dt>
            <dd className="mt-0.5">
              <Mono>{prepared.input.contract}</Mono>
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-foreground/60">
          Your wallet will show one call: transfer on the {prepared.tokenSymbol} contract <Mono>{prepared.tokenAddress}</Mono>. Once it lands, only
          the vault's owner can take the money out.
        </p>
        {prepared.depositorIsOwner === false && (
          <p className="mt-3 rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-foreground/85">
            You are not this vault's owner. Money you add can only be withdrawn by the owner.
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={confirm}
            disabled={working || held || needsTick}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {working && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            {working ? stepLabel : 'Confirm in wallet'}
          </button>
          <button
            type="button"
            onClick={() => {
              setPrepared(null)
              setFailure(null)
            }}
            disabled={working}
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-sm font-semibold text-foreground/80 hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <ArrowLeft size={14} aria-hidden="true" /> Back
          </button>
        </div>
        {failure && (
          <div className="mt-3">
            <FailureNotice failure={failure} owner={depositor} network={vault.network} />
          </div>
        )}
      </section>
    )
  }

  return (
    <section aria-label={`Add ${sym}`} className="rounded-xl border border-border bg-background/60 p-4">
      <h4 className="text-sm font-semibold text-foreground">Add {sym} to this vault</h4>
      <div className="mt-2 space-y-3">
        <p className="text-xs text-foreground/65">
          One transfer from your connected account to the vault. It is built in this browser, signed in your wallet and sent straight to a
          public Stellar RPC, so it needs no session and no server of ours.
        </p>

        {facts === null && (
          <p className="inline-flex items-center gap-1.5 text-xs text-foreground/65">
            <Loader2 size={12} className="animate-spin" aria-hidden="true" /> Reading what your account holds on {where}...
          </p>
        )}
        {facts?.state === 'unavailable' && (
          <p role="alert" className="text-xs font-semibold text-danger">
            {facts.reason}
          </p>
        )}
        {ready && balanceRead?.state === 'read' && (
          <p className="text-xs text-foreground/75">
            Your connected account holds{' '}
            <span className="font-semibold tabular-nums text-foreground">
              {ready.tx.formatUnits(balanceRead.raw, ready.build.token?.decimals ?? vault.decimals)} {sym}
            </span>{' '}
            on {where}, read from the ledger.
          </p>
        )}
        {ready && balanceRead?.state === 'no_trustline' && (
          <p className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-foreground/85">
            Your connected account has no {sym} trustline on {where}, so it holds no {sym} to add. Add the trustline and some {sym} in your
            wallet, then read the balance again.
          </p>
        )}
        {ready && balanceRead === null && (
          <p role="alert" className="text-xs font-semibold text-danger">
            Your {sym} balance could not be read from the ledger ({ready.balanceFailure ?? 'the read did not answer'}). It is not shown as
            zero, and nothing can be added until it is read.
          </p>
        )}
        {facts !== null && (
          <button
            type="button"
            onClick={() => setRound((n) => n + 1)}
            disabled={working}
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-semibold text-foreground/80 hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <RefreshCw size={12} aria-hidden="true" /> Read the balance again
          </button>
        )}

        {ceilingSentence && (
          <p className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-foreground/85">
            {ceilingSentence} This is real {sym}, and it leaves your account when the transaction lands.
          </p>
        )}
        {notOwner && (
          <p className="rounded-lg border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-foreground/85">
            You are not this vault's owner. Money you add can only be withdrawn by the owner.
          </p>
        )}

        <form onSubmit={review} className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_auto] sm:items-end sm:justify-start">
          <div>
            <label htmlFor={amountId} className="text-[11px] font-semibold text-foreground/65">
              Amount ({sym})
            </label>
            <input
              id={amountId}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              aria-invalid={problem ? true : undefined}
              className={INPUT}
            />
          </div>
          <button
            type="submit"
            disabled={working || held || needsTick || !holds || Boolean(problem) || amount.trim() === ''}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {working && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
            {working ? stepLabel : 'Review deposit'}
          </button>
        </form>
        {problem && (
          <p role="alert" className="text-xs font-semibold text-danger">
            {problem.reason}
          </p>
        )}
        {needsTick && <p className="text-xs text-foreground/60">Tick the real-money box above first.</p>}
        <p className="text-[11px] text-foreground/55">
          Review builds the exact transfer and simulates it, and shows the network fee. Nothing is signed until you confirm on the next
          screen.
        </p>
        {failure && <FailureNotice failure={failure} owner={depositor} network={vault.network} />}
      </div>
    </section>
  )
}
