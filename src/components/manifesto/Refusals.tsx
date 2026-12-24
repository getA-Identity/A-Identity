import { StandingObject } from '../site/ObjectPicture'
import type { ObjectName } from '../site/objects'
import { Shelf } from '../site/Shelf'
import { REFUSALS } from './content'

/**
 * Four refusals, each with where the code says no and the object that stands for it: the open
 * safe (we hold nothing), the lever (a person set the cap), the stack of records (no receipt, no
 * settlement) and the token with its tag (a number carries where it comes from).
 */
const PICTURE: readonly ObjectName[] = ['safe', 'switch', 'record', 'reason']

export function Refusals() {
  return (
    <Shelf cols={2} from="right">
      {REFUSALS.map((r, i) => (
        <li key={r.title}>
          <div className="tone tone-ink rise flex h-full flex-col overflow-hidden rounded-t-panel px-6 pt-6 sm:px-8 sm:pt-8">
            <div className="relative z-10 lg:min-h-[270px]">
              <h3 className="max-w-[24ch] text-title font-semibold lg:min-h-[2.3em]">{r.title}</h3>
              <p className="mt-4 max-w-[56ch] text-body text-foreground/80">{r.enforced}</p>
            </div>
            <span className="drift mt-auto block pt-6">
              <StandingObject name={PICTURE[i]} size={0.42} decorative sizes="(min-width: 1024px) 560px, 120vw" />
            </span>
          </div>
        </li>
      ))}
    </Shelf>
  )
}
