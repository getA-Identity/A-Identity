/**
 * A request that fails costs that request, never the process.
 *
 * The listener node:http calls is async, and node:http does not await it: before the guard, a
 * throw anywhere outside the route groups' own try/catch (the target parse, the cookie parse,
 * the auth routes) left the listener as an unhandled rejection, and Node ended the process,
 * with every other request in flight. These drive the real listener from http.ts on an
 * ephemeral port on 127.0.0.1, with input it used to fail on, and check after each that the
 * next request is still served. Nothing here leaves this machine.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { issueToken } from '../auth/session.js'
import { SESSION_COOKIE, parseCookies, stringFields } from './shared.js'
import { EXIT_FLUSH_WAIT_MS, exitOnUncaughtException, guardRequestListener, isUnparseableInput, logUnhandledRejection } from './guard.js'
import { trackInFlight } from './shutdown.js'
import { flushState, saveState, type FlushOutcome } from '../storage.js'

// http.ts loads state, listens on PORT and starts its workers on import, unless this is set
// first; with it set, the import hands over the listener and nothing else.
;(globalThis as Record<symbol, unknown>)[Symbol.for('a-identity.http.listener-only')] = true
const { requestListener } = await import('../http.js')

type Reply = { status: number; body: string; json: Record<string, unknown> | null }

/** How long any single wait here may take before it fails and says what did not come, so that the test's own clean-up runs. */
const STEP_WAIT_MS = 10_000

