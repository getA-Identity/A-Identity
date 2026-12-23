/**
 * The line that comes before any control: is the connected account this vault's owner?
 *
 * Read off the vault's live owner() in the same snapshot as everything else, never off our own
 * records, and compared case-insensitively. For a vault whose owner is one of our keys, or an
 * address A-Identity retired as compromised, the line also says whose key the owner is, because
 * "not you" alone would leave the reader guessing.
 */
import { CheckCircle2, ShieldAlert } from 'lucide-react'
import type { VaultSnapshot } from '../../../lib/arc/vault-read'
import { sameAddress } from '../../../lib/arc/vault-rules'
import { Mono } from '../stellar/bits'
import { SAY } from '../stellar/look'

export default function OwnerMatch({
  vault,
  account,
  ownerIsOurKey,
  ownerIsRetired = false,
}: {
  vault: VaultSnapshot
  account: string | null
  ownerIsOurKey: boolean
  /** owner() is an address A-Identity retired as compromised: someone else holds that key. */
  ownerIsRetired?: boolean
}) {
  if (!account)
    return (
      <p className={SAY}>
        {ownerIsRetired
          ? "The owner this contract names is a retired address: it is not A-Identity's, and A-Identity does not vouch for it, so no visitor can act on this vault here. Reading it needs no wallet."
          : ownerIsOurKey
            ? 'The owner this contract names is one of our own keys, so no visitor can act on this vault here. Reading it needs no wallet.'
            : 'Connect an EVM wallet above to see whether you own this vault. Reading it needs no wallet.'}
      </p>
    )

  if (sameAddress(account, vault.owner))
    return (
      <div className="flex max-w-[75ch] items-start gap-3 text-[16px] leading-relaxed text-foreground">
        <CheckCircle2 size={20} className="mt-[3px] shrink-0 text-ok" aria-hidden="true" />
        <p>
          Connected account <Mono>{account}</Mono> IS the owner of this vault.
        </p>
      </div>
    )

  return (
    <div className="flex max-w-[75ch] items-start gap-3 text-[16px] leading-relaxed text-foreground">
      <ShieldAlert size={20} className="mt-[3px] shrink-0 text-danger" aria-hidden="true" />
      <p>
        Connected account <Mono>{account}</Mono> is NOT the owner (owner is <Mono>{vault.owner}</Mono>
        {ownerIsRetired ? ", a retired address that is not A-Identity's" : ownerIsOurKey ? ', one of our own keys' : ''}). Owner controls are hidden.
        {ownerIsOurKey || ownerIsRetired ? '' : ' To act on this vault, pick the owner account in your wallet.'}
      </p>
    </div>
  )
}
