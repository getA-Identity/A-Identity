/**
 * The owner's controls on a Stellar (Soroban) policy vault, inside an agent's Limits screen.
 *
 * These exist only where the vault's owner is a WALLET rather than the server: the backend
 * prepares each call, this screen hands the envelope to the owner's wallet, and the backend
 * broadcasts what comes back. The server never holds the key, which is why freeze, withdraw
 * and the session-key deadline are buttons here instead of a server-side switch.
 *
 * The pieces are the same ones the full vault page uses (/app/vault/stellar): one-click
 * freeze, a two-step withdrawal with a review screen, and one notice that names every way
 * an action can stop. The receipt is held HERE, and this component is no longer unmounted
 * by the parent's refetch, so the hash of a settled or pending transaction stays on screen
 * while the vault's new state loads.
 *
 * Nothing is reported as done without a transaction hash. A submit that has not made a
 * ledger yet says exactly that, and keeps checking.
 */
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { ownerAction, STEP_LABEL } from '../../../lib/stellar/vault'
import { isRealMoney } from '../../../lib/stellar/vault-direct'
import { readVault, type VaultRead } from '../../../lib/stellar/vault-read'
import FailureNotice from '../stellar/FailureNotice'
import FreezeButton from '../stellar/FreezeButton'
import MainnetDisclosure from '../stellar/MainnetDisclosure'
import { Tag } from '../../site/Tag'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import TxReceipt, { type Receipt } from '../stellar/TxReceipt'
import WithdrawFlow from '../stellar/WithdrawFlow'
import { receiptOf, useOwnerRun } from '../stellar/useOwnerRun'

/** Human-readable "~Xh Ym left" for a UNIX-seconds expiry. */
function untilLabel(expiryUnix?: number): string {
  if (!expiryUnix) return ''
  const secs = expiryUnix - Math.floor(Date.now() / 1000)
  if (secs <= 0) return 'expired'
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  return h > 0 ? `~${h}h ${m}m left` : `~${m}m left`
}

const LINK = 'font-medium text-accent underline underline-offset-4'

/** How long the agent's key still works, in words. Shared with the Arc side of the vault panel. */
export function KeyState({ active, expired, left }: { active: boolean; expired: boolean; left: string }) {
  if (active) return <Tag tone="live">Active, {left}</Tag>
  if (expired) return <Tag tone="stop">Expired</Tag>
  return <Tag>No time limit</Tag>
}

