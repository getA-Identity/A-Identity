/**
 * String(value) for a value read out of request JSON, or '' when the value has no string form.
 *
 * JSON can carry an object whose toString or valueOf is a number or a string rather than a
 * function, as in {"toString": 1}, and String() throws a TypeError on it. A parser that coerces
 * a field with String() and then refuses what it cannot use would throw on that input instead
 * of refusing it; with this it reads as an empty string and is refused with the parser's own
 * reason. Never throws.
 */
export function jsonText(value: unknown): string {
  try {
    return String(value)
  } catch {
    return ''
  }
}

/**
 * A whole amount as a payment document carries it: a string as it is, or a whole number that is
 * not negative as its digits. A client that signs with a number sends that number, and for a
 * safe integer its text form is exact, so it reads as the amount it always was. Nothing else is
 * an amount: an array, an object, a boolean or a fraction reads as null.
 */
export function amountText(value: unknown): string | null {
  if (typeof value === 'string') return value
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : null
}

/**
 * The deepest nesting of arrays and objects a JSON document that came with a request may have.
 *
 * Legitimate documents are shallow: a JSON-RPC tool call reaches about 8 levels, the agent
 * manifests this repository publishes 5, and the deepest JSON file of any kind in the
 * repository (a contract test snapshot) 17. Everything that later handles a parsed value fails
 * far above this: on Node 24 JSON.stringify gives up near 6,000 levels, String() of an array
 * near 2,800 and structuredClone near 2,200.
 */
export const MAX_JSON_DEPTH = 64

/**
 * A document nested deeper than the limit. A SyntaxError on purpose: every caller that answers
 * 400 for JSON it cannot parse answers 400 for this as well, with no change at the call site.
 */
export class JsonDepthError extends SyntaxError {
  constructor(maxDepth: number) {
    super(`JSON nested deeper than ${maxDepth} levels is not accepted`)
    this.name = 'JsonDepthError'
  }
}

/**
 * JSON.parse for text that came with a request, refusing a document nested deeper than
 * `maxDepth`.
 *
 * JSON.parse reads nesting of any depth, and JSON.stringify cannot write the same value back
 * past a few thousand levels. A parsed value that is stored then fails every later save of
 * the document it sits in, and one that is echoed fails the reply. The depth is measured on
 * the raw text first, in one pass and before anything is parsed: a quote opens and closes a
 * string, a backslash inside a string skips the character after it, and outside a string an
 * opening bracket or brace goes one level down and a closing one comes back up. For valid
 * JSON that count is exact. Text that is not valid JSON may be counted wrongly, and it is
 * refused either way, by this check or by JSON.parse. Throws a SyntaxError in both cases.
 */
export function parseJsonBounded(text: string, maxDepth: number = MAX_JSON_DEPTH): unknown {
  let depth = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (inString) {
      if (c === 0x5c) i++
      else if (c === 0x22) inString = false
    } else if (c === 0x22) {
      inString = true
    } else if (c === 0x5b || c === 0x7b) {
      depth += 1
      if (depth > maxDepth) throw new JsonDepthError(maxDepth)
    } else if (c === 0x5d || c === 0x7d) {
      depth -= 1
    }
  }
  return JSON.parse(text)
}
