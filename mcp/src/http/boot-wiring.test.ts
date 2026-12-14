/**
 * The wiring of the backend entry, run for real.
 *
 * Every other test of the request guard, the process handlers and the shutdown drives those
 * functions directly. What ties them to the process is a handful of lines in http.ts boot(),
 * and a test that never starts the entry cannot tell whether they are there. These start the
 * built entry (dist/http.js) as a child process on a port the operating system picks, with no
 * database, with an empty data folder of its own and with nothing in its environment that names
 * another host, and watch what the process does: a request target it cannot parse, a rejection
 * nobody handles, SIGTERM with a request in flight, and an exception that reaches the top. The
 * lines no such run can tell apart are read from the source at the end.
 *
 * The test talks to the child on 127.0.0.1 only, every wait has a bound, and the child is
 * stopped and its data folder removed whatever a test does.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ENTRY = fileURLToPath(new URL('../http.js', import.meta.url))

/**
 * Runs in the child before the entry. No request can raise either of these, so the test asks
 * for them over the channel node gives a child process: a rejection nobody handles, and an
 * exception nobody catches. When the test process goes away, the child ends with it.
 */
const PRELOAD = [
  "process.on('message', (message) => {",
  "  if (message === 'reject') Promise.reject(new Error('raised by the test: nobody handles this'))",
  "  if (message === 'throw') throw new Error('raised by the test: nobody catches this')",
  '})',
  "process.on('disconnect', () => process.exit(0))",
].join('\n')

const BOOT_WAIT_MS = 60_000
const STEP_WAIT_MS = 30_000

/**
 * The result of `work`, or after STEP_WAIT_MS a failure that says what did not come. Without it
 * a child that does not end would hold the test to its own limit, where no `finally` runs, and
 * the child would be left behind.
 */
async function within<T>(work: Promise<T>, failure: () => string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${failure()} (waited ${STEP_WAIT_MS} ms)`)), STEP_WAIT_MS)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

type Exit = { code: number | null; signal: NodeJS.Signals | null }

type Backend = {
  child: ChildProcess
  port: number
  /** The first line the child has logged, or logs within the wait, that matches. */
  logged: (pattern: RegExp, what: string, ms?: number) => Promise<string>
  /** How the child ended, once it has and its output is complete; fails with its last lines when it does not end. */
  exit: () => Promise<Exit>
  stop: () => Promise<void>
}

/** Start the built entry on a port of its own, and wait until it says where it listens. */
async function startBackend(): Promise<Backend> {
  // Where the child keeps its state. Without a folder of its own it would read what the checkout
  // these tests run in has in mcp/data, and a document there with a change waiting at boot would
  // be written back when the child stops.
  const dataDir = mkdtempSync(join(tmpdir(), 'a-identity-boot-'))
  // Beside that only what the entry needs to start by itself: any free port, and no background
  // read of a chain. A database URL, a worker token or a public URL in the environment of
  // whoever runs the tests is not passed on. The options a test run sets for node itself are.
  const env: NodeJS.ProcessEnv = { PORT: '0', ARC_VAULT_SWEEP: 'off', A_IDENTITY_DATA_DIR: dataDir }
  for (const name of ['NODE_OPTIONS', 'NO_NETWORK_LOG']) {
    const value = process.env[name]
    if (value) env[name] = value
  }
  const child = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(PRELOAD)}`, ENTRY], {
    env,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  })

  const lines: string[] = []
  let partial = ''
  let closed = false
  let watchers: (() => void)[] = []
  const changed = (): void => {
    const waiting = watchers
    watchers = []
    for (const wake of waiting) wake()
  }
  child.stderr?.setEncoding('utf8')
  child.stderr?.on('data', (chunk: string) => {
    const parts = (partial + chunk).split('\n')
    partial = parts.pop() ?? ''
    lines.push(...parts)
    changed()
  })
  const exited = new Promise<Exit>((resolve) => {
    // 'close' comes after 'exit', once the output has been read to its end.
    child.once('close', (code, signal) => {
      if (partial) lines.push(partial)
      closed = true
      changed()
      resolve({ code, signal })
    })
  })
  child.once('error', () => {})

  const logged = async (pattern: RegExp, what: string, ms = STEP_WAIT_MS): Promise<string> => {
    const deadline = Date.now() + ms
    for (;;) {
      const hit = lines.find((line) => pattern.test(line))
      if (hit !== undefined) return hit
      const left = deadline - Date.now()
      if (closed || left <= 0) {
        throw new Error(`${what}: no line matching ${pattern} ${closed ? 'before the process ended' : `within ${ms} ms`}. It logged:\n${lines.slice(-25).join('\n')}`)
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left)
        watchers.push(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }
  const exit = (): Promise<Exit> => within(exited, () => `the process did not end. It logged:\n${lines.slice(-25).join('\n')}\n`)
  const stop = async (): Promise<void> => {
    try {
      if (!closed) child.kill('SIGKILL')
      await exit()
    } finally {
      rmSync(dataDir, { recursive: true, force: true })
    }
  }

  try {
    const listening = await logged(/^\[a-identity-mcp\] HTTP on http:\/\/localhost:\d+$/, 'the entry starts listening', BOOT_WAIT_MS)
    const port = Number(/:(\d+)$/.exec(listening)?.[1])
    assert.ok(port > 0, `a port the operating system picked (${listening})`)
    return { child, port, logged, exit, stop }
  } catch (e) {
    await stop()
    throw e
  }
}

type Connection = { socket: net.Socket; received: () => string; closed: Promise<void>; until: (pattern: RegExp, what: string) => Promise<void> }

/** A connection to the child on the loopback address, with everything it has sent so far. */
function openConnection(port: number): Promise<Connection> {
  const opened = new Promise<Connection>((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port })
    let text = ''
    let watchers: (() => void)[] = []
    let ended = false
    const changed = (): void => {
      const waiting = watchers
      watchers = []
      for (const wake of waiting) wake()
    }
    socket.setEncoding('utf8')
    socket.on('data', (chunk: string) => {
      text += chunk
      changed()
    })
    const closed = new Promise<void>((done) =>
      socket.once('close', () => {
        ended = true
        changed()
        done()
      }),
    )
    const until = async (pattern: RegExp, what: string): Promise<void> => {
      const deadline = Date.now() + STEP_WAIT_MS
      while (!pattern.test(text)) {
        const left = deadline - Date.now()
        if (ended || left <= 0) throw new Error(`${what}: the connection ${ended ? 'closed' : 'said nothing more'} after ${JSON.stringify(text)}`)
        await new Promise<void>((wake) => {
          const timer = setTimeout(wake, left)
          watchers.push(() => {
            clearTimeout(timer)
            wake()
          })
        })
      }
    }
    socket.once('connect', () => {
      // From here on an error ends the connection, which 'close' reports.
      socket.on('error', () => {})
      resolve({ socket, received: () => text, closed, until })
    })
    socket.once('error', reject)
  })
  return within(opened, () => 'the connection to the child was neither opened nor refused')
}

