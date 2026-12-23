import { Fold, Folds } from '../site/Fold'
import { MECHANISMS } from './content'

/** Five words of the manifesto and the part of the product each one names. The standard behind
 *  a part is for the reader who wants to check it, so it opens on demand. */
export function MechanismMap() {
  return (
    <Folds>
      {MECHANISMS.map((m) => (
        <Fold
          key={m.principle}
          title={
            <span className="grid gap-x-8 gap-y-0.5 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:items-baseline">
              <span>
                <span className="text-foreground/70">{m.principle}: </span>
                <span className="font-semibold">{m.mechanism}</span>
              </span>
              <span className="text-[17px] font-normal text-foreground/75">{m.gloss}</span>
            </span>
          }
        >
          {m.standard}
        </Fold>
      ))}
    </Folds>
  )
}
