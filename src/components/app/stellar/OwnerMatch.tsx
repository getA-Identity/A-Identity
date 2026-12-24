/**
 * The line that comes before any control: is the connected account this vault's owner?
 *
 * Read off the vault's live owner() in the same read as everything else, never off our
 * own records. When the owner is a passkey smart account (C...), no browser wallet can sign
 * for it, so the line says where its controls live instead of offering any here.
 */
import { Link } from 'react-router-dom'
import { CheckCircle2, ShieldAlert } from 'lucide-react'
import type { VaultRead } from '../../../lib/stellar/vault-read'
import { Mono } from './bits'
import { LINK, SAY } from './look'

export default function OwnerMatch({ vault, address }: { vault: VaultRead; address: string | null }) {
  // A passkey-owned vault is answered the same way with or without a wallet: no browser
  // wallet can be its owner, so asking the reader to connect one would send them nowhere.
  if (!address && vault.ownerKind === 'smart-account')
    return (
      <div className="flex max-w-[75ch] items-start gap-3 text-body text-foreground">
        <ShieldAlert size={20} className="mt-[3px] shrink-0 text-warn" aria-hidden="true" />
        <p>
          The owner, <Mono>{vault.owner}</Mono>, signs with a fingerprint, a face or a device code (a passkey), not with a wallet. Its
          controls are on{' '}
          <Link to="/stellar" className={LINK}>
            the Stellar page
          </Link>
          . No controls are offered here.
        </p>
      </div>
    )

  if (!address)
    return (
      <p className={SAY}>
        Connect a Stellar wallet above to see whether you own this vault. Reading it needs no wallet.
      </p>
    )

  if (vault.ownerKind === 'smart-account')
    return (
      <div className="flex max-w-[75ch] items-start gap-3 text-body text-foreground">
        <ShieldAlert size={20} className="mt-[3px] shrink-0 text-warn" aria-hidden="true" />
        <p>
          The connected account <Mono>{address}</Mono> is NOT the owner. The owner, <Mono>{vault.owner}</Mono>, signs with a fingerprint,
          a face or a device code (a passkey), not with a wallet. Its controls are on{' '}
          <Link to="/stellar" className={LINK}>
            the Stellar page
          </Link>
          . No controls are offered here.
        </p>
      </div>
    )

  if (address === vault.owner)
    return (
      <div className="flex max-w-[75ch] items-start gap-3 text-body text-foreground">
        <CheckCircle2 size={20} className="mt-[3px] shrink-0 text-ok" aria-hidden="true" />
        <p>
          The connected account <Mono>{address}</Mono> IS the owner of this vault.
        </p>
      </div>
    )

  return (
    <div className="flex max-w-[75ch] items-start gap-3 text-body text-foreground">
      <ShieldAlert size={20} className="mt-[3px] shrink-0 text-danger" aria-hidden="true" />
      <p>
        The connected account <Mono>{address}</Mono> is NOT the owner (the owner is <Mono>{vault.owner}</Mono>). The owner's controls are hidden. To
        use this vault, pick the owner account inside your wallet and connect again.
      </p>
    </div>
  )
}
