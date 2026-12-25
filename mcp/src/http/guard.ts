/**
 * The one place a request that fails is answered, and the process-level handlers beside it.
 *
 * http.ts hands node:http an async listener. node:http does not await what a listener returns,
 * so a throw inside it becomes a rejected promise nobody handles, and with no listener for
 * those Node ends the process: every other request in flight goes with it. The route groups
 * already sit inside their own try/catch; everything around them (parsing the request target,
 * reading the cookies, the auth routes, the MCP endpoint description, the 404) did not.
 * guardRequestListener wraps the whole listener, so whatever a request carries, it costs that
 * request and nothing else.
 *
 * What the caller gets depends on what failed:
 * - input that cannot be parsed (a target new URL refuses, a percent escape that does not
 *   decode, JSON that does not parse) answers 400 with the parser's own message, because the
 *   request is what has to change;
 * - anything else answers 500 with no detail, because the message is about this server;
 * - once headers are sent a status can no longer be chosen, so the response is ended.
 * Either way exactly one line is logged, naming the method and the path without its query.
 */
import type http from 'node:http'
import { jsonText } from '../lib/json-text.js'
import type { FlushOutcome } from '../storage.js'

export type RequestHandler = (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void> | void
export type LogLine = (line: string) => void

/** console.error, looked up per call so a test that replaces console.error still sees the line. */
const defaultLog: LogLine = (line) => console.error(line)

/**
 * True when the error says the request itself could not be read: new URL refusing the target
 * (ERR_INVALID_URL), decodeURIComponent refusing a percent escape (URIError), or JSON.parse
 * refusing a body (SyntaxError). Those are answered 400; every other error is ours, and 500.
 */
export function isUnparseableInput(err: unknown): boolean {
  if (err instanceof URIError || err instanceof SyntaxError) return true
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ERR_INVALID_URL'
}

/** Printable ASCII only, at most `max` characters: a request target is the caller's text. */
function printable(text: string, max: number): string {
  const clean = text.replace(/[^\x20-\x7e]/g, '?')
  return clean.length > max ? `${clean.slice(0, max)}...` : clean
}

/** The method and the path of a request, for a log line: the query is dropped, it can carry a token. */
function requestLabel(req: http.IncomingMessage): string {
  const method = printable(jsonText(req.method ?? '?'), 16)
  const path = printable(jsonText(req.url ?? '/').split('?')[0], 200)
  return `${method} ${path}`
}

/** "Name: message" for an Error, and the value itself for anything else that was thrown. */
function describeError(err: unknown): string {
  if (err instanceof Error) return `${jsonText(err.name)}: ${jsonText(err.message)}`
  return `a thrown ${err === null ? 'null' : typeof err}: ${jsonText(err)}`
}

/** The first frame of an Error's stack, where it was thrown, or '' when there is none. */
function topFrame(err: unknown): string {
  const stack = err instanceof Error && typeof err.stack === 'string' ? err.stack : ''
  const frame = stack.split('\n').find((line) => line.trimStart().startsWith('at '))
  return frame ? ` (${frame.trim()})` : ''
}

/** The full stack when there is one, for the process-level handlers. */
function stackOf(err: unknown): string {
  if (err instanceof Error && typeof err.stack === 'string') return err.stack
  return describeError(err)
}

function answerFailure(req: http.IncomingMessage, res: http.ServerResponse, err: unknown, log: LogLine): void {
  const status = isUnparseableInput(err) ? 400 : 500
  const started = res.headersSent
  try {
    const outcome = started ? 'the response had started, so it was ended' : `answered ${status}`
    log(`[http] ${requestLabel(req)} failed, ${outcome}: ${describeError(err)}${status === 500 ? topFrame(err) : ''}`)
  } catch {
    // Logging is best effort; the answer below still goes out.
  }
  try {
    if (started) {
      res.end()
      return
    }
    const body =
      status === 400
        ? { error: 'the request could not be parsed', reason: err instanceof Error ? jsonText(err.message) : 'unreadable input' }
        : { error: 'request failed' }
    const payload = JSON.stringify(body, null, 2)
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) })
    res.end(payload)
  } catch {
    // The response cannot be written at all (its socket is gone, or a header was refused):
    // closing it is the only answer left, and it must not throw either.
    try {
      res.destroy()
    } catch {
      // Nothing more can be done for this request.
    }
  }
}

