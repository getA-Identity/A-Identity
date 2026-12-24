import { useCallback, useEffect, useState } from 'react'
import { Loader2, Lock, LockOpen, RefreshCw } from 'lucide-react'
import {
  PASSKEY_STEP_LABEL,
  ownerSetFrozen,
  ownerWithdraw,
  passkeyErrorMessage,
  type ChainWrite,
  type PasskeyNetwork,
  type PasskeyStep,
} from '../../lib/stellar/passkey'
import { readPasskeyVault, type VaultRead } from '../../lib/stellar/passkey-api'
import { cn } from '../../lib/utils'
import { AddressLink, BTN, BTN_QUIET, Chip, INPUT, LABEL, WELL } from './bits'
import { fromRaw, money } from './format'
import TxResult from './TxResult'

/**
 * The owner's own levers on the vault (D3.5), each signed by the passkey through the smart
 * account and relayed: freeze or unfreeze, and withdraw, which is two steps on purpose
 * because it is the one action that moves money out. After each, the whole hash, who paid
 * the fee and what was signed. The vault's state above the buttons is read live and re-read
 * after every write, so the page never reports a freeze it has not seen.
 *
 * `disabled` is the page's hold (with real money, the box that has not been ticked): the two
 * buttons that sign are off and nothing is signed. Reading the vault stays on.
 */
export default function OwnerActions({
  net,
  vault,
  smartAccount,
  disabled = false,
  onSettled,
}: {
  net: PasskeyNetwork
  vault: string
  smartAccount: string
  /** The page holds every signature for now. */
  disabled?: boolean
  onSettled: (r: { label: string; write: Extract<ChainWrite, { outcome: 'settled' }> }) => void
}) {
  const [state, setState] = useState<VaultRead | null>(null)
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState<'freeze' | 'withdraw' | null>(null)
  const [step, setStep] = useState<PasskeyStep | null>(null)
  const [last, setLast] = useState<{ what: string; write: ChainWrite } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [amount, setAmount] = useState('')
  const [to, setTo] = useState(smartAccount)
  const [review, setReview] = useState<{ to: string; amountUsd: number } | null>(null)

  const refresh = useCallback(async () => {
    setReading(true)
    setState(await readPasskeyVault(net, vault))
    setReading(false)
  }, [net, vault])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const act = async (kind: 'freeze' | 'withdraw', what: string, fn: () => Promise<ChainWrite>) => {
    if (disabled) return
    setBusy(kind)
    setError(null)
    try {
      const w = await fn()
      setLast({ what, write: w })
      if (w.outcome === 'settled') onSettled({ label: what, write: w })
      await refresh()
    } catch (e) {
      setError(passkeyErrorMessage(e))
    } finally {
      setBusy(null)
      setStep(null)
    }
  }

  const balance = state ? fromRaw(state.balanceRaw, state.decimals) : null
  const frozen = state?.frozen ?? null

  const startReview = () => {
    setError(null)
    const n = Number(amount)
    if (!Number.isFinite(n) || n <= 0) return setError('Enter an amount above zero.')
    if (balance !== null && n > balance) return setError(`The vault holds ${money(balance)}; you can take out at most that.`)
    if (!/^[GC][A-Z2-7]{55}$/.test(to.trim())) return setError('That is not a Stellar address. It starts with G or C and has 56 characters.')
    setReview({ to: to.trim(), amountUsd: n })
  }

  const label = (kind: 'freeze' | 'withdraw', idle: string) => (busy === kind ? `${step ? PASSKEY_STEP_LABEL[step] : 'Working'}...` : idle)

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2 text-small text-foreground/75">
        {state ? (
          <>
            <Chip tone={state.frozen ? 'danger' : 'ok'}>{state.frozen ? 'frozen' : 'not frozen'}</Chip>
            <Chip tone="muted">holds {balance !== null ? money(balance) : '?'} USDC</Chip>
            <span>read at {new Date(state.checkedAt).toLocaleTimeString()}</span>
          </>
        ) : (
          <span>{reading ? 'Reading the vault...' : 'The vault could not be read right now.'}</span>
        )}
        <button type="button" onClick={() => void refresh()} disabled={reading} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 font-medium text-accent hover:bg-foreground/[0.06] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" aria-label="Read the vault again">
          <RefreshCw size={15} aria-hidden="true" className={reading ? 'animate-spin' : ''} /> Read again
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy !== null || frozen === null || disabled}
          onClick={() => act('freeze', frozen ? 'The unfreeze' : 'The freeze', () => ownerSetFrozen(net, vault, !frozen, setStep))}
          className={BTN_QUIET}
        >
          {busy === 'freeze' ? <Loader2 size={13} className="animate-spin" /> : frozen ? <LockOpen size={13} /> : <Lock size={13} />}
          {label('freeze', frozen ? 'Unfreeze the vault' : 'Freeze the vault')}
        </button>
        <span className="max-w-[44ch] text-small text-foreground/75">While it is frozen, the vault refuses every payment by the agent. You can still take your money out.</span>
      </div>

      <div className={`grid gap-4 ${WELL}`}>
        <div className="text-body font-semibold text-foreground">Take money out</div>
        {!review ? (
          <>
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <div>
                <label className={LABEL} htmlFor="stellar-withdraw-amount">
                  Amount (USDC)
                </label>
                <input
                  id="stellar-withdraw-amount"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={balance !== null ? String(balance) : '0'}
                  className={INPUT}
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="stellar-withdraw-to">
                  To
                </label>
                <input
                  id="stellar-withdraw-to"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className={cn(INPUT, 'font-mono')}
                />
                {to.trim() === smartAccount && <p className="mt-1.5 text-small text-foreground/75">Your own account, which this device also opens.</p>}
              </div>
            </div>
            <div>
              <button type="button" onClick={startReview} disabled={busy !== null} className={BTN_QUIET}>
                Check it before you sign
              </button>
            </div>
          </>
        ) : (
          <div className="grid gap-3">
            <p className="text-body text-foreground/80">
              When you sign, {money(review.amountUsd)} USDC leaves the vault for the address below. The agent's limits do not apply to you, and
              this cannot be undone.
            </p>
            <AddressLink net={net} value={review.to} label="Goes to" />
            <AddressLink net={net} value={vault} label="Comes from your vault" />
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy !== null || disabled}
                onClick={() =>
                  act('withdraw', `Taking out ${money(review.amountUsd)}`, async () => {
                    const w = await ownerWithdraw(net, vault, review.to, review.amountUsd, setStep)
                    if (w.outcome === 'settled') {
                      setReview(null)
                      setAmount('')
                    }
                    return w
                  })
                }
                className={BTN}
              >
                {busy === 'withdraw' && <Loader2 size={15} className="animate-spin" />}
                {label('withdraw', 'Sign and take the money out')}
              </button>
              <button type="button" disabled={busy !== null} onClick={() => setReview(null)} className={BTN_QUIET}>
                Back
              </button>
            </div>
          </div>
        )}
      </div>

      {last && <TxResult net={net} write={last.write} what={last.what} />}
      {error && <p className="text-small text-danger">{error}</p>}
    </div>
  )
}
