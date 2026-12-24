/**
 * The real-money disclosure for Stellar mainnet, with the box the owner ticks before the
 * first mainnet signature of a page session.
 *
 * The four facts come from one list (mainnet-ack.ts), and the tick is read by the signing
 * code itself, not only by the screen that draws this: a mainnet envelope is not handed to
 * the wallet until the box is ticked, whichever button asked for it.
 */
import { AlertTriangle } from 'lucide-react'
import { MAINNET_FACTS, setMainnetAcknowledged } from '../../../lib/stellar/mainnet-ack'
import { useMainnetAck } from './useMainnetAck'

export default function MainnetDisclosure({ id = 'stellar-mainnet-ack' }: { id?: string }) {
  const ticked = useMainnetAck()
  return (
    <div className="rounded-2xl border border-warn/30 bg-warn/10 p-4 text-sm">
      <div className="flex items-start gap-2">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-foreground">Mainnet is real money. Read this before you sign.</div>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-foreground/85">
            {MAINNET_FACTS.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
          <label htmlFor={id} className="mt-3 flex items-start gap-2 text-sm font-semibold text-foreground">
            <input
              id={id}
              type="checkbox"
              checked={ticked}
              onChange={(e) => setMainnetAcknowledged(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-accent"
            />
            I have read these four points and I am signing with real money.
          </label>
          <p className="mt-1 text-xs text-foreground/65">
            Nothing is signed on mainnet until this box is ticked, and nothing is ever signed without your wallet showing the call
            first. The tick lasts until you reload this page.
          </p>
        </div>
      </div>
    </div>
  )
}
