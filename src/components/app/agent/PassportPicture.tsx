import { useState } from 'react'
import OwlMark, { type OwlVerdict } from '../../brand/OwlMark'
import { Owl } from '../../site/Owl'
import { Ring } from '../../site/Ring'
import { cn } from '../../../lib/utils'

/**
 * The picture on an agent's passport: its own logo, or our owl when it has none, looked at
 * through the gate's ring. Made for an ink ground, and made to stand on a rail: the ring is cut
 * flat where it stands, so put the rail directly under it (Passport does).
 *
 * The ring is violet, because it is looking and has not judged anything. It turns red for one
 * thing only, an attestation that was taken away. A logo never hides the state: the small owl
 * stands on its corner, and the state is written beside the picture as well.
 */
export default function PassportPicture({ src, verdict, tint, className }: { src?: string | null; verdict: OwlVerdict; /** The owner's card style, 1 to 6: the colour behind the picture. */ tint?: number; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const own = src && src !== failed ? src : null
  return (
    <div className={cn('relative shrink-0', className)}>
      <Ring className="-mb-[3.4%] w-full" tone={verdict === 'deny' ? 'stop' : 'violet'} sizes="320px">
        {tint && <span aria-hidden="true" className="absolute inset-0" style={{ background: `color-mix(in srgb, var(--cat-${tint}) 62%, #0f1a26)` }} />}
        {own ? (
          <img src={own} alt="" aria-hidden="true" onError={() => setFailed(own)} className="relative h-full w-full object-cover" />
        ) : (
          <span className="absolute inset-x-[4%] top-[13%] block">
            <Owl pose="neutral" width={260} decorative className="!w-full" />
          </span>
        )}
      </Ring>
      {own && (
        <span aria-hidden="true" className="absolute bottom-[9%] right-[4%] block h-14 w-14 rounded-full ring-4 ring-background">
          <span className="tone tone-sand grid h-full w-full place-items-center rounded-full">
            <OwlMark verdict={verdict} size={44} />
          </span>
        </span>
      )}
    </div>
  )
}