/**
 * The listener node:http calls: runs `handle`, and answers any throw or rejection from it as
 * described at the top of this file. It returns nothing, so no rejected promise ever leaves it.
 */
export function guardRequestListener(
  handle: RequestHandler,
  log: LogLine = defaultLog,
): (req: http.IncomingMessage, res: http.ServerResponse) => void {
  return (req, res) => {
    let ran: Promise<void>
    try {
      ran = Promise.resolve(handle(req, res))
    } catch (err) {
      answerFailure(req, res, err, log)
      return
    }
    ran.catch((err: unknown) => answerFailure(req, res, err, log))
  }
}

/**
 * For process.on('unhandledRejection'): log it and keep serving. A promise nobody awaited
 * failed, and nothing is half done because of it that a fresh process would fix, so ending the
 * process would only cut every request in flight.
 */
export function logUnhandledRejection(log: LogLine = defaultLog): (reason: unknown) => void {
  return (reason) => {
    try {
      log(`[process] unhandled rejection, logged and still serving: ${stackOf(reason)}`)
    } catch {
      // Logging is best effort.
    }
  }
}

/** How long the last flush before an exit may take before the process exits without it. */
export const EXIT_FLUSH_WAIT_MS = 5_000

/**
 * For process.on('uncaughtException'): log it, stop accepting connections, flush the state
 * once, then exit(1), so the host starts a clean process. An exception that reached the top may
 * have left any in-memory structure half updated, so the process does not carry on: it takes no
 * new connection from the first line on (`stopAccepting`, http/shutdown.ts trackInFlight), and
 * what it can still do is write the state it holds. A flush that does not settle within
 * `waitMs` is given up on, so the exit is never held by a stalled database, and a flush that
 * did not write the state is logged as failed, with its reason. A second exception during the
 * flush is logged and changes nothing.
 */
export function exitOnUncaughtException(opts: {
  stopAccepting: () => void
  flush: () => Promise<FlushOutcome>
  exit: (code: number) => void
  log?: LogLine
  waitMs?: number
}): (err: unknown) => void {
  const log = opts.log ?? defaultLog
  const waitMs = opts.waitMs ?? EXIT_FLUSH_WAIT_MS
  let exiting = false
  return (err) => {
    try {
      log(`[process] uncaught exception${exiting ? ' while exiting' : ', no new connections, flushing state and exiting'}: ${stackOf(err)}`)
    } catch {
      // Logging is best effort.
    }
    if (exiting) return
    exiting = true
    try {
      opts.stopAccepting()
    } catch (e) {
      try {
        log(`[process] closing the server failed: ${describeError(e)}`)
      } catch {
        // Logging is best effort.
      }
    }
    let done = false
    const finish = (): void => {
      if (done) return
      done = true
      clearTimeout(deadline)
      opts.exit(1)
    }
    const deadline = setTimeout(() => {
      try {
        log(`[process] the state flush did not finish within ${waitMs} ms; exiting without it`)
      } catch {
        // Logging is best effort.
      }
      finish()
    }, waitMs)
    const failed = (reason: () => string): void => {
      try {
        log(`[process] the state flush failed: ${reason()}`)
      } catch {
        // Logging is best effort.
      }
      finish()
    }
    let flushing: Promise<FlushOutcome>
    try {
      flushing = Promise.resolve(opts.flush())
    } catch (e) {
      flushing = Promise.reject(e)
    }
    flushing.then(
      (outcome: FlushOutcome | undefined) => {
        if (outcome?.ok === false) failed(() => outcome.reason)
        else finish()
      },
      (e: unknown) => failed(() => describeError(e)),
    )
  }
}
