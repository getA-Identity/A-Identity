/**
 * Withdraw, in two steps: a form, then a review screen, then the wallet.
 *
 * Step one only PREPARES: the backend builds the exact withdraw call and simulates it, which
 * is also where a destination with no USDC trustline is caught, before anything is signed.
 * Step two restates what will happen (amount, token, destination, the network fee the
 * owner's account will pay, and whether a state restore rides along) and only its Confirm
 * opens the wallet. Money leaving a vault gets a second look; a freeze does not.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, Loader2 } from 'lucide-react'
import {
  prepareOwnerAction,
  preparedExpired,
  signAndSubmit,
  STEP_LABEL,
  type PreparedOwnerAction,
} from '../../../lib/stellar/vault'
import { ACCOUNT_ID, CONTRACT_ID, networkWord, parseAmount, type Amount } from '../../../lib/stellar/vault-read'
import FailureNotice from './FailureNotice'
import type { Receipt } from './TxReceipt'
import { receiptOf, useOwnerRun } from './useOwnerRun'
import { Button } from '../../ui/button'
import { Mono } from './bits'
import { INPUT, INPUT_MONO, LABEL, NOTE, WELL } from './look'

export default function WithdrawFlow({
  network,
  contract,
  owner,
  balance,
  decimals,
  tokenSymbol,
  onReceipt,
  signIn,
  held = false,
}: {
  network: string
  contract: string
  owner: string
  /** The live balance, for Max and for refusing an amount the vault does not hold. */
  balance: Amount | null
  decimals: number
  tokenSymbol: string
  onReceipt: (r: Receipt) => void
  signIn?: ReactNode
  /** A transaction for this vault is still pending: nothing new is prepared or signed. */
  held?: boolean
}) {
  const [amount, setAmount] = useState('')
  const [to, setTo] = useState(owner)
  const [invalid, setInvalid] = useState<string | null>(null)
  const [prepared, setPrepared] = useState<PreparedOwnerAction | null>(null)
  const { busy, step, failure, setFailure, run } = useOwnerRun()
  const sym = tokenSymbol || 'USDC'
  const amountId = `withdraw-amount-${contract.slice(0, 8)}`
  const toId = `withdraw-to-${contract.slice(0, 8)}`

  const input = (amt: string, dest: string) => ({
    network,
    contract,
    source: owner,
    action: 'withdraw' as const,
    args: { to: dest, amountUsd: Number(amt) },
  })

  const review = (e: FormEvent) => {
    e.preventDefault()
    setFailure(null)
    const raw = parseAmount(amount, decimals)
    if (raw === null || raw <= 0n) {
      setInvalid(`Enter an amount above 0, with at most ${decimals} decimal places.`)
      return
    }
    if (balance) {
      try {
        if (raw > BigInt(balance.raw)) {
          setInvalid(`The vault holds ${balance.display} ${sym}. Enter that much or less (Max fills it in).`)
          return
        }
      } catch {
        /* an unparseable balance leaves the check to the contract */
      }
    }
    const dest = to.trim()
    if (!ACCOUNT_ID.test(dest) && !CONTRACT_ID.test(dest)) {
      setInvalid('The destination must be a Stellar account (G..., 56 characters) or a contract (C...).')
      return
    }
    setInvalid(null)
    void run('prepare', async (onStep) => {
      const p = await prepareOwnerAction({ ...input(amount.trim(), dest), onStep })
      setPrepared(p)
      return p
    })
  }

  const confirm = () => {
    if (!prepared) return
    void run('confirm', async (onStep) => {
      // A review screen can sit open past the envelope's time bound. Prepare it again
      // rather than hand the wallet something the network will refuse as too late.
      const ready = preparedExpired(prepared) ? await prepareOwnerAction({ ...prepared.input, onStep }) : prepared
      const r = await signAndSubmit(ready, onStep)
      onReceipt(receiptOf(`Withdrawal of ${amount.trim()} ${sym}`, network, r))
      setPrepared(null)
      setAmount('')
      return r
    })
  }

  const working = busy !== null
  const stepLabel = step ? `${STEP_LABEL[step]}...` : 'Working...'

  if (prepared) {
    const dest = String(prepared.input.args?.to ?? '')
    return (
      <div className="space-y-3">
        <div className={WELL}>
          <h4 className="text-[19px] font-semibold tracking-[-0.018em]">Review the withdrawal</h4>
          <dl className="mt-5 grid gap-5 text-[16px] sm:grid-cols-2">
            <div>
              <dt className="text-[15px] text-foreground/75">Amount</dt>
              <dd className="mt-0.5 text-[24px] font-semibold tracking-[-0.025em] tabular-nums text-foreground">
                {amount.trim()} {sym}
              </dd>
            </div>
            <div>
              <dt className="text-[15px] text-foreground/75">Network fee (paid by your account)</dt>
              <dd className="mt-0.5 text-foreground">{prepared.feeXlm ? `${prepared.feeXlm} XLM` : 'Shown in your wallet prompt'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[15px] text-foreground/75">To</dt>
              <dd className="mt-0.5">
                <Mono>{dest}</Mono>
                {dest === owner && <span className="ml-2 text-[15px] text-foreground/75">(your owner account)</span>}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[15px] text-foreground/75">From vault, on Stellar {networkWord(network)}</dt>
              <dd className="mt-0.5">
                <Mono>{contract}</Mono>
              </dd>
            </div>
          </dl>
          {prepared.restoreNeeded && (
            <p className={`${NOTE.careful} mt-5`}>
              A restore is included: part of this vault's state was archived, so this transaction also restores it. That is why the fee
              is higher than usual. Nothing the vault holds was lost.
            </p>
          )}
          {prepared.summary && <p className="mt-4 text-[15px] text-foreground/75">Prepared call: {prepared.summary}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button
              onClick={confirm}
              disabled={working || held}
            >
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
        </div>
        {failure && <FailureNotice failure={failure} owner={owner} network={network} signIn={signIn} />}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <form onSubmit={review} className="grid gap-4">
        <div>
          <label htmlFor={amountId} className={LABEL}>
            Amount ({sym})
          </label>
          <div className="flex max-w-[320px] items-end gap-2">
            <input
              id={amountId}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className={INPUT}
            />
            <Button
              onClick={() => balance && setAmount(balance.display)}
              disabled={!balance}
              variant="secondary"
              className="min-h-12"
            >
              Max
            </Button>
          </div>
        </div>
        <div className="min-w-0">
          <label htmlFor={toId} className={LABEL}>
            Destination (defaults to your owner account)
          </label>
          <input
            id={toId}
            type="text"
            spellCheck={false}
            autoComplete="off"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={INPUT_MONO}
          />
        </div>
        <Button
          type="submit"
          disabled={working || held}
          variant="inverse"
          className="justify-self-start"
        >
          {working && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {working ? stepLabel : 'Review'}
        </Button>
      </form>
      <p className="text-[15px] leading-relaxed text-foreground/75">
        Review prepares the exact call and checks that the destination can hold {sym}. Nothing is signed until you confirm on the next
        screen.
      </p>
      {invalid && (
        <p role="alert" className="text-[15px] font-medium text-danger">
          {invalid}
        </p>
      )}
      {failure && <FailureNotice failure={failure} owner={owner} network={network} signIn={signIn} />}
    </div>
  )
}
