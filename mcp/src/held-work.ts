/**
 * Work a finished request leaves running, held so a shutdown can wait for it.
 *
 * Some work starts when a response closes: the EIP-3009 rail records that a paid answer was
 * delivered, or frees its claim on the payment when it was not (x402-3009/rail.ts
 * watchDelivery). The response closing is also what tells the shutdown that the request is
 * done, so the process could exit between the two, and the record was never written. Whoever
 * starts such work hands its promise to holdWork, and the shutdown waits until none is left,
 * within a bound of its own (http/shutdown.ts).
 *
 * Held work never becomes an unhandled rejection: a failure is logged here, once.
 */

const held = new Set<Promise<unknown>>()
let waiters: (() => void)[] = []

function settle(work: Promise<unknown>): void {
  held.delete(work)
  if (held.size > 0) return
  const ready = waiters
  waiters = []
  for (const resolve of ready) resolve()
}

/** Hold `work` until it settles. The caller does not wait for it; a shutdown does. */
export function holdWork(work: Promise<unknown>, log: (line: string) => void = (line) => console.error(line)): void {
  held.add(work)
  work.then(
    () => settle(work),
    (e: unknown) => {
      settle(work)
      try {
        log(`[held-work] work started by a finished request failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`)
      } catch {
        // Logging is best effort.
      }
    },
  )
}

/** How many pieces of held work have not settled yet. */
export function heldWorkCount(): number {
  return held.size
}

/** Resolves when no held work is left, counting work that is handed over while this waits. */
export async function heldWorkSettled(): Promise<void> {
  while (held.size > 0) await new Promise<void>((resolve) => waiters.push(resolve))
}