/** The result of `work`, or a failure that says what did not come. */
async function soon<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), STEP_WAIT_MS)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Wait until `ready` holds, checking every few milliseconds. */
async function until(ready: () => boolean, what: string): Promise<void> {
  const started = Date.now()
  while (!ready()) {
    if (Date.now() - started > STEP_WAIT_MS) throw new Error(`timed out waiting until ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function parsed(body: string): Record<string, unknown> | null {
  try {
    return JSON.parse(body) as Record<string, unknown>
  } catch {
    return null
  }
}

async function serve(listener: http.RequestListener): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer(listener)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function send(port: number, path: string, opts: { method?: string; headers?: http.OutgoingHttpHeaders; body?: string } = {}): Promise<Reply> {
  const reply = new Promise<Reply>((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path, method: opts.method ?? 'GET', headers: opts.headers, agent: false },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body, json: parsed(body) }))
      },
    )
    req.on('error', reject)
    req.end(opts.body)
  })
  return soon(reply, `the answer to ${opts.method ?? 'GET'} ${path}`)
}

const postJson = (port: number, path: string, body: string) =>
  send(port, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })

/** Bytes straight onto a socket, for a request target node's own client would not send. */
function sendRaw(port: number, text: string): Promise<Reply> {
  const reply = new Promise<Reply>((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(text))
    let data = ''
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      data += chunk
    })
    socket.on('end', () => {
      const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(data)?.[1] ?? 0)
      const at = data.indexOf('\r\n\r\n')
      const body = at >= 0 ? data.slice(at + 4) : ''
      resolve({ status, body, json: parsed(body) })
    })
    socket.on('error', reject)
  })
  return soon(reply, `the answer to ${text.split('\r\n')[0]}`)
}

/** Run `fn` with console.error collected rather than printed, and hand back what was logged. */
async function logged<T>(fn: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = []
  const real = console.error
  console.error = (...args: unknown[]) => {
    lines.push(args.map((a) => (a instanceof Error ? a.stack ?? a.message : String(a))).join(' '))
  }
  try {
    return { value: await fn(), lines }
  } finally {
    console.error = real
  }
}

/** The request every test ends on: the same listener still answers. */
async function stillServing(port: number): Promise<void> {
  const next = await send(port, '/api/auth/me')
  assert.equal(next.status, 200, 'the next request is served')
  assert.deepEqual(next.json, { authenticated: false })
}

test('a cookie value that cannot be decoded is kept as sent, and the cookies beside it still read', () => {
  assert.deepEqual(parseCookies('x=%'), { x: '%' })
  // A UTF-8 escape cut short: two bytes of a three-byte character, then half an escape.
  assert.deepEqual(parseCookies('x=%E0%A4%A'), { x: '%E0%A4%A' })
  assert.deepEqual(parseCookies('a=%E0%A4%A; s=one%20two; b=%; c=%E2%9C%93'), {
    a: '%E0%A4%A',
    s: 'one two',
    b: '%',
    c: '\u2713',
  })
  assert.deepEqual(parseCookies(undefined), {})
  assert.deepEqual(parseCookies('no-equals-sign'), {})
})

test('the listener answers a request carrying a cookie that cannot be decoded, and serves the next one', async () => {
  const server = await serve(requestListener)
  try {
    const first = await send(server.port, '/api/auth/me', { headers: { Cookie: 'x=%' } })
    assert.equal(first.status, 200)
    assert.deepEqual(first.json, { authenticated: false })
    await stillServing(server.port)

    // The session cookie beside one that cannot be decoded still signs the caller in.
    const token = issueToken('cookie@guard.test', 'email')
    const signedIn = await send(server.port, '/api/auth/me', { headers: { Cookie: `x=%E0%A4%A; ${SESSION_COOKIE}=${token}; y=%` } })
    assert.equal(signedIn.status, 200)
    assert.equal((signedIn.json?.user as Record<string, unknown> | undefined)?.email, 'cookie@guard.test')
    assert.equal(signedIn.json?.verified, true)
  } finally {
    await server.close()
  }
})

test('a login body with a field of the wrong type answers 400 naming it, and the server keeps serving', async () => {
  const server = await serve(requestListener)
  try {
    const cases: [string, string][] = [
      ['{"name":1}', 'name must be a string'],
      ['{"email":{}}', 'email must be a string'],
      // Both of these reached a string method on the field: name.trim() and String(email).
      ['{"email":"guard@login.test","name":1}', 'name must be a string'],
      ['{"email":{"toString":1}}', 'email must be a string'],
      ['{"email":["guard@login.test"],"name":[]}', 'email and name must be strings'],
    ]
    for (const [body, error] of cases) {
      const reply = await postJson(server.port, '/api/auth/login', body)
      assert.equal(reply.status, 400, body)
      assert.deepEqual(reply.json, { error }, body)
      await stillServing(server.port)
    }
    // A login with strings is answered as it always was.
    const ok = await postJson(server.port, '/api/auth/login', '{"email":" Guard@Login.test ","name":"  Guard  "}')
    assert.equal(ok.status, 200)
    assert.deepEqual(ok.json?.user, { email: 'guard@login.test', name: 'Guard' })
    const unnamed = await postJson(server.port, '/api/auth/login', '{"email":"guard@login.test","name":null}')
    assert.deepEqual(unnamed.json?.user, { email: 'guard@login.test', name: 'guard' })
  } finally {
    await server.close()
  }
})

test('a request target new URL cannot parse answers 400 with one log line, and the server keeps serving', async () => {
  const server = await serve(requestListener)
  try {
    for (const target of ['//a:b/', 'http://a:b/', '//[x/?token=kept-out-of-the-log']) {
      const { value: reply, lines } = await logged(() =>
        sendRaw(server.port, `GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`),
      )
      assert.equal(reply.status, 400, target)
      assert.deepEqual(reply.json, { error: 'the request could not be parsed', reason: 'Invalid URL' }, target)
      assert.equal(lines.length, 1, `one log line for ${target}`)
      assert.equal(lines[0].includes('\n'), false, 'and it is one line')
      assert.match(lines[0], /^\[http\] GET \S+ failed, answered 400: TypeError: Invalid URL$/)
      assert.equal(lines[0].includes('kept-out-of-the-log'), false, 'the query is not logged')
      await stillServing(server.port)
    }
  } finally {
    await server.close()
  }
})

test('a handler that throws answers 500, a rejection too, and the server keeps serving', async () => {
  const lines: string[] = []
  const handler = (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> | void => {
    const path = (req.url ?? '/').split('?')[0]
    if (path === '/throws') throw new Error('internal detail one')
    if (path === '/rejects') return Promise.reject(new TypeError('internal detail two'))
    if (path === '/rejects-a-string') return Promise.reject('a plain string')
    if (path === '/bad-escape') return Promise.resolve().then(() => void decodeURIComponent('%'))
    if (path === '/after-headers') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.write('partial')
      return Promise.reject(new Error('after the head'))
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{"ok":true}')
  }
  const server = await serve(guardRequestListener(handler, (line) => lines.push(line)))
  const ok = async () => assert.deepEqual((await send(server.port, '/ok')).json, { ok: true })
  try {
    for (const path of ['/throws', '/rejects', '/rejects-a-string']) {
      const reply = await send(server.port, `${path}?secret=kept-out-of-the-log`)
      assert.equal(reply.status, 500, path)
      assert.deepEqual(reply.json, { error: 'request failed' }, `${path}: no internal detail in the answer`)
      await ok()
    }
    const escape = await send(server.port, '/bad-escape')
    assert.equal(escape.status, 400, 'a percent escape that does not decode is the input, so 400')
    assert.equal(escape.json?.reason, 'URI malformed')
    await ok()

    const started = await send(server.port, '/after-headers')
    assert.equal(started.status, 200, 'the status already sent stands')
    assert.equal(started.body, 'partial', 'and the response is ended, not left open')
    await ok()

    assert.equal(lines.length, 5, 'one line per failed request, none for the ones served')
    assert.ok(lines.every((line) => !line.includes('\n')), 'each a single line')
    assert.ok(lines.every((line) => !line.includes('kept-out-of-the-log')), 'with no query string')
    assert.match(lines[0], /^\[http\] GET \/throws failed, answered 500: Error: internal detail one \(at /)
    assert.match(lines[1], /^\[http\] GET \/rejects failed, answered 500: TypeError: internal detail two \(at /)
    assert.match(lines[2], /^\[http\] GET \/rejects-a-string failed, answered 500: a thrown string: a plain string$/)
    assert.match(lines[3], /^\[http\] GET \/bad-escape failed, answered 400: URIError: URI malformed$/)
    assert.match(lines[4], /^\[http\] GET \/after-headers failed, the response had started, so it was ended: Error: after the head/)
  } finally {
    await server.close()
  }
})

test('only input that cannot be parsed counts as the request at fault', () => {
  const invalidUrl = (() => {
    try {
      new URL('//a:b/', 'http://localhost')
    } catch (e) {
      return e
    }
    return null
  })()
  const badJson = (() => {
    try {
      JSON.parse('{')
    } catch (e) {
      return e
    }
    return null
  })()
  assert.equal(isUnparseableInput(invalidUrl), true, 'a target new URL refuses')
  assert.equal(isUnparseableInput(badJson), true, 'a body JSON.parse refuses')
  assert.equal(isUnparseableInput(new URIError('URI malformed')), true, 'a percent escape that does not decode')
  for (const ours of [new Error('x'), new TypeError('y'), new RangeError('z'), null, undefined, 'text', 7, { code: 'ECONNRESET' }]) {
    assert.equal(isUnparseableInput(ours), false, String(ours))
  }
})

test('a body field is read as a string only when it is one, and any other type is named', () => {
  assert.deepEqual(stringFields({ a: 'x', b: null }, ['a', 'b', 'c']), { ok: true, fields: { a: 'x' } })
  assert.deepEqual(stringFields({ a: 1 }, ['a', 'b']), { ok: false, error: 'a must be a string' })
  assert.deepEqual(stringFields({ a: {}, b: [], c: true }, ['a', 'b', 'c']), { ok: false, error: 'a, b and c must be strings' })
  // A body that is not a JSON object has none of the fields, and an inherited name is not one.
  for (const body of [null, undefined, 'a', 3, ['x'], Object.create({ a: 'inherited' })]) {
    assert.deepEqual(stringFields(body, ['a']), { ok: true, fields: {} }, JSON.stringify(body) ?? 'undefined')
  }
})

test('an unhandled rejection is logged in one entry and nothing exits', () => {
  const lines: string[] = []
  const onRejection = logUnhandledRejection((line) => lines.push(line))
  onRejection(new Error('nobody awaited this'))
  onRejection({ toString: 1 })
  assert.equal(lines.length, 2)
  assert.match(lines[0], /^\[process\] unhandled rejection, logged and still serving: Error: nobody awaited this/)
  assert.match(lines[1], /^\[process\] unhandled rejection, logged and still serving: a thrown object: $/)
  // A log that throws is not allowed to turn into a second failure.
  assert.doesNotThrow(() => logUnhandledRejection(() => { throw new Error('log down') })(new Error('x')))
})

test('an uncaught exception stops accepting connections, flushes the state once, then exits 1', async () => {
  const events: string[] = []
  let release!: () => void
  const onException = exitOnUncaughtException({
    stopAccepting: () => events.push('stop accepting'),
    flush: () => {
      events.push('flush')
      return new Promise<FlushOutcome>((resolve) => {
        release = () => {
          events.push('flushed')
          resolve({ ok: true, written: true })
        }
      })
    },
    exit: (code) => events.push(`exit ${code}`),
    log: (line) => events.push(line.split(':')[0]),
    waitMs: 1_000,
  })
  onException(new Error('reached the top'))
  onException(new Error('a second one, while flushing'))
  assert.deepEqual(events, [
    '[process] uncaught exception, no new connections, flushing state and exiting',
    'stop accepting',
    'flush',
    '[process] uncaught exception while exiting',
  ])
  release()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events.slice(4), ['flushed', 'exit 1'], 'the exit waits for the flush, and happens once')
})

test('a flush that never settles, fails or throws is given up on, so nothing holds the exit', async () => {
  assert.equal(EXIT_FLUSH_WAIT_MS, 5_000, 'the wait when the entry names no other')
  // Settled when the test ends: a wait that is not over by then ends with it, and with it the process.
  let settle: (outcome: FlushOutcome) => void = () => {}
  const flushes: Record<string, () => Promise<FlushOutcome>> = {
    'never settles': () => new Promise<FlushOutcome>((resolve) => (settle = resolve)),
    rejects: () => Promise.reject(new Error('database gone')),
    throws: () => {
      throw new Error('no pool')
    },
    'says it did not write': async () => ({ ok: false, reason: 'connection reset' }),
  }
  try {
    for (const [name, flush] of Object.entries(flushes)) {
      const exits: number[] = []
      const lines: string[] = []
      const started = Date.now()
      exitOnUncaughtException({ stopAccepting: () => {}, flush, exit: (code) => exits.push(code), log: (line) => lines.push(line), waitMs: 40 })(new Error(name))
      await new Promise((resolve) => setTimeout(resolve, 120))
      assert.deepEqual(exits, [1], `${name}: exits 1, once`)
      if (name === 'never settles') {
        assert.ok(Date.now() - started >= 40, 'not before the wait is up')
        assert.match(lines[1], /did not finish within 40 ms/)
      } else if (name === 'says it did not write') {
        assert.equal(lines[1], '[process] the state flush failed: connection reset')
      } else {
        assert.match(lines[1], /the state flush failed/)
      }
    }
  } finally {
    settle({ ok: true, written: false })
  }

  // Closing the server is not allowed to keep the state from being flushed either.
  const events: string[] = []
  exitOnUncaughtException({
    stopAccepting: () => {
      throw new Error('server gone')
    },
    flush: async () => {
      events.push('flush')
      return { ok: true, written: false }
    },
    exit: (code) => events.push(`exit ${code}`),
    log: (line) => events.push(line.split(':').slice(0, 2).join(':')),
  })(new Error('reached the top'))
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(events, [
    '[process] uncaught exception, no new connections, flushing state and exiting: Error',
    '[process] closing the server failed: Error',
    'flush',
    'exit 1',
  ])
})

test('from an uncaught exception on no new connection is accepted and an idle one is closed, while the request in flight is still answered during the flush', async () => {
  let answer: () => void = () => {}
  const server = http.createServer((req, res) => {
    if (req.url === '/slow') answer = () => res.end('still answered')
    else res.end('answered before')
  })
  const inFlight = trackInFlight(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const events: string[] = []
  let release: (outcome: FlushOutcome) => void = () => {}
  const onException = exitOnUncaughtException({
    stopAccepting: () => inFlight.stopAccepting(),
    flush: () => {
      events.push('flush started')
      return new Promise<FlushOutcome>((resolve) => (release = resolve))
    },
    exit: (code) => events.push(`exit ${code}`),
    log: () => {},
    waitMs: 10 * STEP_WAIT_MS,
  })
  // A connection that was answered and is kept for the client's next request.
  const idle = net.connect({ host: '127.0.0.1', port })
  let received = ''
  idle.setEncoding('utf8')
  idle.on('data', (chunk: string) => {
    received += chunk
  })
  idle.on('error', () => {})
  const idleClosed = new Promise<void>((resolve) => idle.once('close', () => resolve()))

  try {
    idle.write('GET /first HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
    await until(() => received.endsWith('answered before') && inFlight.count() === 0, 'the first request is answered')
    const slow = send(port, '/slow')
    slow.catch(() => {}) // awaited below, unless something fails before that
    await until(() => inFlight.count() === 1, 'the slow request has arrived')
    assert.equal(inFlight.connections(), 2)

    onException(new Error('reached the top'))
    assert.deepEqual(events, ['flush started'])

    // The flush is still running, and the server already takes no new connection and closes
    // the one between two requests.
    await assert.rejects(send(port, '/next'), (e: NodeJS.ErrnoException) => e.code === 'ECONNREFUSED')
    await soon(idleClosed, 'the idle connection to be closed')
    assert.equal(inFlight.count(), 1, 'the request in flight is left alone')
    answer()
    const reply = await slow
    assert.equal(reply.status, 200)
    assert.equal(reply.body, 'still answered')
    assert.deepEqual(events, ['flush started'], 'nothing exits before the flush is done')

    release({ ok: true, written: true })
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(events, ['flush started', 'exit 1'])
  } finally {
    // Whatever the test found, nothing of it is left listening or waiting.
    release({ ok: true, written: true })
    idle.destroy()
    server.closeAllConnections()
    server.close()
  }
})

test('an uncaught exception whose last flush does not write the state says so, with the reason (the real flush)', async () => {
  const run = async (getPool: () => Promise<unknown>): Promise<string[]> => {
    const lines: string[] = []
    let exited!: () => void
    const done = new Promise<void>((resolve) => (exited = resolve))
    exitOnUncaughtException({
      stopAccepting: () => {},
      flush: () => flushState(getPool),
      exit: (code) => {
        lines.push(`exit ${code}`)
        exited()
      },
      log: (line) => lines.push(line.split('\n')[0]),
      waitMs: 5_000,
    })(new Error('reached the top'))
    await soon(done, 'the exit after the flush')
    return lines
  }
  const first = '[process] uncaught exception, no new connections, flushing state and exiting: Error: reached the top'

  saveState({ marker: 'not written' })
  const failed = await logged(() =>
    run(async () => ({
      query: async () => {
        throw new Error('connection reset')
      },
    })),
  )
  assert.deepEqual(failed.value, [first, '[process] the state flush failed: connection reset', 'exit 1'])

  // A flush that writes the state is not logged as failed.
  const written: string[] = []
  saveState({ marker: 'written' })
  const wrote = await run(async () => ({
    query: async (_statement: unknown, params: unknown[]) => {
      written.push(String(params[1]))
      return { rowCount: 1 }
    },
  }))
  assert.deepEqual(wrote, [first, 'exit 1'])
  assert.deepEqual(written, ['{"marker":"written"}'])
})
