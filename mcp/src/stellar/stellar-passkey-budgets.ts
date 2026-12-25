/**
 * The Stellar passkey budgets, carried across a restart.
 *
 * The three budgets in `stellar-passkey.ts` (the relayer fee reserve, the seed ceiling and
 * the vault deploy count) are counters in memory, which is right for deciding and wrong for
 * a restart: a redeploy used to hand every caller a fresh day. This file is the wiring
 * between those counters and the storage layer and decides nothing itself. The budgets stay
 * pure and synchronous; here they are read from the store once, before the first request
 * that could charge one, and written back after every change.
 *
 * What it does not claim:
 * - One instance. The row is replaced whole, so two instances writing it would overwrite
 *   each other's counts. The deployment runs one, and the status view says which store this is.
 * - Write after the charge, not with it. A process killed between a charge and its write
 *   loses that one charge. The counters bound fees and dust amounts, and that gap is one
 *   request wide.
 * - A store that cannot be read does not stop the endpoints. The budgets then count from
 *   this process's start, exactly as before this file existed, and `status()` says so
 *   (`hydrated: false`) until a later read succeeds, at which point the stored counts are
 *   added to what this process counted in the meantime.
 */
import type { DeployBudget, RelayBudget, SeedBudget } from './stellar-passkey.js'
import type { PasskeyBudgetsRead, PasskeyBudgetsWrite } from '../storage.js'

export const PASSKEY_BUDGETS_VERSION = 1

/** How long a failed read of the store waits before the next request asks again. */
export const BUDGET_STORE_RETRY_MS = 30_000

export type BudgetStoreStatus = {
  /** Where the counters are kept. Null until the store has answered once. */
  backend: 'postgres' | 'file' | null
  /** The stored counters were read (or the store answered that there were none yet). */
  hydrated: boolean
  hydratedAt: string | null
  /** The last write, when there has been one. */
  lastWriteOk: boolean | null
  lastWriteAt: string | null
  lastError: string | null
  /**
   * True only when the counters are in Postgres, were read at start, and the last write (if
   * any) succeeded. The file fallback is reported as not persistent on purpose: it survives a
   * process restart on the same disk and is lost with the disk on a redeploy.
   */
  persistent: boolean
  note: string
}

export type BudgetPersistence = {
  /** Resolves once the store has been asked. Never rejects and never throws. */
  ready(now?: number): Promise<void>
  /** Resolves when no write is outstanding. For shutdown and for tests. */
  flush(): Promise<void>
  status(): BudgetStoreStatus
}

export type BudgetPersistenceDeps = {
  relay: RelayBudget
  seed: SeedBudget
  deploy: DeployBudget
  load: () => Promise<PasskeyBudgetsRead>
  save: (data: unknown) => Promise<PasskeyBudgetsWrite>
}

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null)

export function createBudgetPersistence(deps: BudgetPersistenceDeps): BudgetPersistence {
  let backend: BudgetStoreStatus['backend'] = null
  let hydrated = false
  let hydratedAt: string | null = null
  let lastWriteOk: boolean | null = null
  let lastWriteAt: string | null = null
  let lastError: string | null = null
  let loading: Promise<void> | null = null
  let nextTryAt = 0
  let writing: Promise<void> | null = null
  let dirty = false

  const snapshot = () => ({
    v: PASSKEY_BUDGETS_VERSION,
    savedAt: new Date().toISOString(),
    relay: deps.relay.exportState(),
    seed: deps.seed.exportState(),
    deploy: deps.deploy.exportState(),
  })

  const writeLoop = async () => {
    while (dirty) {
      dirty = false
      let out: PasskeyBudgetsWrite
      try {
        out = await deps.save(snapshot())
      } catch (e) {
        out = { ok: false, reason: e instanceof Error ? e.message : String(e) }
      }
      lastWriteAt = new Date().toISOString()
      lastWriteOk = out.ok
      if (out.ok) {
        backend = out.backend
        lastError = null
      } else {
        lastError = `write: ${out.reason}`
        console.error('[passkey-budgets] write failed:', out.reason)
      }
    }
  }

  // One write at a time; a change made while one is out is written right after it, so the
  // stored row is never older than the last change by more than one write.
  const touch = () => {
    // Before the store has been read there is nothing safe to write: this process's counts
    // would replace the stored day instead of being added to it.
    if (!hydrated) return
    dirty = true
    if (!writing) {
      writing = writeLoop().finally(() => {
        writing = null
      })
    }
  }

  deps.relay.onChange(touch)
  deps.seed.onChange(touch)
  deps.deploy.onChange(touch)

  const hydrate = async (now: number) => {
    let read: PasskeyBudgetsRead
    try {
      read = await deps.load()
    } catch (e) {
      read = { ok: false, reason: e instanceof Error ? e.message : String(e) }
    }
    if (!read.ok) {
      lastError = `read: ${read.reason}`
      nextTryAt = now + BUDGET_STORE_RETRY_MS
      console.error('[passkey-budgets] read failed, counting from this start until it answers:', read.reason)
      return
    }
    backend = read.backend
    const data = rec(read.data)
    if (data && data.v === PASSKEY_BUDGETS_VERSION) {
      deps.relay.importState(data.relay, now)
      deps.seed.importState(data.seed, now)
      deps.deploy.importState(data.deploy, now)
    }
    hydrated = true
    hydratedAt = new Date(now).toISOString()
    lastError = null
    // Whatever this process counted before the store answered is now part of the total.
    touch()
  }

  return {
    ready(now = Date.now()) {
      if (hydrated) return Promise.resolve()
      if (loading) return loading
      if (now < nextTryAt) return Promise.resolve()
      loading = hydrate(now).finally(() => {
        loading = null
      })
      return loading
    },

    async flush() {
      while (writing) await writing
    },

    status() {
      const persistent = backend === 'postgres' && hydrated && lastWriteOk !== false
      // The note is printed on a public page, so it says that a read or a write failed and
      // never repeats the driver's own words (a database host, user or name can be in
      // them). Those are in `lastError`, which no view publishes, and in the server log.
      const note = !hydrated
        ? `The stored counters have not been read${lastError ? ' (the last read of the store failed; the reason is in the server log)' : ' yet'}, so the budgets count from this process's start and a restart would reset them.`
        : backend === 'postgres'
          ? lastWriteOk === false
            ? 'The counters were read from Postgres at start, and the last write failed (the reason is in the server log), so a restart now would lose what was counted since.'
            : 'The counters are kept in Postgres (table passkey_budgets), read at start and written after every change, so a restart does not reset them. One instance: two would overwrite each other.'
          : 'The counters are kept in a local file because DATABASE_URL is unset. That survives a process restart on the same disk and is lost on a redeploy to a fresh one, so it is not reported as persistent.'
      return { backend, hydrated, hydratedAt, lastWriteOk, lastWriteAt, lastError, persistent, note }
    },
  }
}
