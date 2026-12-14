/**
 * A fetched JSON document of a chosen length, for the tests of everything that reads one through
 * readTextBounded (bounded-body.ts).
 *
 * It is valid JSON and it ends, so a reader with no limit takes it for an ordinary document and
 * the test fails on what that reader answers, instead of filling the memory of the machine. It is
 * handed out a piece at a time, only as it is asked for, so a test can also say where a reader
 * stopped.
 */

/** How much is handed out at a time, in bytes. */
export const PIECE_BYTES = 16 * 1024

export type LongDocument = {
  response: Response
  /** The bytes handed out so far. */
  given: () => number
  /** True once the reader gave up on the rest. */
  dropped: () => boolean
}

/** `fields` as a JSON object, with a field of padding that makes the whole text `bytes` long. ASCII only. */
export function longDocument(fields: Record<string, unknown>, bytes: number, cancel: () => Promise<void> | void = () => undefined): LongDocument {
  const head = JSON.stringify({ ...fields, padding: '' }).slice(0, -2)
  const tail = '"}'
  let padding = bytes - head.length - tail.length
  if (padding < 0) throw new Error(`a document with these fields is longer than ${bytes} bytes`)
  const encoder = new TextEncoder()
  let given = 0
  let dropped = false
  const give = (controller: ReadableStreamDefaultController<Uint8Array>, text: string) => {
    given += text.length
    controller.enqueue(encoder.encode(text))
  }
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (given === 0) return give(controller, head)
        const next = Math.min(padding, PIECE_BYTES)
        padding -= next
        give(controller, 'x'.repeat(next) + (padding === 0 ? tail : ''))
        if (padding === 0) controller.close()
      },
      cancel() {
        dropped = true
        return cancel()
      },
    },
    { highWaterMark: 0 },
  )
  return { response: new Response(body, { status: 200, headers: { 'content-type': 'application/json' } }), given: () => given, dropped: () => dropped }
}
