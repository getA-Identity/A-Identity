/**
 * The real-money box for Stellar mainnet: four facts, and the tick the owner gives before the
 * first real-money signature of a page session.
 *
 * The four facts come from one list (mainnet-ack.ts), and the tick is read by the signing
 * code itself, not only by the screen that draws this: a mainnet envelope is not handed to
 * the wallet until the box is ticked, whichever button asked for it.
 */
import { CircleAlert } from 'lucide-react'
import { MAINNET_FACTS, setMainnetAcknowledged } from '../../../lib/stellar/mainnet-ack'
import { REAL_MONEY_BOX } from '../../../lib/stellar/owner-copy'
import { TICK, TICK_BOX } from './look'
import { useMainnetAck } from './useMainnetAck'

export default function MainnetDisclosure({ id = 'stellar-mainnet-ack' }: { id?: string }) {
  const ticked = useMainnetAck()
  return (
    <div role="group" aria-label={REAL_MONEY_BOX.title} className="rounded-card bg-warn/10 p-5 sm:p-6">
      <p className="flex items-start gap-3 text-sub font-semibold">
        <CircleAlert size={20} className="mt-[3px] shrink-0 text-warn" aria-hidden="true" />
        {REAL_MONEY_BOX.title}
      </p>
      <ol className="mt-4 max-w-[78ch] list-decimal space-y-2 pl-6 text-body text-foreground/85 marker:text-foreground/60">
        {MAINNET_FACTS.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ol>
      <label htmlFor={id} className={`${TICK} mt-5 min-h-11 items-center font-medium`}>
        <input id={id} type="checkbox" checked={ticked} onChange={(e) => setMainnetAcknowledged(e.target.checked)} className={`${TICK_BOX} mt-0`} />
        {REAL_MONEY_BOX.tick}
      </label>
      <p className="mt-2 max-w-[78ch] text-small text-foreground/75">{REAL_MONEY_BOX.about}</p>
    </div>
  )
}
