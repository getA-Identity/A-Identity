/**
 * The reader for a document fetched from an address somebody else chose (bounded-body.ts).
 *
 * In memory, and over a server on 127.0.0.1 for the two things only a real connection shows: an
 * answer that arrives packed, and one that stops arriving. What each caller answers for a document
 * past its limit is tested with that caller: commerce.test.ts, erc8004.test.ts,
 * chains/stellar/stellar8004.test.ts and register-agent-door.test.ts.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { AGENT_DOCUMENT_MAX_BYTES, BodyTooLargeError, readTextBounded } from './bounded-body.js'
import { longDocument, PIECE_BYTES } from '../fixtures/long-document.js'

const MIB = 1024 * 1024

/** A response whose body arrives in exactly these pieces. */
const inPieces = (pieces: Uint8Array[]): Response => {
  let next = 0
  return new Response(
    new ReadableStream<Uint8Array>({
      pull(controller) {
        if (next < pieces.length) controller.enqueue(pieces[next++])
        else controller.close()
      },
    }),
  )
}

/** The promise, or a failure after five seconds: a read that waits for good turns red instead of holding the run. */
async function soon<T>(pending: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('still waiting after 5 s')), 5000)
  })
  return Promise.race([pending, late]).finally(() => clearTimeout(timer))
}

async function serving(listener: http.RequestListener, use: (url: string) => Promise<void>): Promise<void> {
  const server = http.createServer(listener)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

test('a document of exactly the limit is read whole; one byte more is refused, and the rest is not asked for', async () => {
  const limit = 5 * PIECE_BYTES
  const whole = longDocument({ name: 'At the limit' }, limit)
  const text = await readTextBounded(whole.response, limit)
  assert.equal(text.length, limit)
  assert.equal((JSON.parse(text) as { name: string }).name, 'At the limit')
  assert.equal(whole.dropped(), false)

  await assert.rejects(readTextBounded(longDocument({ name: 'One over' }, limit + 1).response, limit), (e: unknown) => {
    assert.ok(e instanceof BodyTooLargeError)
    assert.equal(e.message, `the document is larger than ${limit} bytes`)
    return true
  })

  const long = longDocument({ name: 'Long' }, 8 * MIB)
  await assert.rejects(readTextBounded(long.response, limit), BodyTooLargeError)
  assert.equal(long.dropped(), true, 'the rest was given up')
  assert.ok(long.given() <= limit + 2 * PIECE_BYTES, `${long.given()} bytes were asked for, the limit is ${limit}`)
  assert.equal(AGENT_DOCUMENT_MAX_BYTES, MIB, 'the limit a document about an agent is read to')
})

test('the text is the text response.text() gives, however the bytes were cut into pieces', async () => {
  const bytes = (...values: number[]) => Uint8Array.from(values)
  const utf8 = (s: string) => new TextEncoder().encode(s)
  const mixed = utf8('{"name":"café 中文 \u{1f600}"}')
  const cases: [string, Uint8Array][] = [
    ['plain', utf8('{"name":"plain"}')],
    ['characters of two, three and four bytes', mixed],
    ['a byte order mark in front', Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8('{}')])],
    ['bytes that are not UTF-8', bytes(0x7b, 0xff, 0xfe, 0x7d)],
    ['a character cut short at the end', bytes(0x61, 0xe4, 0xb8)],
    ['nothing at all', bytes()],
  ]
  for (const [label, body] of cases) {
    const expected = await new Response(body as Uint8Array<ArrayBuffer>).text()
    for (const size of [1, 2, 3, 7, 1000]) {
      const pieces: Uint8Array[] = []
      for (let at = 0; at < body.length; at += size) pieces.push(body.slice(at, at + size))
      assert.equal(await readTextBounded(inPieces(pieces), 1000), expected, `${label}, ${size} bytes at a time`)
    }
    // Bytes are what is counted, not characters.
    if (body.length) {
      assert.equal(await readTextBounded(inPieces([body]), body.length), expected, label)
      await assert.rejects(readTextBounded(inPieces([body]), body.length - 1), BodyTooLargeError, label)
    }
  }
  assert.equal(await readTextBounded(new Response(null, { status: 204 }), 10), '', 'an answer with no body')
})

test('an answer that arrives packed is counted by what it unpacks to', async () => {
  const unpacked = (bytes: number) => `{"padding":"${'x'.repeat(bytes - 14)}"}`
  const answers: Record<string, Buffer> = { '/long': gzipSync(unpacked(16 * MIB)), '/limit': gzipSync(unpacked(MIB)) }
  assert.ok(answers['/long'].length < 32 * 1024, `${answers['/long'].length} bytes cross the connection`)
  await serving(
    (req, res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
      res.end(answers[req.url ?? ''])
    },
    async (url) => {
      const atLimit = await readTextBounded(await fetch(new URL('/limit', url)), MIB)
      assert.equal(atLimit.length, MIB)
      await assert.rejects(async () => readTextBounded(await fetch(new URL('/long', url)), MIB), BodyTooLargeError)
    },
  )
})

test('a body that fails on the way is thrown as it is, and one that never confirms the close holds nothing up', async () => {
  const cut = new Error('the connection was cut')
  const broken = new Response(new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(cut) }))
  await assert.rejects(readTextBounded(broken, 100), (e: unknown) => e === cut)

  // The close is asked for and never answered: the refusal does not wait for it.
  const stuck = longDocument({ name: 'Stuck' }, 8 * MIB, () => new Promise<void>(() => undefined))
  await assert.rejects(soon(readTextBounded(stuck.response, PIECE_BYTES)), BodyTooLargeError)
  assert.equal(stuck.dropped(), true)
  // Nor does a close that fails become an unhandled rejection.
  const failing = longDocument({ name: 'Failing' }, 8 * MIB, () => Promise.reject(new Error('no')))
  await assert.rejects(readTextBounded(failing.response, PIECE_BYTES), BodyTooLargeError)
  await new Promise((resolve) => setImmediate(resolve))

  // The time limit the caller gave fetch also covers a body that starts and then stops.
  await serving(
    (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.write('{"name":"')
    },
    async (url) => {
      // The request is made inside the assertion, so it is the same refusal when the limit runs
      // out on a busy machine before the headers are in.
      const read = async () => readTextBounded(await fetch(url, { signal: AbortSignal.timeout(150) }), 100)
      await assert.rejects(soon(read()), (e: unknown) => (e as Error).name === 'TimeoutError')
    },
  )
})