export default function StellarVaultPanel({
  network,
  contract,
  owner,
  frozen,
  sessionKeyExpiry,
  sessionKeyExpired,
  onDone,
}: {
  /** CAIP-2, e.g. 'stellar:testnet'. */
  network: string
  contract: string
  owner: string
  frozen: boolean
  sessionKeyExpiry?: number
  sessionKeyExpired?: boolean
  onDone: () => void | Promise<void>
}) {
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [hours, setHours] = useState('1')
  const keyRun = useOwnerRun()
  // The exact balance and the token's decimals, for the withdrawal form's Max and its
  // amount check. Read live; when the read fails the form says where to withdraw instead.
  const [live, setLive] = useState<VaultRead | null>(null)
  const [liveFailed, setLiveFailed] = useState(false)

  const readLive = useCallback(async () => {
    const r = await readVault(network, contract)
    if (r.ok) {
      setLive(r.data)
      setLiveFailed(false)
    } else {
      setLive(null)
      setLiveFailed(true)
    }
  }, [network, contract])

  useEffect(() => {
    void readLive()
  }, [readLive])

  const keyActive = (sessionKeyExpiry ?? 0) > 0 && !sessionKeyExpired

  const onReceipt = useCallback(
    (r: Receipt) => {
      setReceipt(r)
      if (r.outcome === 'settled') {
        void onDone()
        void readLive()
      }
    },
    [onDone, readLive],
  )

  const grantKey = (revoke: boolean) => {
    const now = Math.floor(Date.now() / 1000)
    // A revoke writes 1, not the current second: the contract lets pay through until the
    // chain time is greater than the expiry, so "now" would leave the key alive for the rest
    // of that second, and 0 would mean no time bound at all. 1 is already past everywhere.
    let expiryUnix = 1
    if (!revoke) {
      const h = Number(hours)
      if (!Number.isFinite(h) || h <= 0) {
        keyRun.setFailure({ code: 'bad_request', message: "Enter how many hours the agent's key should work." })
        return
      }
      expiryUnix = now + Math.floor(h * 3600)
    }
    const what = revoke ? "Agent's key stopped" : "Agent's key"
    void keyRun.run('key', async (onStep) => {
      const r = await ownerAction({ network, contract, source: owner, action: 'set_session_key_expiry', args: { expiryUnix }, onStep })
      onReceipt(receiptOf(what, network, r))
      return r
    })
  }

  const keyLabel = (idle: string) => (keyRun.busy ? `${keyRun.step ? STEP_LABEL[keyRun.step] : 'Working'}...` : idle)
  const fullPanel = `/app/vault/stellar?network=${encodeURIComponent(network)}&contract=${encodeURIComponent(contract)}`
  // While a submitted transaction has not landed, nothing new is offered for signing, so a
  // pending freeze or withdrawal is never signed twice by a second press.
  const held = receipt?.outcome === 'pending'

  return (
    <div className="mt-6 grid gap-6">
      {/* Real money: the four points and the box. The signing code refuses a mainnet
          signature until it is ticked, so this is the gate and not a decoration. */}
      {isRealMoney(network) && <MainnetDisclosure id="stellar-mainnet-ack-limits" />}
      {receipt && <TxReceipt receipt={receipt} onUpdate={setReceipt} onSettled={() => void onDone()} />}
      {held && (
        <p role="status" className="text-small text-warn">
          Something you signed is still on its way. The controls come back once it is over, so nothing is signed twice.
        </p>
      )}

      <div className="border-t border-border pt-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h4 className="text-body font-medium">Freeze it</h4>
          <Link to={fullPanel} className={`inline-flex min-h-9 items-center gap-1.5 text-small ${LINK}`}>
            Open the vault page <ExternalLink size={14} aria-hidden="true" />
          </Link>
        </div>
        <p className="mb-4 mt-1 max-w-[68ch] text-small text-foreground/75">
          You sign with your own wallet, and our server never holds your key. It prepares each change and passes on what your wallet signs.
        </p>
        <FreezeButton network={network} contract={contract} owner={owner} frozen={frozen} onReceipt={onReceipt} held={held} />
      </div>

      {/* Withdraw: the owner takes USDC back out of the vault, after a review screen. */}
      <div className="border-t border-border pt-6">
        <h4 className="mb-3 text-body font-medium">Withdraw {live?.tokenSymbol || 'USDC'}</h4>
        {live ? (
          <WithdrawFlow
            network={network}
            contract={contract}
            owner={owner}
            balance={live.balance}
            decimals={live.decimals}
            tokenSymbol={live.tokenSymbol}
            onReceipt={onReceipt}
            held={held}
          />
        ) : liveFailed ? (
          <p className="max-w-[68ch] text-small text-foreground/75">
            The live balance could not be read just now, so the withdrawal form is not shown with a guessed one.{' '}
            <button type="button" onClick={() => void readLive()} className={`cursor-pointer ${LINK}`}>
              Read again
            </button>{' '}
            or use the{' '}
            <Link to={fullPanel} className={LINK}>
              vault page
            </Link>
            .
          </p>
        ) : (
          <p className="text-small text-foreground/75">Reading the live balance...</p>
        )}
      </div>

      {/* Session key: a deadline on the operator's authority to spend. */}
      <div className="border-t border-border pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-body font-medium">How long the agent may use it</h4>
          <KeyState active={keyActive} expired={!!sessionKeyExpired} left={untilLabel(sessionKeyExpiry)} />
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="text-small font-medium" htmlFor="stellar-vault-hours">
              Hours from now
            </label>
            <Input id="stellar-vault-hours" type="number" min="0" step="1" value={hours} onChange={(e) => setHours(e.target.value)} className="mt-2 w-28 tabular-nums" />
          </div>
          <Button type="button" variant="inverse" onClick={() => grantKey(false)} disabled={keyRun.busy !== null || held} size="lg">
            {keyLabel(keyActive ? 'Give it more time' : 'Set the end time')}
          </Button>
          {keyActive && (
            <Button type="button" variant="outline" onClick={() => grantKey(true)} disabled={keyRun.busy !== null || held} size="lg">
              Stop the key now
            </Button>
          )}
        </div>
        <p className="mt-4 max-w-[68ch] text-small text-foreground/75">
          Give the agent's key an end time. After it, the vault refuses the agent's payments until you set a new one. A new date turns the current key back on, even after you stopped it, because the date belongs to the vault and not to one key. If the key may have leaked, freeze the vault and keep it frozen: this page cannot replace the key, that takes a request to the vault itself, signed by the owner.
        </p>
        {keyRun.failure && (
          <div className="mt-4">
            <FailureNotice failure={keyRun.failure} owner={owner} network={network} />
          </div>
        )}
      </div>
    </div>
  )
}
