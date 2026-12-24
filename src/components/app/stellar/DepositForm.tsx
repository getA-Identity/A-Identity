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
import { DEPOSIT, TICK_FIRST } from '../../../lib/stellar/owner-copy'
import { depositExpired, prepareDepositVault, signAndSubmitDeposit, STEP_LABEL, type PreparedDeposit } from '../../../lib/stellar/vault'
import { isRealMoney, loadVaultTx, rpcUrlsFor, vaultBuildFor } from '../../../lib/stellar/vault-direct'
import type { StellarVaultBuild } from '../../../lib/stellar/vault-builds.generated'
import type { TokenBalance } from '../../../lib/stellar/vault-tx'
import type { VaultRead } from '../../../lib/stellar/vault-read'
import { Button } from '../../ui/button'
import FailureNotice from './FailureNotice'
import type { Receipt } from './TxReceipt'
import { Mono } from './bits'
import { INPUT, LABEL, NOTE, WELL, moneyWord } from './look'
import { useMainnetAck } from './useMainnetAck'
import { receiptOf, useOwnerRun } from './useOwnerRun'

type VaultTx = Awaited<ReturnType<typeof loadVaultTx>>

/** What the form knows from the ledger about the sender, once the read has answered. */
type Facts =
  | { state: 'unavailable'; reason: string }
  | { state: 'ready'; tx: VaultTx; build: StellarVaultBuild; balance: TokenBalance | null; balanceFailure: string | null }

async function readFacts(network: string, depositor: string): Promise<Facts> {
  const build = vaultBuildFor(network)
  if (!build || !build.token) return { state: 'unavailable', reason: 'We have no record of USDC on this network, so nothing can be added here.' }
  let tx: VaultTx
  try {
    tx = await loadVaultTx()
  } catch {
    return { state: 'unavailable', reason: 'A part of this page did not load, so nothing can be added right now. Reload the page to try again.' }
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
    return { state: 'ready', tx, build, balance: null, balanceFailure: e instanceof Error ? e.message : 'the network did not answer' }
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
  const where = `Stellar, ${moneyWord(vault.network)}`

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
      <div className="space-y-3">
        <div className={WELL}>
          <h4 className="text-sub font-semibold">Review the deposit</h4>
          <dl className="mt-5 grid gap-5 text-body sm:grid-cols-2">
            <div>
              <dt className="text-small text-foreground/75">Amount</dt>
              <dd className="mt-0.5 text-title font-semibold tabular-nums text-foreground">
                {prepared.amount} {prepared.tokenSymbol}
              </dd>
            </div>
            <div>
              <dt className="text-small text-foreground/75">Network fee (paid by your account)</dt>
              <dd className="mt-0.5 text-foreground">{prepared.feeXlm} XLM</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-small text-foreground/75">From the account in your wallet</dt>
              <dd className="mt-0.5">
                <Mono>{prepared.input.depositor}</Mono>
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-small text-foreground/75">To this vault on {where}</dt>
              <dd className="mt-0.5">
                <Mono>{prepared.input.contract}</Mono>
              </dd>
            </div>
          </dl>
          <p className="mt-5 max-w-[70ch] text-small text-foreground/75">{DEPOSIT.afterwards}</p>
          {prepared.depositorIsOwner === false && <p className={`${NOTE.careful} mt-4`}>{DEPOSIT.notOwner}</p>}
          <p data-dev className="mt-4 text-small text-foreground/75">
            For developers: your wallet will show one call, transfer on the {prepared.tokenSymbol} contract <Mono>{prepared.tokenAddress}</Mono>.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button onClick={confirm} disabled={working || held || needsTick}>
              {working && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {working ? stepLabel : 'Confirm in wallet'}
            </Button>
            <Button
              onClick={() => {
                setPrepared(null)
                setFailure(null)
              }}
              disabled={working}
              variant="ghost"
            >
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </Button>
          </div>
          {needsTick && <p className="mt-3 text-small text-foreground/75">{TICK_FIRST}</p>}
        </div>
        {failure && <FailureNotice failure={failure} owner={depositor} network={vault.network} />}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <p className="max-w-[70ch] text-small text-foreground/75">{DEPOSIT.how}</p>

      {facts === null && (
        <p role="status" className="flex items-center gap-2.5 text-small text-foreground/75">
          <Loader2 size={15} className="shrink-0 animate-spin" aria-hidden="true" /> Reading what your account holds on {where}...
        </p>
      )}
      {facts?.state === 'unavailable' && (
        <p role="alert" className="text-small font-medium text-danger">
          {facts.reason}
        </p>
      )}
      {ready && balanceRead?.state === 'read' && (
        <p className="text-body text-foreground/80">
          Your account holds{' '}
          <span className="font-semibold tabular-nums text-foreground">
            {ready.tx.formatUnits(balanceRead.raw, ready.build.token?.decimals ?? vault.decimals)} {sym}
          </span>{' '}
          on {where}, read live from the network.
        </p>
      )}
      {ready && balanceRead?.state === 'no_trustline' && (
        <p className={NOTE.careful}>
          Your account has not added {sym} yet on {where}, so it holds none to add. Add {sym} to the account in your wallet (wallets call this a
          trustline), get some {sym}, then read the balance again.
        </p>
      )}
      {ready && balanceRead === null && (
        <p role="alert" className={NOTE.stop}>
          Your {sym} balance could not be read from the network ({ready.balanceFailure ?? 'the read did not answer'}). It is not shown as zero,
          and nothing can be added until it is read.
        </p>
      )}
      {facts !== null && (
        <Button variant="secondary" size="sm" onClick={() => setRound((n) => n + 1)} disabled={working}>
          <RefreshCw size={14} aria-hidden="true" /> {DEPOSIT.readAgain}
        </Button>
      )}

      {ceilingSentence && (
        <p className={NOTE.careful}>
          {ceilingSentence} {DEPOSIT.realMoney(sym)}
        </p>
      )}
      {notOwner && <p className={NOTE.careful}>{DEPOSIT.notOwner}</p>}

      <form onSubmit={review} className="grid gap-4">
        <div className="max-w-[320px]">
          <label htmlFor={amountId} className={LABEL}>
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
        {problem && (
          <p role="alert" className="text-small font-medium text-danger">
            {problem.reason}
          </p>
        )}
        <Button
          type="submit"
          variant="inverse"
          className="justify-self-start"
          disabled={working || held || needsTick || !holds || Boolean(problem) || amount.trim() === ''}
        >
          {working && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {working ? stepLabel : 'Review'}
        </Button>
      </form>
      {needsTick && <p className="text-small text-foreground/75">{TICK_FIRST}</p>}
      <p className="max-w-[70ch] text-small text-foreground/75">{DEPOSIT.reviewAbout}</p>
      {failure && <FailureNotice failure={failure} owner={depositor} network={vault.network} />}
    </div>
  )
}
