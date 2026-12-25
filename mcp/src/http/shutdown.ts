/**
 * A shutdown that lets the requests in flight finish.
 *
 * On a deploy Render sends SIGTERM to the instance being replaced, and SIGKILL 30 seconds later
 * if it is still running. The storage module answered SIGTERM by flushing the state and exiting
 * at once, so every request in flight was cut wherever it stood: an answer half sent, a payment
 * broadcast whose record was not yet written. The backend entry now hands that handler over
 * (storage.ts handOverShutdown) and runs this one instead:
 *
 *   1. stop accepting connections (the listening socket is closed), and have the last response
 *      open on each connection close that connection when it is done. Close the connections that
 *      are between two requests, now and again each time a request or a response closes, but only
 *      once the sockets have been read once more, and never while a response that was ended is
 *      still being sent;
 *   2. wait, for at most IN_FLIGHT_WAIT_MS, until no request is in flight and no connection is
 *      open, so a request that was still arriving when the signal came is answered like one
 *      that had arrived in full. A connection that has still sent nothing
 *      UNUSED_CONNECTION_GRACE_MS into this wait is closed, so it cannot hold the wait;
 *   3. wait, for at most HELD_WORK_WAIT_MS, for the work that starts when a response closes
 *      (held-work.ts), such as the record that a paid answer was delivered;
 *   4. flush the state once, waiting at most FINAL_FLUSH_MS, and log what the flush did;
 *   5. look at that held work once more: a response that closes after step 2 gave up starts its
 *      work late. Wait for it for at most HELD_WORK_WAIT_MS, and never past the point where
 *      steps 2, 3 and 4 would have ended had each run to its bound;
 *   6. exit 0.
 *
 * IN_FLIGHT_WAIT_MS plus HELD_WORK_WAIT_MS plus FINAL_FLUSH_MS is 28 seconds, inside the 30 the
 * host allows, so the flush is not cut by SIGKILL even when all three waits run to their bound,
 * and step 5 only uses what they left of it. A second SIGTERM changes nothing: the shutdown
 * already running is the one that finishes.
 *
 * What can hold step 2 for its whole bound: a handler that takes longer than the bound, a
 * client that began a request and does not finish sending it, and a client that does not read
 * its answer. A connection that was opened and sends nothing holds it for
 * UNUSED_CONNECTION_GRACE_MS, and a connection between two requests does not hold it at all.
 */
import type http from 'node:http'
import net from 'node:net'
import type { FlushOutcome } from '../storage.js'
import { heldWorkCount, heldWorkSettled } from '../lib/held-work.js'

/** How long the requests in flight, and the connections they are on, may take to finish after SIGTERM. */
export const IN_FLIGHT_WAIT_MS = 20_000
/**
 * How long, inside that wait, a connection that has sent nothing may stay open. A connection
 * accepted just before the signal may carry a request this process has not read yet, so it is
 * not closed at once; one second is far longer than a request that was already on its way
 * needs to show its first byte, and short enough that a connection nobody uses costs a
 * shutdown one second, not twenty.
 */
export const UNUSED_CONNECTION_GRACE_MS = 1_000
/**
 * How long the work held by finished requests may take once that wait is over. Such work is one single-row
 * write per request (held-work.ts), well under a second on a healthy database; three seconds
 * is several times that, and with the two other bounds it leaves two of the host's thirty
 * seconds for the exit itself.
 */
export const HELD_WORK_WAIT_MS = 3_000
/** How long the last state flush may take before the process exits without it. */
export const FINAL_FLUSH_MS = 5_000

export type InFlight = {
  /** Requests received whose response has not closed, on connections that have not closed. */
  count: () => number
  /** Connections accepted and not yet closed, whether or not they have sent anything. */
  connections: () => number
  /** Resolves when no request is in flight and no connection is open. */
  quiet: () => Promise<void>
  /**
   * Stop accepting connections: close the listening socket at once, have the last response open
   * on each connection close it when it is done, and close the connections that are between two
   * requests, now and each time a request or a response closes, once the sockets have been read
   * once more. Calling it again changes nothing.
   */
  stopAccepting: () => void
  /** Close the open connections that have not sent a byte, and say how many that was. */
  closeUnused: () => number
  /**
   * How many responses have closed since stopAccepting before they were sent in full: the ones
   * whose connection closed first, and the ones that say themselves that they were not finished.
   * At least that many: on node 22.14, 23.11 and 24.15 a response whose handler had ended it,
   * and that was then cut while it was being sent, closes saying that it was finished (24.21
   * says that it was not). "Sent" is handed to the operating system; what the client received
   * is not known here.
   */
  cutShort: () => number
}

