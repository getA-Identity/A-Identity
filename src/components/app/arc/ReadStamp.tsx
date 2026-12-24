/**
 * The stamp under every group of live values: the block they were read at and when this browser
 * finished the read. The full form, under the headline, also names the host that answered and
 * the chain's own time at that block.
 *
 * Chain time comes from the block, not from this browser's clock, because that is the clock the
 * contract enforces the day and the session key against.
 */
import { localTime, type VaultSnapshot } from '../../../lib/arc/vault-read'

export default function ReadStamp({ v, refreshing, compact }: { v: VaultSnapshot; refreshing?: boolean; compact?: boolean }) {
  return (
    <span className="text-small tabular-nums text-foreground/75">
      {compact ? 'Read' : 'Read live from the network'} at {localTime(v.readAt)}, your time{refreshing ? ', reading again...' : ''}
    </span>
  )
}
