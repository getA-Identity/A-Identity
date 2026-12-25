/**
 * JSON that came with a request is read with a limit on its nesting.
 *
 * JSON.parse reads nesting of any depth, and a value read that way can be one JSON.stringify
 * cannot write back. parseJsonBounded measures the nesting on the raw text before it parses
 * anything, and refuses a document deeper than the limit. These pin the count (exact at the
 * limit, one over is refused), what does not count (anything inside a string), and that the
 * answer for every accepted document is JSON.parse's own.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JsonDepthError, MAX_JSON_DEPTH, parseJsonBounded } from './json-text.js'

/** `depth` arrays inside each other, the innermost holding 1. */
const arrays = (depth: number) => `${'['.repeat(depth)}1${']'.repeat(depth)}`
/** `depth` objects inside each other, the innermost holding 1. */
const objects = (depth: number) => `${'{"a":'.repeat(depth)}1${'}'.repeat(depth)}`

function depthOf(value: unknown): number {
  let depth = 0
  let at = value
  while (at !== null && typeof at === 'object') {
    depth += 1
    at = Array.isArray(at) ? at[0] : (at as Record<string, unknown>).a
  }
  return depth
}

test('a document at the nesting limit is read, and one level deeper is refused', () => {
  assert.equal(MAX_JSON_DEPTH, 64)
  for (const build of [arrays, objects]) {
    assert.equal(depthOf(parseJsonBounded(build(MAX_JSON_DEPTH))), MAX_JSON_DEPTH)
    assert.throws(() => parseJsonBounded(build(MAX_JSON_DEPTH + 1)), JsonDepthError)
  }
  // Arrays and objects count alike, in any mix.
  const mixed = (depth: number) => `${'[{"a":'.repeat(depth / 2)}1${'}]'.repeat(depth / 2)}`
  assert.doesNotThrow(() => parseJsonBounded(mixed(MAX_JSON_DEPTH)))
  assert.throws(() => parseJsonBounded(mixed(MAX_JSON_DEPTH + 2)), JsonDepthError)
  // The limit is the caller's to choose, and the count is of what is open at once.
  assert.deepEqual(parseJsonBounded('[[1],[2],[3]]', 2), [[1], [2], [3]])
  assert.throws(() => parseJsonBounded('[[[1]]]', 2), JsonDepthError)
  assert.deepEqual(parseJsonBounded('{"a":{"b":1},"c":{"d":2},"e":[1,2,3]}', 2), { a: { b: 1 }, c: { d: 2 }, e: [1, 2, 3] })
})

test('the refusal is a SyntaxError that names the limit, so a caller that answers 400 for unparseable JSON answers 400 for it', () => {
  let thrown: unknown
  try {
    parseJsonBounded(arrays(MAX_JSON_DEPTH + 1))
  } catch (e) {
    thrown = e
  }
  assert.ok(thrown instanceof SyntaxError)
  assert.ok(thrown instanceof JsonDepthError)
  assert.equal((thrown as Error).name, 'JsonDepthError')
  assert.equal((thrown as Error).message, `JSON nested deeper than ${MAX_JSON_DEPTH} levels is not accepted`)
})

test('brackets, braces and quotes inside a string are text, not nesting', () => {
  const brackets = '['.repeat(200) + '{'.repeat(200)
  // A long run of opening brackets as a string value and as a key.
  assert.deepEqual(parseJsonBounded(JSON.stringify({ text: brackets }), 1), { text: brackets })
  assert.deepEqual(parseJsonBounded(JSON.stringify({ [brackets]: 1 }), 1), { [brackets]: 1 })
  // An escaped quote does not end the string, and an escaped backslash does not escape the quote after it.
  const quoted = { a: 'say "[[[" twice', b: 'ends with a backslash \\', c: ['[', ']', '\\"[', '['] }
  assert.deepEqual(parseJsonBounded(JSON.stringify(quoted), 2), quoted)
  assert.deepEqual(parseJsonBounded('{"a":"\\\\","b":[1]}', 2), { a: '\\', b: [1] })
  assert.deepEqual(parseJsonBounded('{"a":"\\u005b\\u007b","b":[[1]]}', 3), { a: '[{', b: [[1]] })
  assert.throws(() => parseJsonBounded('{"a":"\\\\","b":[[1]]}', 2), JsonDepthError)
})

test('every document within the limit reads exactly as JSON.parse reads it', () => {
  const documents = [
    'null', 'true', '0', '-1.5e3', '"text"', '[]', '{}', ' \n\t[ 1 , { "a" : [ ] } ] ',
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'pre_action_check', arguments: { agentId: 'agent_1', surface: 'trade', intent: { kind: 'order', notionalUsd: 25, symbol: 'AAPL' }, snapshot: { todayNotionalUsd: 0, positions: [{ symbol: 'AAPL', valueUsd: 10 }] } } } }),
    JSON.stringify({ name: 'An agent', services: [{ name: 'translation', priceUsd: 1, unit: 'per action' }], registrations: [{ agentId: 1, agentRegistry: 'eip155:1:0x0' }] }),
  ]
  for (const text of documents) assert.deepEqual(parseJsonBounded(text), JSON.parse(text), text)
})

test('text that is not JSON is refused with a SyntaxError, whatever the count made of it', () => {
  for (const text of ['', '{', '[1,', '{"a":}', 'not json', '"unterminated', ']]]]', '{"a":1}}', '[1]]', "{'a':1}"]) {
    assert.throws(() => parseJsonBounded(text), SyntaxError, JSON.stringify(text))
  }
  // Unbalanced text over the limit is refused as well; which of the two checks says so is not pinned.
  assert.throws(() => parseJsonBounded('['.repeat(MAX_JSON_DEPTH + 1)), SyntaxError)
})

test('a document is measured in one pass: a body-sized one is read, or refused, quickly', () => {
  // Both are the size of the largest request body (256 KiB), with plain content. The second
  // is one level over the limit, and that level comes after all of its text.
  const wide = `[${'[1],'.repeat(65_000)}[1]]`
  const tooDeep = `["${'a'.repeat(260_000)}",${arrays(MAX_JSON_DEPTH)}]`
  const t0 = performance.now()
  assert.equal((parseJsonBounded(wide) as unknown[]).length, 65_001)
  assert.throws(() => parseJsonBounded(tooDeep), JsonDepthError)
  const elapsed = performance.now() - t0
  assert.ok(elapsed < 500, `measuring and reading took ${elapsed.toFixed(1)} ms; a few milliseconds is expected`)
})