/**
 * The value this module gives a response's Connection header. It is known again by being this
 * very array, so a header a handler set itself, whatever it says, is never taken for ours.
 */
const CLOSE_WHEN_DONE: readonly string[] = ['close']

/**
 * Count the requests a server is answering and the connections they arrive on. Attach it before
 * the server listens: it listens for 'connection', and for 'request' ahead of the handler.
 *
 * A connection counts from the moment it is accepted until it closes, so a request whose headers
 * are still arriving is waited for although node:http has not announced it yet. A request counts
 * until its response closes or its connection does, whichever comes first, and the second half
 * is needed. Several requests can arrive on one connection before the first is answered;
 * node:http then gives the socket to one response at a time, and on node 22.14, 23.11 and 24.15
 * a response still waiting for its turn when the connection ends never closes (24.21 closes it).
 * So the open responses are kept with their connection and are let go of when it closes, and
 * after that nothing here refers to them.
 */
export function trackInFlight(server: http.Server): InFlight {
  /** The connections that have not closed, each with the responses open on it, oldest first. */
  const tracked = new Map<net.Socket, Set<http.ServerResponse>>()
  let waiters: (() => void)[] = []
  let closing = false
  let cut = 0

  const wake = (): void => {
    if (tracked.size > 0) return
    const ready = waiters
    waiters = []
    for (const resolve of ready) resolve()
  }
  const oldest = (open: Set<http.ServerResponse>): http.ServerResponse | undefined => open.values().next().value

  /**
   * Run during a shutdown whenever the open responses of a connection have changed. A response
   * that is alone on its connection is told to close it when it is done. With another one behind
   * it that would cut the other off, so ours is taken off again while that can still be done.
   * The header is only ever on a response that was alone, so there is nothing to look at when
   * more than two are open.
   */
  const lastOneCloses = (open: Set<http.ServerResponse>): void => {
    const res = open.size <= 2 ? oldest(open) : undefined
    if (res === undefined || res.headersSent) return
    if (open.size === 2) {
      if (res.getHeader('Connection') === CLOSE_WHEN_DONE) res.removeHeader('Connection')
    } else if (!res.hasHeader('Connection')) res.setHeader('Connection', CLOSE_WHEN_DONE)
  }

  /** Close the connections between two requests. */
  const closeIdle = (): void => {
    // node:http takes a connection for idle from the moment the response being sent on it was
    // ended, while the rest of that response may still be on its way out and others may be
    // waiting behind it, and closing it then cuts them all short. So nothing is closed while a
    // connection is in that state: the response closes when it has been sent, and this runs
    // again then. Responses are sent in the order of their requests, so the oldest open one is
    // the one being sent.
    for (const open of tracked.values()) if (oldest(open)?.writableEnded) return
    // node:http has had this since 18.2. Where it is missing, a connection between two requests
    // stays open until its keep-alive timeout, and the wait above is still bounded.
    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections()
  }

  /**
   * Run during a shutdown whenever a connection may have become idle: closeIdle, two turns of
   * the event loop from now. A request may have arrived that this process has not read yet, and
   * it is read in between, so it is answered. Without that it would be lost, and with it the
   * end of the answer before it: the operating system resets a connection that is closed with
   * bytes unread, and drops what it had still to send. node:http itself leaves requests unread
   * while the answers that wait on their connection hold more than a socket's buffer, until the
   * last of them is on its way. One turn is not enough: a signal is handled at the end of the
   * part of a turn that reads the sockets, and the first setImmediate runs right after that
   * part, before they are read again. A call while an earlier one still waits starts the two
   * turns again, because the connection that became idle last needs them as much as the first.
   */
  let closeNext: NodeJS.Immediate | undefined
  const closeIdleSoon = (): void => {
    if (!closing) return
    clearImmediate(closeNext)
    closeNext = setImmediate(() => {
      closeNext = setImmediate(closeIdle)
    })
  }

  /** The open responses of a connection, which is followed from here until it closes. */
  const follow = (socket: net.Socket): Set<http.ServerResponse> => {
    const known = tracked.get(socket)
    if (known) return known
    const open = new Set<http.ServerResponse>()
    tracked.set(socket, open)
    socket.once('close', () => {
      tracked.delete(socket)
      if (open.size > 0) {
        if (closing) cut += open.size
        open.clear()
        // The response that kept closeIdle from closing anything may have been one of these.
        closeIdleSoon()
      }
      wake()
    })
    return open
  }

  server.on('connection', (socket: net.Socket) => {
    follow(socket)
  })
  server.prependListener('request', (req: http.IncomingMessage, res: http.ServerResponse) => {
    // Every connection of this server is followed from 'connection' on. One that was not would be
    // followed from its first request, unless it is gone already: it would never be let go of.
    if (!tracked.has(req.socket) && req.socket.destroyed) return
    const open = follow(req.socket)
    open.add(res)
    if (closing) lastOneCloses(open)
    // An answer can be complete while its request is still arriving (a refusal needs no body), and
    // node:http takes the connection for idle only once the body is in. No response closes then,
    // so the end of the request is the other moment to look.
    req.once('close', closeIdleSoon)
    res.once('close', () => {
      // When its connection closed first, this response was let go of then.
      if (!open.delete(res) || !closing) return
      if (!res.writableFinished) cut += 1
      lastOneCloses(open)
      // A response that had started before the shutdown, or that had another one behind it,
      // could not be told to close its connection, so the one it leaves idle is closed here.
      closeIdleSoon()
    })
  })
  return {
    count: () => {
      let requests = 0
      for (const open of tracked.values()) requests += open.size
      return requests
    },
    connections: () => tracked.size,
    quiet: () => (tracked.size === 0 ? Promise.resolve() : new Promise<void>((resolve) => waiters.push(resolve))),
    stopAccepting: () => {
      if (closing) return
      closing = true
      for (const open of tracked.values()) lastOneCloses(open)
      // net.Server's close, which closes the listening socket and nothing else. http.Server's
      // own close also closes every connection it takes for idle (node 19 and later), and that
      // includes one whose response was ended and is still being sent; closeIdle above does
      // the same work without that. A server that is not listening answers the callback with
      // an error, which changes nothing here.
      net.Server.prototype.close.call(server, () => {})
      closeIdleSoon()
    },
    closeUnused: () => {
      let closedNow = 0
      for (const socket of tracked.keys()) {
        if (socket.destroyed || socket.bytesRead > 0) continue
        socket.destroy()
        closedNow += 1
      }
      return closedNow
    },
    cutShort: () => cut,
  }
}

