/**
 * The stamp under every group of live values: when it was read. The number of the ledger that
 * answered is for developers, and stands in their part of the page.
 *
 * The time is the backend's `readAt` in the viewer's own clock, not the moment the browser
 * drew the page, so a value that sat in a cache for a few seconds says so.
 */
import { localTime } from '../../../lib/stellar/vault-read'

export default function ReadStamp({ ledger, readAt, refreshing }: { ledger: number; readAt: string; refreshing?: boolean }) {
  return (
    <span data-ledger={ledger} className="text-small tabular-nums text-foreground/75">
      Read live at {localTime(readAt)}, your time
      {refreshing ? ', refreshing...' : ''}
    </span>
  )
}
