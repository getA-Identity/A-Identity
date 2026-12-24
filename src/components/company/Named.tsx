import { Fragment } from 'react'

/** A sentence in which a network's own name carries a word we do not use ourselves. The name is
 *  marked, so the check for technical words (data-names) leaves it alone and nothing else. */
export function Named({ text }: { text: string }) {
  return (
    <>
      {text.split('Robinhood Chain').map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <span data-names>Robinhood Chain</span>}
          {part}
        </Fragment>
      ))}
    </>
  )
}
