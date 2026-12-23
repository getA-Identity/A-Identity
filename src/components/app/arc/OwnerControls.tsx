/**
 * The owner's controls on an Arc vault whose owner is the account connected here.
 *
 * The page mounts this only after a live read has established all of: the connected account IS
 * owner(), the wallet reports the vault's chain, and the vault's code is the build this page
 * deploys with that owner and the registry's USDC in its immutable slots. Arc Mainnet controls
 * exist on purpose (that is where an owner-held vault lives) and are labelled as real money.
 *
 * While a transaction from this page is still pending for the vault, the controls that change
 * limits or move money wait for it, so nothing is signed twice. Freeze and Revoke do not wait for
 * any other transaction: they are how an owner stops the agent, and a pending record (possibly one
 * that will never get a receipt) must not stand in the way. They say instead how a wallet orders
 * nonces. They wait only for themselves: the same call already on its way is not signed again, and
 * stopping tracking it (or the read catching up) gives the button back.
 *
 * Every control simulates its call as the owner first, so a refusal shows here before the wallet
 * opens, then hands the wallet one transaction with explicit gas and fees. A-Identity signs none
 * of it. A freeze is one click: the wallet's own prompt is the confirmation, and a freeze is what
 * an owner reaches for when something is going wrong. Money leaving the vault gets a review step.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, Loader2, Snowflake, Sun } from 'lucide-react'
import type { Chain } from '../../../lib/chains'
import { track } from '../../../lib/analytics'
import { CALL_FEE_ABOUT, DAILY_LIMIT_TWICE, LOWERING_THE_CAP, OWNER_PAYMENT_COUNTS } from '../../../lib/arc/deploy-copy'
import type { TxRecord } from '../../../lib/arc/pending'
import { networkName, networkWord, type VaultSnapshot } from '../../../lib/arc/vault-read'
import {
  DEFAULT_SESSION_SECONDS,
  SESSION_CHOICES,
  aboveSoftWarn,
  capsRefusal,
  capsWarning,
  extendReArms,
  formatUnitsExact,
  operatorRefusal,
  parseUnitsExact,
  replaceKeyNotice,
  withdrawRefusal,
} from '../../../lib/arc/vault-rules'
import { STEP_LABEL, prepareOwnerCall, preparedStale, sendPrepared, type OwnerCall, type PreparedTx, type TxAction } from '../../../lib/arc/vault-write'
import type { Eip1193 } from '../../../lib/wallets'
import { Button } from '../../ui/button'
import { Action, ActionList } from '../stellar/Action'
import { OpenMark } from '../stellar/bits'
import { INPUT, INPUT_MONO, LABEL, NOTE, SUMMARY, TICK, TICK_BOX } from '../stellar/look'
import FailureNotice from './FailureNotice'
import PreparedView from './PreparedView'
import { recordOf, useArcTx } from './useArcTx'
import { useLiveField } from './useLiveField'

type Shared = {
  chain: Chain
  vault: VaultSnapshot
  provider: Eip1193
  onSubmitted: (r: TxRecord) => void
  /** A transaction for this vault is still pending: nothing new is prepared or signed, but a freeze or a revoke. */
  held: boolean
  /** What that transaction does, while it is pending or landed and not yet read back. */
  inFlight?: TxAction | null
}

const SENT_LABEL = 'Sent, waiting for it to land'