/** The work held by finished requests, as the shutdown reads it (held-work.ts). */
export type HeldWork = {
  count: () => number
  settled: () => Promise<void>
}

type Settled<T> = { state: 'done'; value: T } | { state: 'failed'; error: unknown } | { state: 'timed out' }

/** Wait for `work`, at most `ms`. The timer is not unref'd, so nothing ends the process early. */
function within<T>(work: Promise<T>, ms: number): Promise<Settled<T>> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ state: 'timed out' }), ms)
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve({ state: 'done', value })
      },
      (error: unknown) => {
        clearTimeout(timer)
        resolve({ state: 'failed', error })
      },
    )
  })
}

function reasonOf(e: unknown): string {
  try {
    if (!(e instanceof Error)) return String(e)
    // Not every failure has a message (storage.ts reasonOf); its code or its name then says more.
    return e.message || String((e as NodeJS.ErrnoException).code ?? e.name)
  } catch {
    return 'unknown'
  }
}

/**
 * The SIGTERM handler, as a function that runs the steps at the top of this file once. Every
 * call after the first returns the same promise. Whatever happens on the way, it ends in exit.
 */
export function createShutdown(opts: {
  inFlight: InFlight
  flush: () => Promise<FlushOutcome>
  exit: (code: number) => void
  held?: HeldWork
  log?: (line: string) => void
  inFlightWaitMs?: number
  unusedGraceMs?: number
  heldWorkWaitMs?: number
  flushMs?: number
}): () => Promise<void> {
  const log = opts.log ?? ((line: string) => console.error(line))
  const say = (line: string): void => {
    try {
      log(line)
    } catch {
      // Logging is best effort; the shutdown goes on.
    }
  }
  const held = opts.held ?? { count: heldWorkCount, settled: heldWorkSettled }
  const inFlightWaitMs = opts.inFlightWaitMs ?? IN_FLIGHT_WAIT_MS
  const unusedGraceMs = opts.unusedGraceMs ?? UNUSED_CONNECTION_GRACE_MS
  const heldWorkWaitMs = opts.heldWorkWaitMs ?? HELD_WORK_WAIT_MS
  const flushMs = opts.flushMs ?? FINAL_FLUSH_MS
  let running: Promise<void> | null = null

  /** Wait for the work held by finished requests, at most `ms`, and log how that ended. */
  const waitForHeldWork = async (pieces: number, ms: number): Promise<void> => {
    say(`[shutdown] waiting up to ${ms} ms for ${pieces} piece(s) of work held by finished requests`)
    const settled = await within(held.settled(), ms)
    if (settled.state === 'done') say('[shutdown] held work finished')
    else say(`[shutdown] ${held.count()} piece(s) of held work still running after ${ms} ms; no longer waiting for them`)
  }

  const steps = async (): Promise<void> => {
    // A clock that only moves forward, so a correction of the machine's time changes no wait.
    const started = performance.now()
    const elapsedMs = (): number => Math.round(performance.now() - started)
    try {
      opts.inFlight.stopAccepting()
    } catch (e) {
      say(`[shutdown] closing the server failed (${reasonOf(e)}); waiting anyway`)
    }
    say(
      `[shutdown] SIGTERM: no new connections; waiting up to ${inFlightWaitMs} ms for ${opts.inFlight.count()} request(s) in flight and ${opts.inFlight.connections()} open connection(s)`,
    )
    // A connection that has sent nothing gets a moment to send its request, and is closed after
    // it. setImmediate runs after the sockets were read once more, so bytes that have arrived
    // by the end of the moment are seen before a connection is taken for unused.
    const grace = setTimeout(() => {
      setImmediate(() => {
        try {
          const unused = opts.inFlight.closeUnused()
          if (unused > 0) say(`[shutdown] closed ${unused} connection(s) that had sent nothing after ${unusedGraceMs} ms`)
        } catch (e) {
          say(`[shutdown] closing the unused connections failed (${reasonOf(e)}); waiting anyway`)
        }
      })
    }, unusedGraceMs)
    const waited = await within(opts.inFlight.quiet(), inFlightWaitMs)
    clearTimeout(grace)
    if (waited.state === 'done') {
      // Nothing is open any more. That is not the same as every request having been answered, so
      // the line says what is known: how many responses closed before they had been sent.
      const cut = opts.inFlight.cutShort()
      say(`[shutdown] no request in flight and no connection open after ${elapsedMs()} ms${cut > 0 ? `; ${cut} response(s) closed before they were sent in full` : ''}`)
    } else {
      say(`[shutdown] ${opts.inFlight.count()} request(s) and ${opts.inFlight.connections()} connection(s) still open after ${inFlightWaitMs} ms; no longer waiting for them`)
    }

    const holding = held.count()
    if (holding > 0) await waitForHeldWork(holding, heldWorkWaitMs)

    let flushing: Promise<FlushOutcome>
    try {
      flushing = Promise.resolve(opts.flush())
    } catch (e) {
      flushing = Promise.reject(e)
    }
    const flushed = await within(flushing, flushMs)
    // Work handed over since the last look, by a response that closed while the state was being
    // flushed for example. The lines below say "exiting" only when the exit is what comes next.
    const late = held.count()
    const tail = (next: string): string => (late > 0 ? '' : `; ${next}`)
    if (flushed.state === 'timed out') {
      say(`[shutdown] the state flush did not finish within ${flushMs} ms${tail('exiting without it')}`)
    } else if (flushed.state === 'failed') {
      say(`[shutdown] the state flush failed (${reasonOf(flushed.error)})${tail('exiting without it')}`)
    } else {
      // Only a flush that says it wrote the state is logged as flushed.
      const outcome: FlushOutcome | undefined = flushed.value
      if (outcome?.ok === true && outcome.written) say(`[shutdown] state flushed${tail('exiting')}`)
      else if (outcome?.ok === true) say(`[shutdown] no state change was waiting to be written${tail('exiting')}`)
      else say(`[shutdown] the state flush failed (${outcome?.ok === false ? outcome.reason : 'it did not say what it did'})${tail('exiting without it')}`)
    }
    if (late > 0) {
      const left = Math.min(heldWorkWaitMs, inFlightWaitMs + heldWorkWaitMs + flushMs - elapsedMs())
      if (left > 0) await waitForHeldWork(late, left)
      else say(`[shutdown] ${late} piece(s) of held work still running; exiting without them`)
    }
  }

  const run = async (): Promise<void> => {
    try {
      await steps()
    } catch (e) {
      say(`[shutdown] a step failed (${reasonOf(e)}); exiting`)
    } finally {
      opts.exit(0)
    }
  }
  return () => {
    running ??= run()
    return running
  }
}
