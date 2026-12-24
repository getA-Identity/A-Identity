/**
 * Freeze or unfreeze, in one click.
 *
 * There is no "are you sure" dialog on purpose: the wallet's own prompt, which shows the
 * call and the fee, IS the confirmation, and a freeze is the control an owner reaches for
 * when something is going wrong, so it should not take two screens. Freeze and Unfreeze
 * are the same button at the same weight; neither is tucked away as the lesser option.
 */
import { Loader2, Snowflake, Sun } from 'lucide-react'
import { ownerAction, STEP_LABEL } from '../../../lib/stellar/vault'
import { Button } from '../../ui/button'
import FailureNotice from './FailureNotice'
import type { Receipt } from './TxReceipt'
import { receiptOf, useOwnerRun } from './useOwnerRun'
import type { ReactNode } from 'react'

export default function FreezeButton({
  network,
  contract,
  owner,
  frozen,
  onReceipt,
  signIn,
  held = false,
  transport,
}: {
  network: string
  contract: string
  owner: string
  frozen: boolean
  onReceipt: (r: Receipt) => void
  signIn?: ReactNode
  /** A transaction for this vault is still pending: the button waits for it. */
  held?: boolean
  /** 'direct': build it here and send it to the Stellar network itself, without asking our server. */
  transport?: 'direct'
}) {
  const { busy, step, failure, run } = useOwnerRun()
  const next = !frozen
  const what = next ? 'Freeze' : 'Unfreeze'

  const go = () =>
    void run('freeze', async (onStep) => {
      const r = await ownerAction({ network, contract, source: owner, action: 'set_frozen', args: { frozen: next }, transport, onStep })
      onReceipt(receiptOf(what, network, r))
      return r
    })

  return (
    <div className="space-y-3">
      <div className="space-y-3">
        <Button variant="secondary" onClick={go} disabled={busy !== null || held}>
          {busy ? (
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          ) : next ? (
            <Snowflake size={17} className="text-danger" aria-hidden="true" />
          ) : (
            <Sun size={17} className="text-ok" aria-hidden="true" />
          )}
          {busy ? `${step ? STEP_LABEL[step] : 'Working'}...` : next ? 'Freeze the vault' : 'Unfreeze the vault'}
        </Button>
        <p className="text-small text-foreground/75">
          {frozen
            ? 'Frozen: the vault refuses every payment the agent tries. Unfreezing lets the limits decide again.'
            : 'Freezing stops every payment the agent tries, in the vault itself and not only on our server. You confirm it in your wallet.'}
        </p>
      </div>
      {failure && <FailureNotice failure={failure} owner={owner} network={network} signIn={signIn} />}
    </div>
  )
}
