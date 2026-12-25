/**
 * SIGTERM lets the requests in flight finish, within a bound, and flushes the state once.
 *
 * The shutdown is driven in isolation: a real server on an ephemeral port on 127.0.0.1, a flush
 * and an exit that only record what happened, and waits shortened from seconds to milliseconds.
 * Where the flush itself is under test it is the real one from storage.ts, writing to a
 * stand-in pool. Nothing here signals this process or leaves this machine.
 */
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { IN_FLIGHT_WAIT_MS, UNUSED_CONNECTION_GRACE_MS, HELD_WORK_WAIT_MS, FINAL_FLUSH_MS, createShutdown, trackInFlight, type InFlight } from './shutdown.js'
import { heldWorkCount, heldWorkSettled, holdWork } from '../lib/held-work.js'
import { flushState, flushStateDurably, saveState, type FlushOutcome } from '../storage.js'
import { watchDelivery } from '../x402-3009/rail.js'

type Served = { server: http.Server; port: number; arrived: () => Promise<void>; sockets: net.Socket[] }

/**
 * A server whose handler is `handle`, counted by trackInFlight, listening on an ephemeral port.
 * It is closed with its connections when the test ends, however the test ends.
 */
async function serve(t: TestContext, handle: http.RequestListener): Promise<Served & { inFlight: InFlight }> {
  let signal: (() => void) | null = null
  let arrival = new Promise<void>((resolve) => (signal = resolve))
  const server = http.createServer((req, res) => {
    signal?.()
    arrival = new Promise<void>((resolve) => (signal = resolve))
    handle(req, res)
  })
  const inFlight = trackInFlight(server)
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  // The server's side of each connection, in the order they were accepted.
  const sockets: net.Socket[] = []
  server.on('connection', (socket) => sockets.push(socket))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { server, port, inFlight, sockets, arrived: () => arrival }
}

/**
 * The same, with a handler that begins the answer to /begun and leaves the rest of it to the
 * test, and answers everything else at once. `timesClosed` is how often the idle connections
 * have been closed.
 */
async function serveBegun(t: TestContext): Promise<Served & { inFlight: InFlight; begun: http.ServerResponse[]; timesClosed: () => number }> {
  const begun: http.ServerResponse[] = []
  const served = await serve(t, (req, res) => {
    if (req.url !== '/begun') return void res.end(`answered ${req.url}`)
    begun.push(res)
    res.setHeader('Content-Length', 'one, two, three'.length)
    res.write('one, ')
  })
  let times = 0
  const closeIdleConnections = served.server.closeIdleConnections.bind(served.server)
  served.server.closeIdleConnections = () => {
    times += 1
    closeIdleConnections()
  }
  return { ...served, begun, timesClosed: () => times }
}

type Reply = { status: number; body: string; connection?: string }

function get(port: number, path = '/', agent = new http.Agent({ keepAlive: true })): { done: Promise<Reply>; request: http.ClientRequest } {
  let request!: http.ClientRequest
  const done = new Promise<Reply>((resolve, reject) => {
    request = http.get({ host: '127.0.0.1', port, path, agent }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => {
        body += chunk
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body, connection: res.headers.connection }))
    })
    request.on('error', reject)
  })
  return { done, request }
}

/** A connection of our own, so a test decides byte by byte what the server has been sent. */
async function rawConnection(t: TestContext, port: number): Promise<{ socket: net.Socket; received: () => string; closed: Promise<void> }> {
  const socket = net.connect({ host: '127.0.0.1', port })
  t.after(() => socket.destroy())
  let text = ''
  socket.setEncoding('utf8')
  socket.on('data', (chunk: string) => {
    text += chunk
  })
  socket.on('error', () => {})
  const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()))
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve)
    socket.once('error', reject)
  })
  return { socket, received: () => text, closed }
}

/** How long a test waits for something that should come at once, before it fails and says what did not come. */
const STEP_WAIT_MS = 10_000