/** One request written as bytes, and the whole answer: the request asks for the connection to be closed after it. */
async function request(port: number, head: string): Promise<{ status: number; headers: string; body: string }> {
  const connection = await openConnection(port)
  connection.socket.write(`${head}\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`)
  try {
    await within(connection.closed, () => `no whole answer to ${head}; received ${JSON.stringify(connection.received())}`)
  } finally {
    connection.socket.destroy()
  }
  const text = connection.received()
  const at = text.indexOf('\r\n\r\n')
  return { status: Number(/^HTTP\/1\.1 (\d{3}) /.exec(text)?.[1] ?? 0), headers: at >= 0 ? text.slice(0, at) : text, body: at >= 0 ? text.slice(at + 4) : '' }
}

test('the built entry answers a request target it cannot parse with 400, and keeps serving after a rejection nobody handles', { timeout: 180_000 }, async () => {
  const backend = await startBackend()
  try {
    // http.createServer(requestListener): without the guard around the listener this request
    // is never answered.
    const unparseable = await request(backend.port, 'GET //a:b/ HTTP/1.1')
    assert.equal(unparseable.status, 400)
    assert.match(unparseable.body, /the request could not be parsed/)
    await backend.logged(/^\[http\] GET \/\/a:b\/ failed, answered 400: /, 'the failed request is logged once')

    // process.on('unhandledRejection'): logged, and the process goes on.
    backend.child.send('reject')
    await backend.logged(/^\[process\] unhandled rejection, logged and still serving: Error: raised by the test: nobody handles this$/, 'the rejection is logged')
    const next = await request(backend.port, 'GET /api/auth/me HTTP/1.1')
    assert.equal(next.status, 200)
    assert.deepEqual(JSON.parse(next.body), { authenticated: false })
    assert.equal(backend.child.exitCode, null, 'still running')
  } finally {
    await backend.stop()
  }
})