/** Said under Freeze and Revoke while another transaction from this page is pending. */
function NonceOrder() {
  return (
    <p className="text-[15px] leading-relaxed text-foreground/75">
      Another transaction from this page is still pending. Your wallet usually gives this one the next nonce, so it lands only after the
      pending one: if that one is stuck (for example under Arc's 20 gwei floor), speed it up or cancel it in your wallet first. This page
      then tracks this transaction instead.
    </p>
  )
}

/** Simulate, then send, then hand the hash up. One shape for every one-click owner action. */
function useOwnerAction({ chain, vault, provider, onSubmitted }: Shared) {
  const tx = useArcTx()
  const act = (key: string, call: OwnerCall) =>
    tx.run(key, async (onStep) => {
      onStep('simulating')
      const p = await prepareOwnerCall(chain, vault, call)
      const hash = await sendPrepared(provider, p, onStep)
      onSubmitted(recordOf(p, hash, vault.address))
      track('arc_vault_owner_action', { network: networkWord(chain), action: p.action, outcome: 'submitted' })
      return hash
    })
  return { ...tx, act }
}

/** What each action does, in one sentence, beside its control. */
const DOES = {
  Freeze: 'Stops every payment by the agent, or lets the limits decide again. The money stays in the vault.',
  'Session key': "Sets the date the agent's key stops working, or ends that key now.",
  'Withdraw USDC': 'Sends USDC out of the vault, to your account or to an address you type.',
} as const

function Card({ title, children }: { title: keyof typeof DOES; children: ReactNode }) {
  return (
    <Action title={title} about={DOES[title]}>
      {children}
    </Action>
  )
}

const working = (busy: string | null, step: keyof typeof STEP_LABEL | null, idle: string) => (busy ? `${step ? STEP_LABEL[step] : 'Working'}...` : idle)

export default function OwnerControls(props: Shared) {
  const { chain, held } = props
  return (
    <div className="space-y-5">
      {!chain.testnet && (
        <p className={NOTE.careful}>
          {networkName(chain)}: these controls move real USDC and pay real network fees, signed by your own wallet. The contract has had
          internal reviews only, no external audit.
        </p>
      )}
      {held && (
        <p className={NOTE.careful}>
          A transaction for this vault is still pending. The controls that change limits or move money come back once it lands or you stop
          tracking it, so nothing is signed twice. Freeze and Revoke stay available: they are how you stop the agent.
        </p>
      )}
      <p className="max-w-[70ch] text-[16px] leading-relaxed text-foreground/80">
        Each action is one transaction from your own wallet and costs {CALL_FEE_ABOUT} in network fees while Arc's fee is at its usual level. It is tried for
        free first, and nothing is signed until your wallet asks.
      </p>
      <ActionList>
        <FreezeControl {...props} />
        <SessionKeyControl {...props} />
        <WithdrawControl {...props} />
        <PolicyControl {...props} />
        <OperatorControl {...props} />
      </ActionList>
    </div>
  )
}

function FreezeControl(props: Shared) {
  const { vault, held } = props
  const { busy, step, failure, act } = useOwnerAction(props)
  const next = !vault.frozen
  const sent = props.inFlight === (next ? 'freeze' : 'unfreeze')
  return (
    <Card title="Freeze">
      <div className="space-y-3">
        <Button variant="secondary" onClick={() => void act('freeze', { fn: 'setFrozen', frozen: next })} disabled={busy !== null || sent || (held && !next)}>
          {busy ? (
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          ) : next ? (
            <Snowflake size={17} className="text-danger" aria-hidden="true" />
          ) : (
            <Sun size={17} className="text-ok" aria-hidden="true" />
          )}
          {sent ? SENT_LABEL : working(busy, step, next ? 'Freeze the vault' : 'Unfreeze the vault')}
        </Button>
        <p className="text-[15px] leading-relaxed text-foreground/75">
          {vault.frozen
            ? 'Frozen on-chain: every agent payment reverts. Unfreezing lets the policy decide again.'
            : 'Freezing stops every agent payment on-chain at once. Your wallet prompt is the confirmation.'}
        </p>
      </div>
      {held && next && !sent && <NonceOrder />}
      {failure && (
        <FailureNotice failure={failure} />
      )}
    </Card>
  )
}

function SessionKeyControl(props: Shared) {
  const { vault, held } = props
  const [seconds, setSeconds] = useState(DEFAULT_SESSION_SECONDS)
  const { busy, step, failure, act } = useOwnerAction(props)
  const id = `session-${vault.address.slice(2, 10)}`
  const revokeSent = props.inFlight === 'revoke'
  const reArms = extendReArms(vault)
  const [knowsReArm, setKnowsReArm] = useState(false)
  return (
    <Card title="Session key">
      {vault.sessionKeyExpiry === 0n && (
        <p className={`${NOTE.stop} font-medium`}>
          This vault's operator key has no time bound. Set an expiry now.
        </p>
      )}
      {reArms && (
        <div className={NOTE.careful}>
          <p>{reArms.text}</p>
          {reArms.mustTick && (
            <label className={`${TICK} mt-3 font-medium`}>
              <input type="checkbox" checked={knowsReArm} onChange={(e) => setKnowsReArm(e.target.checked)} className={TICK_BOX} />
              {reArms.tick}
            </label>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={id} className={LABEL}>
            Valid for, from the chain's current time
          </label>
          <select id={id} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} className={INPUT}>
            {SESSION_CHOICES.map((c) => (
              <option key={c.seconds} value={c.seconds}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <Button
          variant="inverse"
          className="min-h-12"
          onClick={() => {
            setKnowsReArm(false)
            void act('extend', { fn: 'extend', seconds })
          }}
          disabled={busy !== null || held || (reArms?.mustTick === true && !knowsReArm)}
        >
          {busy === 'extend' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {busy === 'extend' ? working(busy, step, '') : vault.sessionKeyExpiry === 0n ? 'Set the expiry' : 'Extend or shorten'}
        </Button>
        <Button
          variant="secondary"
          className="min-h-12 text-danger"
          onClick={() => void act('revoke', { fn: 'revoke' })}
          disabled={busy !== null || vault.expired || revokeSent}
        >
          {busy === 'revoke' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {busy === 'revoke' ? working(busy, step, '') : revokeSent ? SENT_LABEL : 'Revoke now'}
        </Button>
      </div>
      <p className="text-[15px] leading-relaxed text-foreground/75">
        The expiry is the latest block's time plus the lifetime chosen, never this browser's clock. Revoking writes 1, a second already past on
        every chain; this page never writes 0, which would mean no time bound at all.
      </p>
      {held && !vault.expired && !revokeSent && <NonceOrder />}
      {failure && (
        <FailureNotice failure={failure} />
      )}
    </Card>
  )
}

function PolicyControl(props: Shared) {
  const { vault, held } = props
  // Every field follows the latest read until the owner edits it, and an edit lasts only while the
  // value it was made against holds: setPolicy writes all three, so a stale one would overwrite the chain.
  const [cap, setCap, clearCap] = useLiveField(formatUnitsExact(vault.dailyCap, vault.decimals))
  const [ceiling, setCeiling, clearCeiling] = useLiveField(formatUnitsExact(vault.autoApproveMax, vault.decimals))
  const [allowlist, setAllowlist, clearAllowlist] = useLiveField(vault.allowlistEnabled)
  const [invalid, setInvalid] = useState<string | null>(null)
  const { busy, step, failure, act } = useOwnerAction(props)
  const id = vault.address.slice(2, 10)
  const c = parseUnitsExact(cap, vault.decimals)
  const a = parseUnitsExact(ceiling, vault.decimals)
  const warn = c !== null && a !== null && c > 0n && a > 0n ? capsWarning(c, a) : null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const bad = capsRefusal(c, a, vault.decimals)
    if (bad || c === null || a === null) {
      setInvalid(bad ?? 'Enter both limits.')
      return
    }
    setInvalid(null)
    void act('policy', { fn: 'setPolicy', dailyCap: c, autoApproveMax: a, allowlistEnabled: allowlist }).then((hash) => {
      if (hash === null) return
      clearCap()
      clearCeiling()
      clearAllowlist()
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
            Daily cap (USDC, above 0)
          </label>
          <input id={`cap-${id}`} inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} className={INPUT} />
        </div>
        <div>
          <label htmlFor={`ceiling-${id}`} className={LABEL}>
            Largest auto-approved payment (USDC, above 0)
          </label>
          <input id={`ceiling-${id}`} inputMode="decimal" value={ceiling} onChange={(e) => setCeiling(e.target.value)} className={INPUT} />
        </div>
        <label className={`${TICK} min-h-12 items-center`}>
          <input type="checkbox" checked={allowlist} onChange={(e) => setAllowlist(e.target.checked)} className={`${TICK_BOX} mt-0`} />
          Enforce the allowlist
        </label>
        {allowlist && !vault.allowlistEnabled && (
          <p className="max-w-[75ch] text-[15px] leading-relaxed text-foreground/75 xl:col-span-3">
            With the allowlist on, the agent can pay only payees the owner has added with setAllowed. This page does not add payees, so
            turning it on here blocks every agent payment until payees are added.
          </p>
        )}
        {!allowlist && vault.allowlistEnabled && (
          <p className={`${NOTE.careful} xl:col-span-3`}>
            This turns the allowlist off: the agent key can then pay any address, within the cap and the ceiling. The list itself stays on the
            contract, so turning it on again brings the same payees back.
          </p>
        )}
        {warn && <p className="max-w-[75ch] text-[15px] leading-relaxed text-foreground/75 xl:col-span-3">{warn}</p>}
        <p className="max-w-[75ch] text-[15px] leading-relaxed text-foreground/75 xl:col-span-3">
          The day resets at 00:00 UTC. {DAILY_LIMIT_TWICE} {LOWERING_THE_CAP} {OWNER_PAYMENT_COUNTS}
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 xl:col-span-3">
          <Button type="submit" variant="inverse" disabled={busy !== null || held}>
            {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
            {working(busy, step, 'Set the policy')}
          </Button>
          <span className="max-w-[60ch] flex-1 basis-[280px] text-[15px] leading-relaxed text-foreground/75">0 is refused: in this contract 0 means no limit. This one call writes both limits and the allowlist setting, as shown here.</span>
        </div>
      </form>
      {invalid && (
        <p role="alert" className="text-[15px] font-medium text-danger">
          {invalid}
        </p>
      )}
      {failure && (
        <FailureNotice failure={failure} />
      )}
    </details>
  )
}

function OperatorControl(props: Shared) {
  const { vault, held } = props
  const [operator, setOperator] = useState('')
  const [invalid, setInvalid] = useState<string | null>(null)
  const { busy, step, failure, act } = useOwnerAction(props)
  const id = `operator-${vault.address.slice(2, 10)}`

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const bad = operatorRefusal(operator, { owner: vault.owner, usdc: vault.usdc, vault: vault.address })
    if (bad) {
      setInvalid(bad)
      return
    }
    setInvalid(null)
    void act('operator', { fn: 'setOperator', operator: operator.trim() })
  }

  return (
    <details className="group py-4 last:pb-0">
      <summary className={SUMMARY}>
        Replace the operator (the agent's key)
        <OpenMark />
      </summary>
      <form onSubmit={submit} className="grid gap-4 pt-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <div className="min-w-0">
          <label htmlFor={id} className={LABEL}>
            New operator address (a key the agent holds, never the owner)
          </label>
          <input
            id={id}
            type="text"
            spellCheck={false}
            autoComplete="off"
            value={operator}
            onChange={(e) => setOperator(e.target.value)}
            placeholder="0x..."
            className={INPUT_MONO}
          />
        </div>
        <Button type="submit" variant="inverse" className="min-h-12" disabled={busy !== null || held}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          {working(busy, step, 'Replace the operator')}
        </Button>
      </form>
      <p className="max-w-[75ch] pb-4 pt-4 text-[15px] leading-relaxed text-foreground/75">{replaceKeyNotice(vault)}</p>
      {invalid && (
        <p role="alert" className="text-[15px] font-medium text-danger">
          {invalid}
        </p>
      )}
      {failure && (
        <FailureNotice failure={failure} />
      )}
    </details>
  )
}

/** Withdraw in two steps: a form that prepares and simulates, then a review whose Confirm opens the wallet. */
function WithdrawControl(props: Shared) {
  const { chain, vault, provider, onSubmitted, held } = props
  const [amount, setAmount] = useState('')
  const [to, setTo] = useState<string>(vault.owner)
  const [invalid, setInvalid] = useState<string | null>(null)
  const [prepared, setPrepared] = useState<PreparedTx | null>(null)
  const { busy, step, failure, setFailure, run } = useArcTx()
  const id = vault.address.slice(2, 10)
  const max = formatUnitsExact(vault.balance, vault.decimals)

  const call = (): OwnerCall | null => {
    const raw = parseUnitsExact(amount, vault.decimals)
    const bad = withdrawRefusal({ to, amount: raw, balance: vault.balance, vault: vault.address, usdc: vault.usdc, decimals: vault.decimals })
    if (bad || raw === null) {
      setInvalid(bad ?? 'Enter an amount.')
      return null
    }
    setInvalid(null)
    return { fn: 'withdraw', to: to.trim(), amount: raw }
  }

  const review = (e: FormEvent) => {
    e.preventDefault()
    setFailure(null)
    const c = call()
    if (!c) return
    void run('prepare', async (onStep) => {
      onStep('simulating')
      const p = await prepareOwnerCall(chain, vault, c)
      setPrepared(p)
      return p
    })
  }

  const confirm = () => {
    if (!prepared) return
    void run('confirm', async (onStep) => {
      let p = prepared
      if (preparedStale(p)) {
        const c = call()
        if (!c) return null
        onStep('simulating')
        p = await prepareOwnerCall(chain, vault, c)
      }
      const hash = await sendPrepared(provider, p, onStep)
      onSubmitted(recordOf(p, hash, vault.address))
      track('arc_vault_owner_action', { network: networkWord(chain), action: 'withdraw', outcome: 'submitted' })
      setPrepared(null)
      setAmount('')
      return hash
    })
  }

  const raw = parseUnitsExact(amount, vault.decimals)
  return (
    <Card title="Withdraw USDC">
      {prepared ? (
        <div className="space-y-3">
          <PreparedView p={prepared} decimals={vault.decimals} />
          {raw !== null && aboveSoftWarn(raw, vault.decimals) && (
            <p className="text-[16px] font-medium text-warn">This is more than 10 USDC. Check the destination address character by character.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={confirm} disabled={busy !== null || held}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {working(busy, step, 'Confirm in wallet')}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setPrepared(null)
                setFailure(null)
              }}
              disabled={busy !== null}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={review} className="grid gap-4">
          <div>
            <label htmlFor={`withdraw-amount-${id}`} className={LABEL}>
              Amount (USDC)
            </label>
            <div className="flex max-w-[320px] items-end gap-2">
              <input
                id={`withdraw-amount-${id}`}
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className={INPUT}
              />
              <Button type="button" variant="secondary" className="min-h-12" onClick={() => setAmount(max)}>
                Max
              </Button>
            </div>
          </div>
          <div className="min-w-0">
            <label htmlFor={`withdraw-to-${id}`} className={LABEL}>
              Destination (defaults to your owner account)
            </label>
            <input
              id={`withdraw-to-${id}`}
              type="text"
              spellCheck={false}
              autoComplete="off"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={INPUT_MONO}
            />
          </div>
          <div>
            <Button type="submit" variant="inverse" disabled={busy !== null || held}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {working(busy, step, 'Review')}
            </Button>
          </div>
        </form>
      )}
      {!prepared && (
        <p className="text-[15px] leading-relaxed text-foreground/75">
          Review simulates the exact withdraw call as the owner. Nothing is signed until you confirm on the next screen.
        </p>
      )}
      {invalid && (
        <p role="alert" className="text-[15px] font-medium text-danger">
          {invalid}
        </p>
      )}
      {failure && (
        <FailureNotice failure={failure} />
      )}
    </Card>
  )
}
