/** Text helpers of the proof pages. Their own module so the component files stay component-only. */

/**
 * The first sentence and what follows it. A sentence ends at a full stop before a space and a
 * capital, a digit or a quote; an address cut with three dots does not end one. When the first
 * sentence is a single word pair like "Testnet." it still stands alone, because that is the claim.
 */
export function splitFirst(text: string): [string, string] {
  const m = /^([\s\S]*?[^.\s]\.)\s+(?=["'(]?[A-Z0-9])/.exec(text)
  if (!m) return [text, '']
  return [m[1], text.slice(m[0].length)]
}

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/**
 * "14d ago" as a number that stands alone on a block: the count large, the "ago" in the words
 * under it. Anything else ("just now") stays as it is.
 */
export const since = (said: string, what: string): { value: string; label: string } =>
  said.endsWith(' ago') ? { value: said.slice(0, -4), label: `since ${what}` } : { value: said, label: what }