/** Wait until `ready` holds, checking every few milliseconds. */
async function until(ready: () => boolean, what: string): Promise<void> {
  const started = Date.now()
  while (!ready()) {
    if (Date.now() - started > STEP_WAIT_MS) throw new Error(`timed out waiting until ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Stop this process for `ms`. No callback runs and no socket is read in the meantime, while the
 * operating system goes on delivering what was written before, so afterwards those bytes have
 * arrived and have not been read.
 */
const block = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** `count` requests as the bytes of one write: the client sends them all before the first is answered. */
const requests = (count: number): string => Array.from({ length: count }, (_, i) => `GET /${i} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`).join('')

/** The whole answers in `text`, in the order they came: the Connection header, if there was one, and the body. */
function answersIn(text: string): { connection: string | undefined; body: string }[] {
  const found: { connection: string | undefined; body: string }[] = []
  for (let at = 0; ; ) {
    const end = text.indexOf('\r\n\r\n', at)
    if (end < 0) return found
    const head = text.slice(at, end)
    const length = Number(/\r\ncontent-length: (\d+)/i.exec(head)?.[1] ?? 0)
    if (text.length < end + 4 + length) return found
    found.push({ connection: /\r\nconnection: ([^\r]+)/i.exec(head)?.[1], body: text.slice(end + 4, end + 4 + length) })
    at = end + 4 + length
  }
}

function recorder() {
  const events: string[] = []
  const lines: string[] = []
  return {
    events,
    lines,
    flush: async (): Promise<FlushOutcome> => {
      events.push('flush')
      return { ok: true, written: true }
    },
    exit: (code: number) => {
      events.push(`exit ${code}`)
    },
    log: (line: string) => {
      lines.push(line)
    },
  }
}

/** The line after the wait when nothing is open any more and no response was cut. */
const NOTHING_OPEN = /^\[shutdown\] no request in flight and no connection open after \d+ ms$/

/** A tracker with nothing to wait for, where only the later steps are under test. */
const nothingOpen: InFlight = { count: () => 0, connections: () => 0, quiet: () => Promise.resolve(), stopAccepting: () => {}, closeUnused: () => 0, cutShort: () => 0 }
const nothingHeld = { count: () => 0, settled: () => Promise.resolve() }

/** A pool whose one statement fails, as a database that dropped the connection does. */
const failingPool = (reason: string) => async () => ({
  query: async () => {
    throw new Error(reason)
  },
})
/** A pool that takes the write. */
const workingPool = (written: string[]) => async () => ({
  query: async (_statement: unknown, params: unknown[]) => {
    written.push(String(params[1]))
    return { rowCount: 1 }
  },
})

test('a slow request in flight finishes before the exit, and the state is flushed once after it', async (t) => {
  const r = recorder()
  const { port, inFlight, arrived } = await serve(t, (_req, res) => {
    // 'finish': the whole response was handed to the operating system, which is what an exit
    // must not come before.
    res.on('finish', () => r.events.push('response finished'))
    setTimeout(() => res.end('done'), 150)
  })
  const first = arrived()
  const slow = get(port)
  await first
  assert.equal(inFlight.count(), 1)

  // The moment a connection that sent nothing is given (20 ms here) ends while this request is
  // still being answered. Its connection has sent a request, so it is not closed with those.
  const shutdown = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, inFlightWaitMs: 2_000, unusedGraceMs: 20, flushMs: 1_000 })
  const running = shutdown()
  assert.equal(shutdown(), running, 'a second SIGTERM joins the shutdown already running')
  assert.deepEqual(r.events, [], 'nothing is flushed while the request is still being answered')

  // No new connection is accepted once the shutdown has begun.
  await assert.rejects(get(port).done, (e: NodeJS.ErrnoException) => e.code === 'ECONNREFUSED')

  const reply = await slow.done
  assert.deepEqual(reply, { status: 200, body: 'done', connection: 'close' }, 'answered in full, and told not to keep the connection')

  await running
  assert.deepEqual(r.events, ['response finished', 'flush', 'exit 0'], 'the flush waits for the request, and runs once')
  assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 2000 ms for 1 request(s) in flight and 1 open connection(s)')
  assert.match(r.lines[1], NOTHING_OPEN)
  assert.equal(r.lines[2], '[shutdown] state flushed; exiting')
  assert.equal(inFlight.count(), 0)
  assert.equal(inFlight.connections(), 0)
})

test('a request whose headers are half sent when the shutdown starts is waited for and answered', async (t) => {
  const r = recorder()
  const { port, inFlight } = await serve(t, (_req, res) => {
    res.on('finish', () => r.events.push('response finished'))
    res.end('late but whole')
  })
  const client = await rawConnection(t, port)
  client.socket.write('GET /late HTTP/1.1\r\nHost: 127.0.0.1\r\n')
  await until(() => inFlight.connections() === 1, 'the server has read the first bytes')
  assert.equal(inFlight.count(), 0, 'node:http has not announced a request yet: the headers are not complete')

  // The moment a connection that sent nothing is given is over long before the rest of this
  // request arrives. A connection that has sent part of a request is not one of those.
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, unusedGraceMs: 20, flushMs: 1_000 })()
  await sleep(60)
  assert.deepEqual(r.events, [], 'neither flushed nor exited while the request is still arriving')
  assert.equal(inFlight.connections(), 1, 'and its connection is still open')
  assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 5000 ms for 0 request(s) in flight and 1 open connection(s)')

  client.socket.write('\r\n')
  await soon(client.closed, 'the connection to be closed')
  assert.match(client.received(), /^HTTP\/1\.1 200 OK\r\n/)
  assert.match(client.received(), /\r\nConnection: close\r\n/i)
  assert.match(client.received(), /late but whole$/)

  await running
  assert.deepEqual(r.events, ['response finished', 'flush', 'exit 0'])
  assert.match(r.lines[1], NOTHING_OPEN)
})

test('a connection between two requests is closed right away, and one that sends nothing is closed after a short moment', async (t) => {
  const r = recorder()
  const { port, inFlight, sockets } = await serve(t, (_req, res) => res.end('ok'))
  const agent = new http.Agent({ keepAlive: true })
  assert.equal((await get(port, '/', agent).done).status, 200)
  const silent = await rawConnection(t, port)
  await until(() => sockets.length === 2 && inFlight.count() === 0, 'both connections are accepted and the response has closed')
  assert.equal(inFlight.connections(), 2)
  const closed: string[] = []
  sockets[0].once('close', () => closed.push(`between two requests, after ${r.lines.length} line(s)`))
  sockets[1].once('close', () => closed.push(`sent nothing, after ${r.lines.length} line(s)`))

  const started = Date.now()
  await createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 10_000, unusedGraceMs: 150, flushMs: 1_000 })()
  const took = Date.now() - started
  assert.ok(took >= 140, `the connection that had sent nothing was given its moment (${took} ms)`)
  assert.ok(took < 5_000, `and neither connection held the shutdown for its bound (${took} ms)`)
  assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 10000 ms for 0 request(s) in flight and 2 open connection(s)')
  assert.equal(r.lines[1], '[shutdown] closed 1 connection(s) that had sent nothing after 150 ms')
  assert.match(r.lines[2], NOTHING_OPEN)
  assert.deepEqual(r.events, ['flush', 'exit 0'])
  assert.deepEqual(closed, ['between two requests, after 1 line(s)', 'sent nothing, after 2 line(s)'], 'the connection between two requests did not wait for that moment')
  await soon(silent.closed, 'the client to see its connection closed')
  agent.destroy()
})

test('a request that arrives just after the shutdown starts, on a connection opened before it, is answered', async (t) => {
  const r = recorder()
  const { port, inFlight, sockets } = await serve(t, (_req, res) => {
    res.on('finish', () => r.events.push('response finished'))
    res.end('answered')
  })
  const client = await rawConnection(t, port)
  await until(() => sockets.length === 1, 'the connection is accepted')
  assert.equal(sockets[0].bytesRead, 0)

  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 10_000, unusedGraceMs: 5_000, flushMs: 1_000 })()
  await sleep(30)
  assert.deepEqual(r.events, [], 'the connection has sent nothing yet, and the shutdown gives it a moment')
  client.socket.write('GET /just-in-time HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  await soon(client.closed, 'the connection to be closed')
  assert.match(client.received(), /^HTTP\/1\.1 200 OK\r\n/)
  assert.match(client.received(), /\r\nConnection: close\r\n/i)
  assert.match(client.received(), /answered$/)

  await running
  assert.deepEqual(r.events, ['response finished', 'flush', 'exit 0'])
  assert.equal(r.lines.some((line) => line.includes('had sent nothing')), false, 'no connection was closed as unused')
})

test('a response that had started before the shutdown is finished, and its kept-alive connection is closed after it', async (t) => {
  const r = recorder()
  let finish!: () => void
  const { port, inFlight, sockets } = await serve(t, (_req, res) => {
    // The headers leave now, before the shutdown, so this response cannot be told to close its connection.
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    res.write('first part, ')
    finish = () => res.end('second part')
  })
  const agent = new http.Agent({ keepAlive: true })
  const slow = get(port, '/', agent)
  await new Promise<void>((resolve) => slow.request.once('response', () => resolve()))

  const started = Date.now()
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
  await sleep(40)
  assert.deepEqual(r.events, [], 'the response is still going out')
  finish()
  const reply = await slow.done
  assert.deepEqual(reply, { status: 200, body: 'first part, second part', connection: 'keep-alive' })
  await running
  const took = Date.now() - started
  assert.ok(took < 2_000, `the connection it left open did not hold the shutdown for its bound (${took} ms)`)
  assert.equal(sockets[0].destroyed, true)
  assert.deepEqual(r.events, ['flush', 'exit 0'])
  agent.destroy()
})

test('a response that is still being sent when the shutdown starts arrives whole, and the connection beside it is closed after it', async (t) => {
  const r = recorder()
  // Far more than the buffers of a connection hold, so most of it is still waiting in this
  // process after the handler has ended the response.
  const body = Buffer.alloc(64 * 1024 * 1024, 0x61)
  const sent: { res?: http.ServerResponse } = {}
  const { port, inFlight, sockets } = await serve(t, (req, res) => {
    if (req.url !== '/large') {
      res.end('ok')
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length })
    res.end(body)
    sent.res = res
  })
  // A connection between two requests, beside the one whose answer is going out.
  const agent = new http.Agent({ keepAlive: true })
  assert.equal((await get(port, '/', agent).done).status, 200)

  // A client that asks and does not read yet.
  const client = net.connect({ host: '127.0.0.1', port })
  t.after(() => client.destroy())
  let received = 0
  let start = Buffer.alloc(0)
  client.on('data', (chunk: Buffer) => {
    received += chunk.length
    if (start.length < 4096) start = Buffer.concat([start, chunk])
  })
  client.on('error', () => {})
  const closed = new Promise<void>((resolve) => client.once('close', () => resolve()))
  await new Promise<void>((resolve) => client.once('connect', () => resolve()))
  client.pause()
  client.write('GET /large HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  await until(
    () => sent.res !== undefined && sent.res.writableEnded && !sent.res.writableFinished && sockets.length === 2 && sockets[1].writableLength > 0,
    'the response is ended and most of it is still to be sent',
  )

  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 10_000, flushMs: 1_000 })()
  await sleep(50)
  assert.deepEqual(r.events, [], 'the answer is still going out')
  assert.equal(sockets[1].destroyed, false, 'its connection is not taken for one between two requests')
  assert.equal(sockets[0].destroyed, false, 'and nothing else is closed in the meantime')
  assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 10000 ms for 1 request(s) in flight and 2 open connection(s)')
  await assert.rejects(get(port).done, (e: NodeJS.ErrnoException) => e.code === 'ECONNREFUSED', 'no new connection is accepted all the same')

  client.resume()
  await soon(closed, 'the whole answer')
  const head = start.indexOf('\r\n\r\n') + 4
  assert.ok(head >= 4, 'the answer has a head')
  assert.equal(received - head, body.length, 'the whole body arrived')
  await running
  assert.deepEqual(r.events, ['flush', 'exit 0'])
  assert.equal(sockets[0].destroyed, true, 'the connection between two requests was closed once the answer had been sent')
  assert.equal(sockets[1].destroyed, true)
  agent.destroy()
})

test('a client that leaves without having read its answer does not keep the connection beside it open', async (t) => {
  const r = recorder()
  const sent: { res?: http.ServerResponse } = {}
  const { port, inFlight, sockets } = await serve(t, (req, res) => {
    if (req.url !== '/large') return void res.end('ok')
    res.end(Buffer.alloc(64 * 1024 * 1024, 0x61))
    sent.res = res
  })
  const agent = new http.Agent({ keepAlive: true })
  assert.equal((await soon(get(port, '/', agent).done, 'the answer')).status, 200)
  const client = await rawConnection(t, port)
  client.socket.pause()
  client.socket.write('GET /large HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  await until(() => sent.res !== undefined && sockets[1].writableLength > 0, 'the response is ended and most of it is still to be sent')

  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
  await sleep(30)
  assert.equal(sockets[0].destroyed, false, 'nothing is closed while that response is being sent')
  client.socket.destroy()
  await soon(running, 'the shutdown')
  assert.equal(sockets[0].destroyed, true, 'the connection between two requests is closed when the other one is gone')
  // Node 24.21 says that this response was not finished. On 22.14, 23.11 and 24.15 it closes
  // saying that it was, so there the line has no count: it is a lower bound.
  assert.match(r.lines[1], /^\[shutdown\] no request in flight and no connection open after \d+ ms(?:; 1 response\(s\) closed before they were sent in full)?$/)
  agent.destroy()
})

test('the wait for requests in flight is bounded: one that never finishes does not hold the exit past it', async (t) => {
  const { port, inFlight, arrived } = await serve(t, () => {
    // Never answered.
  })
  const r = recorder()
  const first = arrived()
  const stuck = get(port)
  stuck.done.catch(() => {})
  await first
  const started = Date.now()
  await createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 100, flushMs: 1_000 })()
  const took = Date.now() - started
  assert.ok(took >= 95, `waited out the bound (${took} ms)`)
  assert.ok(took < 1_000, `and not much more (${took} ms)`)
  assert.deepEqual(r.events, ['flush', 'exit 0'], 'the state is still flushed, once')
  assert.equal(r.lines[1], '[shutdown] 1 request(s) and 1 connection(s) still open after 100 ms; no longer waiting for them')
  stuck.request.destroy()
})

/** The ways a client can end its connection while its requests are still being answered. */
const WAYS_TO_LEAVE: { how: string; firstByte?: true; leave: (socket: net.Socket) => void }[] = [
  { how: 'ended its side of the connection', leave: (socket) => socket.end() },
  { how: 'closed the connection', leave: (socket) => socket.destroy() },
  { how: 'reset the connection', leave: (socket) => socket.resetAndDestroy() },
  { how: 'left after the first byte of the first answer', firstByte: true, leave: (socket) => socket.destroy() },
]

/**
 * A handler slower than its client. The first response of a connection is begun and never ended,
 * so the others wait for their turn behind it, some of them ended already and some not.
 */
function answersSlowly(open: http.ServerResponse[]): http.RequestListener {
  return (req, res) => {
    open.push(res)
    if (req.url === '/0') res.write('first bytes')
    else if (Number(req.url?.slice(1)) % 2 === 1) res.end('ended, and waiting for its turn')
  }
}

// Requests that arrive on one connection before the first is answered are answered one after
// another, and a response that is not first has no socket until its turn comes. On node 22.14,
// 23.11 and 24.15 such a response never closes when the connection ends, so a tracker that lets
// go of a response only when the response closes keeps it, and this test and the next one fail
// there. Node 24.21 closes the waiting responses itself, so on it both pass either way: the
// versions before it are the ones these two are for.
test('a connection that ends takes every response still open on it along, also those waiting for their turn', async (t) => {
  for (const count of [3, 50]) {
    for (const { how, firstByte, leave } of WAYS_TO_LEAVE) {
      const open: http.ServerResponse[] = []
      const { port, inFlight } = await serve(t, answersSlowly(open))
      const client = await rawConnection(t, port)
      client.socket.write(requests(count))
      await until(() => inFlight.count() === count, `all ${count} requests are counted`)
      assert.equal(inFlight.connections(), 1)
      if (firstByte) await until(() => client.received().length > 0, 'the first answer has begun')

      leave(client.socket)
      await until(() => inFlight.count() === 0 && inFlight.connections() === 0, `nothing is counted once the client ${how} with ${count} requests open`)

      // The handlers finish after their client has gone, as slow ones do. Nothing comes back.
      for (const res of open) if (!res.writableEnded) res.end('too late')
      await sleep(10)
      assert.equal(inFlight.count(), 0)
      assert.equal(inFlight.connections(), 0)
      assert.equal(inFlight.cutShort(), 0, 'responses are only counted as cut short from the shutdown on')
    }
  }
})

test('after many connections have ended in a burst a shutdown has nothing to wait for, and still closes an idle connection', async (t) => {
  const r = recorder()
  const slow = answersSlowly([])
  const { port, inFlight, sockets } = await serve(t, (req, res) => (req.url === '/quick' ? void res.end('ok') : slow(req, res)))
  const clients = await Promise.all(Array.from({ length: 40 }, () => rawConnection(t, port)))
  for (const client of clients) client.socket.write(requests(25))
  await until(() => inFlight.count() === 40 * 25, 'every request is counted')
  assert.equal(inFlight.connections(), 40)
  clients.forEach((client, i) => WAYS_TO_LEAVE[i % WAYS_TO_LEAVE.length].leave(client.socket))
  await until(() => inFlight.count() === 0 && inFlight.connections() === 0, 'nothing is counted once they have all left')

  // A connection opened after that, kept alive and between two requests when the shutdown starts.
  const agent = new http.Agent({ keepAlive: true })
  assert.equal((await soon(get(port, '/quick', agent).done, 'the answer')).status, 200)
  await until(() => inFlight.count() === 0, 'its response has closed')
  await soon(createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })(), 'the shutdown')
  assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 5000 ms for 0 request(s) in flight and 1 open connection(s)')
  assert.match(r.lines[1], NOTHING_OPEN)
  assert.deepEqual(r.events, ['flush', 'exit 0'])
  assert.equal(sockets.length, 41)
  assert.equal(sockets[40].destroyed, true, 'the connection between two requests was closed')
  agent.destroy()
})

test('a client that sends several requests at once and stays gets every answer, in order', async (t) => {
  for (const count of [3, 50]) {
    const open: http.ServerResponse[] = []
    const { port, inFlight } = await serve(t, (_req, res) => {
      open.push(res)
    })
    const client = await rawConnection(t, port)
    client.socket.write(requests(count))
    await until(() => inFlight.count() === count, `all ${count} requests are counted`)
    // Ended from the last to the first: each one waits until those before it have been sent.
    for (let i = count - 1; i >= 0; i--) open[i].end(`answer ${i}`)
    await until(() => answersIn(client.received()).length === count, `all ${count} answers have arrived`)
    assert.deepEqual(answersIn(client.received()).map((a) => a.body), Array.from({ length: count }, (_, i) => `answer ${i}`))
    await until(() => inFlight.count() === 0, 'every response has closed')
    assert.equal(inFlight.connections(), 1, 'the connection is still there, between two requests')
  }
})

test('a request on a connection that was open before the tracker was attached is counted, and let go of with its connection', async (t) => {
  const open: http.ServerResponse[] = []
  const server = http.createServer(answersSlowly(open))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const accepted = new Promise<net.Socket>((resolve) => server.once('connection', resolve))
  const client = await rawConnection(t, (server.address() as AddressInfo).port)
  await soon(accepted, 'the connection to be accepted')
  const inFlight = trackInFlight(server)
  assert.equal(inFlight.connections(), 0, 'no one told the tracker about this connection')

  client.socket.write(requests(3))
  await until(() => open.length === 3, 'the requests have arrived')
  assert.equal(inFlight.count(), 3)
  assert.equal(inFlight.connections(), 1)
  inFlight.stopAccepting()
  client.socket.destroy()
  await until(() => inFlight.count() === 0 && inFlight.connections() === 0, 'nothing is counted once the client has left')
  // The tracker came to this connection after its first response did, so here that response
  // closes first and its connection second. Each of the three is counted once all the same.
  assert.equal(inFlight.cutShort(), 3)
})

test('requests that share a connection when the shutdown starts are all answered, in order, and then the connection is closed', async (t) => {
  // Three requests, the first of them slow, and the order in which their handlers finish. The
  // last answer closes the connection when its headers are written while it is the only one left.
  // When they were written before that, the connection is closed once it is between two requests.
  const cases: { finish: number[]; last: string | undefined }[] = [
    { finish: [0, 1, 2], last: 'close' },
    { finish: [1, 0, 2], last: 'close' },
    { finish: [1, 2, 0], last: 'keep-alive' },
    { finish: [2, 0, 1], last: 'keep-alive' },
  ]
  for (const { finish, last } of cases) {
    const what = `finished in the order ${finish.join(', ')}`
    const r = recorder()
    const open: http.ServerResponse[] = []
    const { port, inFlight } = await serve(t, (_req, res) => {
      open.push(res)
    })
    const client = await rawConnection(t, port)
    client.socket.write(requests(3))
    await until(() => inFlight.count() === 3, 'all three requests are counted')

    const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
    for (const i of finish) {
      // Long enough for what the step before it started to be over, the idle close included.
      await sleep(20)
      open[i].end(`answer ${i}`)
    }
    await soon(client.closed, 'the connection to be closed')
    await soon(running, 'the shutdown')
    const answers = answersIn(client.received())
    assert.deepEqual(answers.map((a) => a.body), ['answer 0', 'answer 1', 'answer 2'], what)
    assert.deepEqual(answers.map((a) => a.connection), ['keep-alive', 'keep-alive', last], what)
    assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 5000 ms for 3 request(s) in flight and 1 open connection(s)')
    assert.match(r.lines[1], NOTHING_OPEN, what)
    assert.deepEqual(r.events, ['flush', 'exit 0'], what)
  }
})

test('a response told to close its connection is told so no longer once another request arrives behind it', async (t) => {
  const r = recorder()
  const open: http.ServerResponse[] = []
  const { port, inFlight } = await serve(t, (_req, res) => {
    open.push(res)
  })
  const client = await rawConnection(t, port)
  client.socket.write(requests(1))
  await until(() => open.length === 1, 'the first request has arrived')
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
  assert.equal(String(open[0].getHeader('Connection')), 'close', 'alone on its connection, so it closes it')

  client.socket.write('GET /behind-it HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  await until(() => open.length === 2, 'the second request has arrived')
  assert.equal(open[0].hasHeader('Connection'), false, 'no longer the last one')
  assert.equal(open[1].hasHeader('Connection'), false, 'and not alone either')
  open[0].end('the first')
  await until(() => inFlight.count() === 1, 'the first response has closed')
  assert.equal(String(open[1].getHeader('Connection')), 'close', 'now this one is')
  open[1].end('the second')

  await soon(client.closed, 'the connection to be closed')
  await soon(running, 'the shutdown')
  assert.deepEqual(answersIn(client.received()), [
    { connection: undefined, body: 'the first' },
    { connection: 'close', body: 'the second' },
  ])
  assert.match(r.lines[1], NOTHING_OPEN)
})

test('a Connection header a handler set itself stays as it set it', async (t) => {
  // Set before the shutdown starts or after it, and saying "close" as the tracker's own does.
  for (const when of ['before', 'after'] as const) {
    const r = recorder()
    const open: http.ServerResponse[] = []
    const { port, inFlight } = await serve(t, (_req, res) => {
      open.push(res)
    })
    const client = await rawConnection(t, port)
    client.socket.write(requests(1))
    await until(() => open.length === 1, 'the first request has arrived')
    if (when === 'before') open[0].setHeader('Connection', 'close')
    const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
    if (when === 'after') open[0].setHeader('Connection', 'close')
    client.socket.write('GET /behind-it HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
    await until(() => open.length === 2, 'the second request has arrived')
    open[0].end('the only answer')
    await soon(client.closed, 'the connection to be closed')
    await soon(running, 'the shutdown')
    assert.deepEqual(answersIn(client.received()), [{ connection: 'close', body: 'the only answer' }], `set ${when} the shutdown started`)
    // What its handler asked for leaves the second request without an answer, and the line says so.
    assert.match(r.lines[1], /^\[shutdown\] no request in flight and no connection open after \d+ ms; 1 response\(s\) closed before they were sent in full$/)
  }

  // A handler that asks to keep the connection gets that too, and the connection it leaves
  // between two requests is closed all the same.
  const r = recorder()
  const open: http.ServerResponse[] = []
  const { port, inFlight } = await serve(t, (_req, res) => {
    res.setHeader('Connection', 'keep-alive')
    open.push(res)
  })
  const client = await rawConnection(t, port)
  client.socket.write(requests(1))
  await until(() => open.length === 1, 'the request has arrived')
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
  await sleep(20)
  open[0].end('kept')
  await soon(client.closed, 'the connection to be closed')
  await soon(running, 'the shutdown')
  assert.deepEqual(answersIn(client.received()), [{ connection: 'keep-alive', body: 'kept' }])
  assert.match(r.lines[1], NOTHING_OPEN)
})

test('a client that leaves during the shutdown ends the wait for its requests, and the line after the wait counts what it did not get', async (t) => {
  for (const count of [1, 3]) {
    const r = recorder()
    const { port, inFlight } = await serve(t, (req, res) => {
      if (req.url === '/0') {
        // The first answer has begun when its client leaves. What its response starts when it
        // closes is waited for like the work of any other response.
        watchDelivery(res, async (delivered) => {
          r.events.push(`delivery ${delivered ? 'made' : 'missed'}, record started`)
          await sleep(50)
          r.events.push('record written')
        })
        res.write('the first half')
      }
    })
    const client = await rawConnection(t, port)
    client.socket.write(requests(count))
    await until(() => inFlight.count() === count && client.received().includes('the first half'), 'the first answer has begun')

    const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, inFlightWaitMs: 5_000, heldWorkWaitMs: 2_000, flushMs: 1_000 })()
    await sleep(20)
    assert.deepEqual(r.events, [], 'the requests are still being answered')
    client.socket.destroy()
    await soon(running, 'the shutdown')
    assert.equal(r.lines[0], `[shutdown] SIGTERM: no new connections; waiting up to 5000 ms for ${count} request(s) in flight and 1 open connection(s)`)
    // This line and not the one that gives up: the wait ended because the client left.
    assert.equal(
      r.lines[1].replace(/after \d+ ms/, 'after N ms'),
      `[shutdown] no request in flight and no connection open after N ms; ${count} response(s) closed before they were sent in full`,
    )
    assert.deepEqual(r.events, ['delivery missed, record started', 'record written', 'flush', 'exit 0'])
    assert.equal(heldWorkCount(), 0)
  }
})

test('a request that has arrived on a kept-alive connection when the shutdown starts, and has not been read yet, is answered', async (t) => {
  // The client writes a request, this process stands still while the bytes arrive, and the
  // shutdown starts in that same turn of the event loop. The part of the turn it starts in
  // decides how soon the sockets are read again, so it is started from each of them. A signal
  // is handled where the callback of a socket runs: at the end of the part that reads them.
  const places: { from: string; run: (socket: net.Socket, start: () => void) => void }[] = [
    {
      from: 'the callback of a socket',
      run: (socket, start) => {
        socket.once('data', start)
        socket.write('GET /first HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
      },
    },
    { from: 'a timer', run: (_socket, start) => void setTimeout(start, 1) },
    { from: 'a setImmediate callback', run: (_socket, start) => void setImmediate(start) },
  ]
  for (const { from, run } of places) {
    const r = recorder()
    const { port, inFlight } = await serve(t, (req, res) => void res.end(`answered ${req.url}`))
    const client = await rawConnection(t, port)
    client.socket.write('GET /warm HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
    await until(() => answersIn(client.received()).length === 1 && inFlight.count() === 0, 'the connection is between two requests')

    const running: Promise<void>[] = []
    run(client.socket, () => {
      client.socket.write('GET /arrived HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
      block(100)
      running.push(createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })())
    })
    await until(() => running.length === 1, `the shutdown has started from ${from}`)
    await soon(client.closed, 'the connection to be closed')
    await soon(running[0], 'the shutdown')
    assert.deepEqual(answersIn(client.received()).at(-1), { connection: 'close', body: 'answered /arrived' }, `started from ${from}`)
    assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 5000 ms for 0 request(s) in flight and 1 open connection(s)')
    assert.match(r.lines[1], NOTHING_OPEN)
    assert.deepEqual(r.events, ['flush', 'exit 0'])
  }
})

test('a request that has arrived behind an answer, and has not been read yet when that answer is finished during the shutdown, is answered', async (t) => {
  // The answer had begun before the shutdown, so nothing in it says that the connection will
  // close. The idle connections are closed once more when it is finished, and that waits for the
  // sockets to be read again, like the first time.
  const r = recorder()
  const { port, inFlight, begun, timesClosed } = await serveBegun(t)
  const client = await rawConnection(t, port)
  client.socket.write('GET /begun HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  await until(() => client.received().endsWith('one, '), 'the answer has begun')
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
  await until(() => timesClosed() === 1, 'the idle connections have been closed for the first time')

  // The answer is finished from the callback of a socket, which is where the sockets are read
  // latest after it. The next request has arrived by then: this process stood still meanwhile.
  client.socket.once('data', () => {
    client.socket.write('GET /arrived HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
    block(100)
    begun[0].end('three')
  })
  begun[0].write('two, ')
  await soon(client.closed, 'the connection to be closed')
  await soon(running, 'the shutdown')
  assert.deepEqual(answersIn(client.received()), [
    { connection: 'keep-alive', body: 'one, two, three' },
    { connection: 'close', body: 'answered /arrived' },
  ])
  assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 5000 ms for 1 request(s) in flight and 1 open connection(s)')
  assert.match(r.lines[1], NOTHING_OPEN)
  assert.deepEqual(r.events, ['flush', 'exit 0'])
})

test('two answers finished one turn apart during the shutdown: a request that has arrived behind the second, and has not been read yet, is answered too', async (t) => {
  // The first answer asks for the idle connections to be closed, and the second connection is
  // idle by the time that would happen. It is given the same time as the first one was.
  const r = recorder()
  const { port, inFlight, begun, timesClosed } = await serveBegun(t)
  const first = await rawConnection(t, port)
  const second = await rawConnection(t, port)
  for (const client of [first, second]) {
    client.socket.write('GET /begun HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
    await until(() => client.received().endsWith('one, '), 'the answer has begun')
  }
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
  await until(() => timesClosed() === 1, 'the idle connections have been closed for the first time')

  // What the first callback writes to the second client has arrived when it returns, so the
  // second callback runs in the next turn, where the sockets are read.
  first.socket.once('data', () => {
    begun[0].end('three')
    begun[1].write('two, ')
    block(100)
  })
  second.socket.once('data', () => {
    second.socket.write('GET /arrived HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
    block(100)
    begun[1].end('three')
  })
  begun[0].write('two, ')
  await soon(Promise.all([first.closed, second.closed]), 'both connections to be closed')
  await soon(running, 'the shutdown')
  assert.deepEqual(answersIn(first.received()), [{ connection: 'keep-alive', body: 'one, two, three' }])
  assert.deepEqual(answersIn(second.received()), [
    { connection: 'keep-alive', body: 'one, two, three' },
    { connection: 'close', body: 'answered /arrived' },
  ])
  assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 5000 ms for 2 request(s) in flight and 2 open connection(s)')
  assert.match(r.lines[1], NOTHING_OPEN)
  assert.deepEqual(r.events, ['flush', 'exit 0'])
})

test('a request that has arrived when the connection beside it ends during the shutdown, and has not been read yet, is answered', async (t) => {
  // An answer its client does not read keeps the idle connections open (the test further up).
  // They are closed when that client is gone, and here too once the sockets have been read again.
  const r = recorder()
  const sent: { res?: http.ServerResponse } = {}
  const { port, inFlight, sockets } = await serve(t, (req, res) => {
    if (req.url !== '/large') return void res.end(`answered ${req.url}`)
    res.end(Buffer.alloc(64 * 1024 * 1024, 0x61))
    sent.res = res
  })
  const kept = await rawConnection(t, port)
  kept.socket.write('GET /warm HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  await until(() => answersIn(kept.received()).length === 1 && inFlight.count() === 0, 'the connection is between two requests')
  const leaving = await rawConnection(t, port)
  leaving.socket.pause()
  leaving.socket.write('GET /large HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  await until(() => sent.res !== undefined && sockets[1].writableLength > 0, 'the response is ended and most of it is still to be sent')
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
  await sleep(30)
  assert.equal(sockets[0].destroyed, false, 'nothing is closed while that response is being sent')

  // What follows runs in a setImmediate callback. The end of a connection is announced right
  // after those, and the sockets are read only in the next turn.
  await new Promise<void>((resolve) => setImmediate(resolve))
  kept.socket.write('GET /arrived HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  block(100)
  sockets[1].destroy()
  await soon(kept.closed, 'the connection to be closed')
  await soon(running, 'the shutdown')
  assert.deepEqual(answersIn(kept.received()).at(-1), { connection: 'close', body: 'answered /arrived' })
  assert.deepEqual(r.events, ['flush', 'exit 0'])
})

test('a connection whose answer was complete before its request had arrived in full is closed once the rest of it has arrived', async (t) => {
  // A refusal needs no body, so it can be sent while the body is still on its way. No response is
  // open then, and the connection is idle for node:http only when the body is in.
  const r = recorder()
  const { port, inFlight } = await serve(t, (_req, res) => void res.end('refused'))
  const client = await rawConnection(t, port)
  client.socket.write('POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 10\r\n\r\nfirst')
  await until(() => client.received().endsWith('refused') && inFlight.count() === 0, 'the answer is complete')
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, flushMs: 1_000 })()
  await sleep(50)
  assert.equal(inFlight.connections(), 1, 'the connection stays open for the rest of the request')
  client.socket.write('after')
  await soon(client.closed, 'the connection to be closed')
  await soon(running, 'the shutdown')
  assert.equal(r.lines[0], '[shutdown] SIGTERM: no new connections; waiting up to 5000 ms for 0 request(s) in flight and 1 open connection(s)')
  assert.match(r.lines[1], NOTHING_OPEN)
  assert.deepEqual(r.events, ['flush', 'exit 0'])
})

test('asking a second time to stop accepting changes nothing: the idle connections are closed once', async (t) => {
  const { server, port, inFlight, sockets } = await serve(t, (_req, res) => void res.end('ok'))
  const agent = new http.Agent({ keepAlive: true })
  assert.equal((await soon(get(port, '/', agent).done, 'the answer')).status, 200)
  await until(() => inFlight.count() === 0, 'the connection is between two requests')
  let times = 0
  const closeIdleConnections = server.closeIdleConnections.bind(server)
  server.closeIdleConnections = () => {
    times += 1
    closeIdleConnections()
  }
  inFlight.stopAccepting()
  inFlight.stopAccepting()
  assert.equal(server.listening, false, 'the listening socket is closed at once')
  assert.equal(times, 0, 'and the idle connections are not closed in the same turn')
  await until(() => sockets[0].destroyed, 'the idle connection is closed')
  inFlight.stopAccepting()
  await sleep(20)
  assert.equal(times, 1)
  agent.destroy()
})

test('a request that arrives just before the moment of an unused connection is over, and is read only after it, is answered', async (t) => {
  const r = recorder()
  const { port, inFlight, sockets } = await serve(t, (_req, res) => void res.end('answered'))
  const client = await rawConnection(t, port)
  await until(() => sockets.length === 1, 'the connection is accepted')
  // What follows runs in a setImmediate callback. The timers that are due come right after those,
  // and the sockets are read only after the timers.
  await new Promise<void>((resolve) => setImmediate(resolve))
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, held: nothingHeld, inFlightWaitMs: 5_000, unusedGraceMs: 20, flushMs: 1_000 })()
  client.socket.write('GET /just-before HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n')
  // This process stands still until long after the moment, so its timer is the next thing to
  // run, while the request has arrived and has not been read.
  block(150)
  assert.equal(sockets[0].bytesRead, 0)
  await soon(client.closed, 'the connection to be closed')
  await soon(running, 'the shutdown')
  assert.deepEqual(answersIn(client.received()), [{ connection: 'close', body: 'answered' }])
  assert.equal(r.lines.some((line) => line.includes('had sent nothing')), false, 'the connection was not taken for an unused one')
  assert.match(r.lines[1], NOTHING_OPEN)
})

test('work a response starts when it closes is waited for before the flush', async (t) => {
  const r = recorder()
  const { port, inFlight, arrived } = await serve(t, (_req, res) => {
    // The EIP-3009 rail's own watcher: what it is handed runs when the response closes, which
    // is the same event that ends the wait for the request.
    watchDelivery(res, async (delivered) => {
      r.events.push(`delivery ${delivered ? 'made' : 'missed'}, record started`)
      await sleep(150)
      r.events.push('record written')
    })
    setTimeout(() => res.end('paid answer'), 80)
  })
  const first = arrived()
  const paid = get(port)
  await first
  const running = createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log, inFlightWaitMs: 2_000, heldWorkWaitMs: 2_000, flushMs: 1_000 })()
  assert.equal((await paid.done).body, 'paid answer')
  await running
  assert.deepEqual(r.events, ['delivery made, record started', 'record written', 'flush', 'exit 0'], 'the record is written before the flush and the exit')
  assert.ok(r.lines.includes('[shutdown] waiting up to 2000 ms for 1 piece(s) of work held by finished requests'))
  assert.ok(r.lines.includes('[shutdown] held work finished'))
  assert.equal(heldWorkCount(), 0)

  // A response whose connection was gone before the answer reports at once, and what that
  // starts is held as well.
  let recorded!: () => void
  watchDelivery({ destroyed: true, once: () => {} }, (delivered) => {
    r.events.push(`delivery ${delivered ? 'made' : 'missed'}`)
    return new Promise<void>((resolve) => (recorded = resolve))
  })
  assert.equal(r.events.at(-1), 'delivery missed')
  assert.equal(heldWorkCount(), 1)
  recorded()
  await heldWorkSettled()
  assert.equal(heldWorkCount(), 0)
})

test('held work is counted until it settles, a failure is logged once, and work handed over while waiting is waited for too', async () => {
  assert.equal(heldWorkCount(), 0)
  await heldWorkSettled()

  let finishFirst!: () => void
  let failSecond!: (e: Error) => void
  const lines: string[] = []
  holdWork(new Promise<void>((resolve) => (finishFirst = resolve)))
  assert.equal(heldWorkCount(), 1)
  let settled = false
  const waiting = heldWorkSettled().then(() => {
    settled = true
  })
  holdWork(new Promise<void>((_, reject) => (failSecond = reject)), (line) => lines.push(line))
  finishFirst()
  await sleep(10)
  assert.equal(settled, false, 'the second piece is still running')
  assert.equal(heldWorkCount(), 1)
  failSecond(new Error('the row could not be written'))
  await waiting
  assert.equal(heldWorkCount(), 0)
  assert.deepEqual(lines, ['[held-work] work started by a finished request failed: Error: the row could not be written'])

  // Work handed over in the very turn the last piece settles: the wait has been told that
  // nothing is left, and looks again before it ends.
  let finishThird!: () => void
  let finishFourth!: () => void
  const third = new Promise<void>((resolve) => (finishThird = resolve))
  holdWork(third)
  let ended = false
  const all = heldWorkSettled().then(() => {
    ended = true
  })
  void third.then(() => holdWork(new Promise<void>((resolve) => (finishFourth = resolve))))
  finishThird()
  await sleep(10)
  assert.equal(ended, false, 'the piece handed over last is still running')
  assert.equal(heldWorkCount(), 1)
  finishFourth()
  await all
  assert.equal(heldWorkCount(), 0)
})

test('held work that does not finish is given up on at its own bound, the state is still flushed, and the work gets one more look', async () => {
  const r = recorder()
  const never = { count: () => 2, settled: () => new Promise<void>(() => {}) }
  const started = Date.now()
  await createShutdown({ inFlight: nothingOpen, held: never, flush: r.flush, exit: r.exit, log: r.log, heldWorkWaitMs: 80, flushMs: 1_000 })()
  const took = Date.now() - started
  assert.ok(took >= 150 && took < 5_000, `gave the held work its bound before the flush and again after it, and no more (${took} ms)`)
  const bothLines = ['[shutdown] waiting up to 80 ms for 2 piece(s) of work held by finished requests', '[shutdown] 2 piece(s) of held work still running after 80 ms; no longer waiting for them']
  assert.deepEqual(r.lines.slice(2), [...bothLines, '[shutdown] state flushed', ...bothLines])
  assert.deepEqual(r.events, ['flush', 'exit 0'])
})

test('work that starts while the state is being flushed, because a response closed late, is waited for before the exit', async (t) => {
  const r = recorder()
  const open: http.ServerResponse[] = []
  const { port, inFlight } = await serve(t, (_req, res) => {
    watchDelivery(res, async (delivered) => {
      r.events.push(`delivery ${delivered ? 'made' : 'missed'}, record started`)
      await sleep(80)
      r.events.push('record written')
    })
    open.push(res)
  })
  const paid = get(port)
  await until(() => open.length === 1, 'the request has arrived')
  const flush = async (): Promise<FlushOutcome> => {
    // The wait for this request is over. It is answered now, and its record starts only now.
    open[0].end('paid answer')
    await until(() => heldWorkCount() === 1, 'the record has been started')
    return r.flush()
  }
  const running = createShutdown({ inFlight, flush, exit: r.exit, log: r.log, inFlightWaitMs: 50, heldWorkWaitMs: 3_000, flushMs: 5_000 })()
  assert.equal((await soon(paid.done, 'the answer')).body, 'paid answer')
  await soon(running, 'the shutdown')
  assert.deepEqual(r.events, ['delivery made, record started', 'flush', 'record written', 'exit 0'])
  assert.deepEqual(r.lines.slice(1), [
    '[shutdown] 1 request(s) and 1 connection(s) still open after 50 ms; no longer waiting for them',
    '[shutdown] state flushed',
    '[shutdown] waiting up to 3000 ms for 1 piece(s) of work held by finished requests',
    '[shutdown] held work finished',
  ])
  assert.equal(heldWorkCount(), 0)
})

test('when all three waits have run to their bound, work that started during the last one is named and the process exits', async () => {
  const r = recorder()
  let pieces = 1
  const started = performance.now()
  const shutdown = createShutdown({
    inFlight: { ...nothingOpen, count: () => 1, connections: () => 1, quiet: () => new Promise<void>(() => {}) },
    held: { count: () => pieces, settled: () => new Promise<void>(() => {}) },
    flush: () => {
      pieces = 3
      // A little time that is in none of the three bounds, so that nothing of them is left.
      block(30)
      return new Promise<FlushOutcome>(() => {})
    },
    exit: r.exit,
    log: r.log,
    inFlightWaitMs: 60,
    heldWorkWaitMs: 80,
    flushMs: 70,
  })
  await soon(shutdown(), 'the shutdown')
  const took = performance.now() - started
  assert.deepEqual(r.events, ['exit 0'])
  // No second wait for held work: its line would stand between the last two.
  assert.deepEqual(r.lines, [
    '[shutdown] SIGTERM: no new connections; waiting up to 60 ms for 1 request(s) in flight and 1 open connection(s)',
    '[shutdown] 1 request(s) and 1 connection(s) still open after 60 ms; no longer waiting for them',
    '[shutdown] waiting up to 80 ms for 1 piece(s) of work held by finished requests',
    '[shutdown] 1 piece(s) of held work still running after 80 ms; no longer waiting for them',
    '[shutdown] the state flush did not finish within 70 ms',
    '[shutdown] 3 piece(s) of held work still running; exiting without them',
  ])
  assert.ok(took < 60 + 80 + 70 + 30 + 2_000, `the three bounds and the time that is in none of them, and no more (${Math.round(took)} ms)`)
})

test('the last look at held work takes no more than the three bounds together have left, also when the clock is put back meanwhile', async (t) => {
  // The work outlasts its own wait, which is longer than what the flush leaves over: the flush
  // does nothing here, so its 250 ms are all there is for the second wait of up to 500.
  const r = recorder()
  const held = { count: () => 1, settled: () => new Promise<void>(() => {}) }
  const flush = (): Promise<FlushOutcome> => {
    t.mock.method(Date, 'now', () => 0)
    return r.flush()
  }
  await soon(createShutdown({ inFlight: nothingOpen, held, flush, exit: r.exit, log: r.log, inFlightWaitMs: 1, heldWorkWaitMs: 500, flushMs: 250 })(), 'the shutdown')
  assert.deepEqual(r.events, ['flush', 'exit 0'])
  assert.deepEqual(r.lines.slice(2, 5), [
    '[shutdown] waiting up to 500 ms for 1 piece(s) of work held by finished requests',
    '[shutdown] 1 piece(s) of held work still running after 500 ms; no longer waiting for them',
    '[shutdown] state flushed',
  ])
  // On a machine so busy that the 250 ms are gone by then there is no second wait to see.
  const second = /^\[shutdown\] waiting up to (\d+) ms for 1 piece\(s\) of work held by finished requests$/.exec(r.lines[5])
  if (second) {
    // A timer may fire a little early, so a few milliseconds more than the 250 can be left.
    assert.ok(Number(second[1]) <= 260, `${second[1]} ms`)
    assert.equal(r.lines[6], `[shutdown] 1 piece(s) of held work still running after ${second[1]} ms; no longer waiting for them`)
  } else assert.equal(r.lines[5], '[shutdown] 1 piece(s) of held work still running; exiting without them')
})

test('the line about the last flush says what it did, and says exiting only when the exit comes next', async () => {
  const flushes: { flush: () => Promise<FlushOutcome>; did: string; next: string }[] = [
    { flush: async () => ({ ok: true, written: true }), did: 'state flushed', next: 'exiting' },
    { flush: async () => ({ ok: true, written: false }), did: 'no state change was waiting to be written', next: 'exiting' },
    { flush: async () => ({ ok: false, reason: 'disk full' }), did: 'the state flush failed (disk full)', next: 'exiting without it' },
    { flush: () => Promise.reject(new Error('database gone')), did: 'the state flush failed (database gone)', next: 'exiting without it' },
    // One that resolves without saying what it did is not taken for one that wrote the state.
    { flush: async () => undefined as unknown as FlushOutcome, did: 'the state flush failed (it did not say what it did)', next: 'exiting without it' },
    { flush: () => new Promise<FlushOutcome>(() => {}), did: 'the state flush did not finish within 40 ms', next: 'exiting without it' },
  ]
  for (const { flush, did, next } of flushes) {
    for (const late of [0, 2]) {
      const lines: string[] = []
      let begun = false
      const shutdown = createShutdown({
        inFlight: nothingOpen,
        held: { count: () => (begun ? late : 0), settled: () => Promise.resolve() },
        flush: () => {
          begun = true
          return flush()
        },
        exit: (code) => lines.push(`exit ${code}`),
        log: (line) => lines.push(line),
        heldWorkWaitMs: 700,
        flushMs: 40,
      })
      await soon(shutdown(), 'the shutdown')
      const expected =
        late === 0
          ? [`[shutdown] ${did}; ${next}`, 'exit 0']
          : [`[shutdown] ${did}`, '[shutdown] waiting up to 700 ms for 2 piece(s) of work held by finished requests', '[shutdown] held work finished', 'exit 0']
      assert.deepEqual(lines.slice(2), expected)
    }
  }
})

test('the last flush is bounded too, and a flush that fails still ends in the exit', async () => {
  const exits: number[] = []
  const lines: string[] = []
  const started = Date.now()
  await createShutdown({
    inFlight: nothingOpen,
    held: nothingHeld,
    flush: () => new Promise<FlushOutcome>(() => {}),
    exit: (code) => exits.push(code),
    log: (line) => lines.push(line),
    inFlightWaitMs: 1_000,
    flushMs: 80,
  })()
  const took = Date.now() - started
  assert.deepEqual(exits, [0])
  assert.ok(took >= 75 && took < 1_000, `gave the flush its bound and no more (${took} ms)`)
  assert.equal(lines.at(-1), '[shutdown] the state flush did not finish within 80 ms; exiting without it')

  const failed: string[] = []
  await createShutdown({
    inFlight: nothingOpen,
    held: nothingHeld,
    flush: () => Promise.reject(new Error('database gone')),
    exit: (code) => failed.push(`exit ${code}`),
    log: (line) => failed.push(line),
  })()
  assert.deepEqual(failed.slice(-2), ['[shutdown] the state flush failed (database gone); exiting without it', 'exit 0'])

  // A step that throws does not leave the process running: the shutdown still ends in the exit.
  const broken: string[] = []
  await createShutdown({
    inFlight: { ...nothingOpen, count: () => { throw new Error('tracker gone') } },
    held: nothingHeld,
    flush: async () => ({ ok: true, written: false }),
    exit: (code) => broken.push(`exit ${code}`),
    log: (line) => broken.push(line),
  })()
  assert.deepEqual(broken, ['[shutdown] a step failed (tracker gone); exiting', 'exit 0'])
})

test('closing the server or the connections that sent nothing may fail, and the state is still flushed', async () => {
  const events: string[] = []
  let looked!: () => void
  const lookedAt = new Promise<void>((resolve) => (looked = resolve))
  await createShutdown({
    inFlight: {
      ...nothingOpen,
      stopAccepting: () => {
        throw new Error('server gone')
      },
      // Open until the connections that sent nothing have been looked at.
      quiet: () => lookedAt,
      closeUnused: () => {
        looked()
        throw new Error('socket gone')
      },
    },
    held: nothingHeld,
    flush: async () => {
      events.push('flush')
      return { ok: true, written: true }
    },
    exit: (code) => events.push(`exit ${code}`),
    log: (line) => events.push(line.replace(/after \d+ ms$/, 'after N ms')),
    unusedGraceMs: 20,
  })()
  assert.deepEqual(events, [
    '[shutdown] closing the server failed (server gone); waiting anyway',
    '[shutdown] SIGTERM: no new connections; waiting up to 20000 ms for 0 request(s) in flight and 0 open connection(s)',
    '[shutdown] closing the unused connections failed (socket gone); waiting anyway',
    '[shutdown] no request in flight and no connection open after N ms',
    'flush',
    '[shutdown] state flushed; exiting',
    'exit 0',
  ])
})

test('the last flush is logged as what it did: written, nothing to write, or failed with the reason (the real flush)', async () => {
  const run = async (getPool: () => Promise<unknown>): Promise<string[]> => {
    const lines: string[] = []
    await createShutdown({
      inFlight: nothingOpen,
      held: nothingHeld,
      flush: () => flushState(getPool),
      exit: (code) => lines.push(`exit ${code}`),
      log: (line) => lines.push(line),
    })()
    return lines.slice(-2)
  }
  const written: string[] = []

  // A state change is waiting and the write fails: the log does not say flushed.
  saveState({ marker: 'first' })
  assert.deepEqual(await run(failingPool('connection reset')), ['[shutdown] the state flush failed (connection reset); exiting without it', 'exit 0'])

  // Nothing newer is waiting, and the state in memory is still not in storage: not "nothing to write".
  assert.deepEqual(await run(workingPool(written)), [
    '[shutdown] the state flush failed (the latest write of the state failed and nothing newer was waiting: connection reset); exiting without it',
    'exit 0',
  ])
  assert.deepEqual(written, [], 'a flush with nothing waiting writes nothing')

  // A state change is waiting and the write goes through.
  saveState({ marker: 'second' })
  assert.deepEqual(await run(workingPool(written)), ['[shutdown] state flushed; exiting', 'exit 0'])
  assert.deepEqual(written, ['{"marker":"second"}'])

  // Nothing is waiting and the latest write went through.
  assert.deepEqual(await run(workingPool(written)), ['[shutdown] no state change was waiting to be written; exiting', 'exit 0'])
  assert.equal(written.length, 1)
})

test('flushState says what the flush did and never rejects, and the debounced save is consumed by it', async () => {
  const written: string[] = []
  // Start from a state that is in storage, whatever an earlier test left behind.
  saveState({ n: 0 })
  // A connect that every address of the host refused has an empty message: the code is the reason.
  const refused = Object.assign(new AggregateError([new Error('connect ECONNREFUSED ::1:5432'), new Error('connect ECONNREFUSED 127.0.0.1:5432')]), { code: 'ECONNREFUSED' })
  assert.equal(refused.message, '')
  assert.deepEqual(await flushState(() => Promise.reject(refused)), { ok: false, reason: 'ECONNREFUSED' })
  assert.deepEqual(await flushStateDurably({ n: 0 }, () => Promise.reject(refused)), { ok: false, reason: 'ECONNREFUSED' })
  saveState({ n: 0 })
  assert.deepEqual(await flushState(workingPool(written)), { ok: true, written: true })
  assert.deepEqual(await flushState(workingPool(written)), { ok: true, written: false })
  saveState({ n: 1 })
  saveState({ n: 2 })
  assert.deepEqual(await flushState(workingPool(written)), { ok: true, written: true })
  assert.deepEqual(written, ['{"n":0}', '{"n":2}'], 'the latest snapshot, once')
  saveState({ n: 3 })
  assert.deepEqual(await flushState(failingPool('disk full')), { ok: false, reason: 'disk full' })
  assert.deepEqual(await flushState(async () => { throw new Error('no pool') }), {
    ok: false,
    reason: 'the latest write of the state failed and nothing newer was waiting: disk full',
  })
  saveState({ n: 4 })
  assert.deepEqual(await flushState(workingPool(written)), { ok: true, written: true })
  assert.deepEqual(await flushState(workingPool(written)), { ok: true, written: false }, 'a write that went through clears the earlier failure')
  // A save that money waits on is a write of the state as well: one that fails leaves the same
  // mark for the last flush to read, and one that goes through clears it.
  assert.deepEqual(await flushStateDurably({ n: 5 }, failingPool('pool closed')), { ok: false, reason: 'pool closed' })
  assert.deepEqual(await flushState(workingPool(written)), {
    ok: false,
    reason: 'the latest write of the state failed and nothing newer was waiting: pool closed',
  })
  assert.deepEqual(await flushStateDurably({ n: 6 }, workingPool(written)), { ok: true })
  assert.deepEqual(await flushState(workingPool(written)), { ok: true, written: false })
  // The debounce timer of each saveState above fires after this test and finds nothing waiting.
  await sleep(350)
  assert.deepEqual(written, ['{"n":0}', '{"n":2}', '{"n":4}', '{"n":6}'])
})

test('with nothing in flight the state is flushed and the process exits at once', async (t) => {
  const { inFlight } = await serve(t, (_req, res) => res.end())
  const r = recorder()
  const started = Date.now()
  await createShutdown({ inFlight, flush: r.flush, exit: r.exit, log: r.log })()
  assert.ok(Date.now() - started < 1_000, 'the default waits are bounds, not delays')
  assert.deepEqual(r.events, ['flush', 'exit 0'])
})

test('the three waits together fit inside the 30 seconds the host allows after SIGTERM', () => {
  assert.equal(IN_FLIGHT_WAIT_MS, 20_000)
  assert.ok(UNUSED_CONNECTION_GRACE_MS === 1_000 && UNUSED_CONNECTION_GRACE_MS < IN_FLIGHT_WAIT_MS, 'the moment an unused connection gets is part of the first wait, not added to it')
  assert.equal(HELD_WORK_WAIT_MS, 3_000)
  assert.equal(FINAL_FLUSH_MS, 5_000)
  assert.equal(IN_FLIGHT_WAIT_MS + HELD_WORK_WAIT_MS + FINAL_FLUSH_MS, 28_000)
  assert.ok(IN_FLIGHT_WAIT_MS + HELD_WORK_WAIT_MS + FINAL_FLUSH_MS < 30_000)
})