test(
  'on SIGTERM the built entry takes no new connection, answers the request in flight, and exits 0',
  { timeout: 180_000, skip: process.platform === 'win32' ? 'a process cannot handle SIGTERM on Windows' : false },
  async () => {
    const backend = await startBackend()
    let inFlight: Connection | undefined
    try {
      // A request in flight: its headers are in, and the handler is waiting for the rest of
      // its body. "100 Continue" is the server saying it has the headers.
      inFlight = await openConnection(backend.port)
      inFlight.socket.write('POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 12\r\nExpect: 100-continue\r\n\r\n')
      await inFlight.until(/^HTTP\/1\.1 100 Continue\r\n\r\n/, 'the server has the headers')
      inFlight.socket.write('{"half":')

      // process.on('SIGTERM', shutdown), and the storage module's own handler handed over:
      // with that one still in place the process exits here, before the request is answered.
      assert.equal(backend.child.kill('SIGTERM'), true)
      await backend.logged(
        /^\[shutdown\] SIGTERM: no new connections; waiting up to 20000 ms for 1 request\(s\) in flight and 1 open connection\(s\)$/,
        'the shutdown begins and counts the request',
      )
      assert.equal(backend.child.exitCode, null, 'still running: a request is in flight')
      await assert.rejects(openConnection(backend.port), (e: NodeJS.ErrnoException) => e.code === 'ECONNREFUSED')

      inFlight.socket.write('oops')
      await inFlight.until(/\r\n\r\n[^]*-32700/, 'the request in flight is answered')
      await within(inFlight.closed, () => 'the connection was not closed after its answer')
      const answer = inFlight.received().replace(/^HTTP\/1\.1 100 Continue\r\n\r\n/, '')
      assert.match(answer, /^HTTP\/1\.1 400 /, 'a body that is not JSON is answered as before')
      assert.match(answer, /\r\nConnection: close\r\n/i, 'and the connection is not kept')

      assert.deepEqual(await backend.exit(), { code: 0, signal: null })
      await backend.logged(/^\[shutdown\] no request in flight and no connection open after \d+ ms$/, 'the wait ended because the request finished, and no response was cut')
      await backend.logged(/^\[shutdown\] no state change was waiting to be written; exiting$/, 'the last flush is logged as what it did')
    } finally {
      inFlight?.socket.destroy()
      await backend.stop()
    }
  },
)

test('the built entry takes no new connection and exits 1 when an exception reaches the top', { timeout: 180_000 }, async () => {
  const backend = await startBackend()
  try {
    // process.on('uncaughtException'): without it node prints the exception and exits 1 as
    // well, so the exit code alone says nothing; the line is what tells the two apart.
    backend.child.send('throw')
    assert.deepEqual(await backend.exit(), { code: 1, signal: null })
    await backend.logged(
      /^\[process\] uncaught exception, no new connections, flushing state and exiting: Error: raised by the test: nobody catches this$/,
      'the exception is logged by the handler the entry registered',
    )
  } finally {
    await backend.stop()
  }
})

test('the lines that wire the entry are the ones these tests ran (read from source)', () => {
  // This test reads the source; it runs nothing. The three tests above run the entry, and each
  // line below is one they go red without, except where noted: a run with no database cannot
  // reach the pool, a first read that works cannot show the retry around it, and a flush with
  // nothing to write is too quick to show that the server was closed before it.
  const entry = readFileSync(new URL('../../src/http.ts', import.meta.url), 'utf8')
  const boot = entry.slice(entry.indexOf('async function boot(): Promise<void> {'))
  assert.ok(entry.includes('\nconst server = http.createServer(requestListener)\n'), 'the server is given the guarded listener')
  const wired = [
    'const inFlight = trackInFlight(server)',
    "process.on('unhandledRejection', logUnhandledRejection())",
    "process.on('uncaughtException', exitOnUncaughtException({ stopAccepting: () => inFlight.stopAccepting(), flush: flushState, exit: (code) => process.exit(code) }))",
    'handOverShutdown()',
    'const shutdown = createShutdown({ inFlight, flush: flushState, exit: (code) => process.exit(code) })',
    "process.on('SIGTERM', () => void shutdown())",
    'await bootRead(() => initState())',
    'server.listen(PORT, () => {',
  ]
  const at = wired.map((line) => boot.indexOf(`\n  ${line}\n`))
  for (const [i, line] of wired.entries()) assert.ok(at[i] > 0, `boot() no longer has this line: ${line}`)
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'in this order: counted before anything is registered, registered before the state is read, read before the server listens')

  const storage = readFileSync(new URL('../../src/storage.ts', import.meta.url), 'utf8')
  assert.ok(storage.includes('\n  const opened = new Pool(poolOptions(dbUrl))\n'), 'the pool is built with the options that carry its two bounds')
  assert.equal(storage.split('new Pool(').length, 2, 'and in that one place')
})
