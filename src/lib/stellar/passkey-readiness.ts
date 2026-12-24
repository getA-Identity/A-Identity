/**
 * The real-money side of /stellar, before its first step: what is ready, and what a visitor has
 * to know and tick before anything is sent.
 *
 * 1. What is ready. The list is the service's own answer (GET /api/stellar/passkey/status,
 *    `readiness.steps`), read as it came: each part is ready or waiting. Nothing here decides
 *    readiness, and an answer that does not list its parts is said to be unlisted, never taken
 *    as ready. The page says each part in plain words (READY_WORDS); the service's own sentence
 *    stays beside it for a developer, and a part this file does not know is shown in the
 *    service's words alone.
 * 2. The real-money statement and the box under it. With real money every button that sends
 *    something waits for that box (realMoneyHeld), the ones of a returning owner included. The
 *    tick is not stored: a new visit reads the statement again. With test money it is never asked.
 *
 * The words live here so the page and its parts cannot say two different things. This file
 * imports nothing, so the tests under src/ can run it as it is.
 */

export type ReadinessStep = { id: string; label: string; ready: boolean; note: string }

export type ReadinessView = {
  steps: ReadinessStep[]
  /** The service's own verdict over every part, or null when it gave none. */
  every: boolean | null
  /** The service's own summary sentence, for a developer. */
  summary: string | null
}

const NOT_LISTED: ReadinessView = { steps: [], every: null, summary: null }

/** Reads `readiness` off a status answer. A part without an id or a yes-or-no is left out, never guessed. */
export function readinessOf(readiness: unknown): ReadinessView {
  if (!readiness || typeof readiness !== 'object' || Array.isArray(readiness)) return NOT_LISTED
  const o = readiness as Record<string, unknown>
  const steps = Array.isArray(o.steps)
    ? o.steps.flatMap((s): ReadinessStep[] => {
        if (!s || typeof s !== 'object') return []
        const x = s as Record<string, unknown>
        if (typeof x.id !== 'string' || typeof x.ready !== 'boolean') return []
        return [{ id: x.id, label: typeof x.label === 'string' ? x.label : x.id, ready: x.ready, note: typeof x.note === 'string' ? x.note : '' }]
      })
    : []
  return { steps, every: typeof o.everyStepReady === 'boolean' ? o.everyStepReady : null, summary: typeof o.summary === 'string' ? o.summary : null }
}

/** The two parts that are switched on by us, on our own service, and are not a fault of the network. */
const OURS_TO_SWITCH_ON: readonly string[] = ['relayKey', 'operatorKey']

/** Each part the service lists, in plain words: what it is, and what its answer means for the steps. */
export const READY_WORDS: Record<string, { what: string; ready: string; waiting: string }> = {
  relayKey: {
    what: 'The service that pays the fees for what you sign',
    ready: 'It is switched on, so what you sign can be sent.',
    waiting: 'We have not switched it on here. What you sign is checked and not sent.',
  },
  operatorKey: {
    what: 'Our account that sets up vaults and pays for the agent',
    ready: 'It is in place, so a vault can be set up and the agent can pay.',
    waiting: 'It is not in place here. Setting up a vault and the payment by the agent are checked and not sent.',
  },
  accountCodeCurrent: {
    what: 'The code your account is made from',
    ready: 'It is the current one, and we found it on the network a moment ago.',
    waiting: 'We could not confirm it on the network a moment ago, so an account may not be created.',
  },
  verifierReachable: {
    what: 'The part that checks your fingerprint or face',
    ready: 'It is on the network, and we reached it a moment ago.',
    waiting: 'We could not reach it on the network a moment ago, so signing may be refused.',
  },
  budgetStorePersistent: {
    what: 'Our count of what we gave out today',
    ready: 'It is kept when our service restarts, so the daily amounts hold.',
    waiting: 'It is not kept when our service restarts, so the daily amounts are not called safe.',
  },
}

/** One part as the page says it. A part this file does not know keeps the service's own words. */
export function plainStep(step: ReadinessStep): { what: string; says: string; known: boolean } {
  const w = READY_WORDS[step.id]
  if (!w) return { what: step.label, says: step.note, known: false }
  return { what: w.what, says: step.ready ? w.ready : w.waiting, known: true }
}

export type ReadinessHeadline = { tone: 'ok' | 'warn' | 'muted'; chip: string; says: string | null }

/**
 * The line over the list. `answered` is null while the status is being read, false when the
 * service did not answer and true when it did.
 */
export function readinessHeadline(view: ReadinessView, answered: boolean | null): ReadinessHeadline {
  if (answered === null) return { tone: 'muted', chip: 'reading', says: 'We are reading what is ready. Until then nothing here is called ready.' }
  if (!answered) return { tone: 'muted', chip: 'no answer', says: 'Our service did not answer, so nothing here is called ready.' }
  if (view.every === null || view.steps.length === 0) {
    return { tone: 'muted', chip: 'not listed', says: 'Our service does not list what is ready part by part here, so nothing here is called ready.' }
  }
  const waiting = view.steps.filter((s) => !s.ready)
  if (view.every && waiting.length === 0) return { tone: 'ok', chip: 'everything ready', says: null }
  const oursOnly = waiting.length > 0 && waiting.every((s) => OURS_TO_SWITCH_ON.includes(s.id))
  return {
    tone: 'warn',
    chip: `${waiting.length} waiting`,
    says: oursOnly
      ? 'What waits is ours to switch on, and we have not done that here yet. Until we do, the steps below check what you ask and show what they would have sent. Nothing is sent.'
      : 'Until everything here is ready, read the steps below as not ready: a step may show what it would have sent, or be refused.',
  }
}

// ── the real-money statement ─────────────────────────────────────────────────────

export const REAL_MONEY_TITLE = 'This side uses real money. Read this before the first step.'

/** What the visitor ticks. One sentence, and the same one wherever it is quoted. */
export const REAL_MONEY_ACK =
  'I understand. This is the real Stellar network, the money is real, nobody outside A-Identity has audited the vault, and I act at my own risk.'

/** Said beside every button that waits for the box. */
export const REAL_MONEY_HOLD = 'Tick the real-money box first.'

export const REAL_MONEY_POINTS: readonly { key: string; says: string }[] = [
  {
    key: 'usdc',
    says: 'The USDC is real USDC from Circle, on the real Stellar network. Circle issues it and can freeze a USDC balance, and that includes the balance of a vault.',
  },
  {
    key: 'audit',
    says: 'Nobody outside A-Identity has audited the vault, or the way your device signs for it. The account itself runs code by OpenZeppelin, which we did not write.',
  },
  {
    key: 'owner',
    says: 'The owner of a vault is permanent. A vault cannot be handed to another account and cannot be changed later, so the account you create here owns its vault for good.',
  },
  {
    key: 'caps',
    says: 'The amounts are fixed in our code, the same for every visitor. You cannot raise them from this page.',
  },
  {
    key: 'fees',
    says: 'You pay no network fee. A payment service (OpenZeppelin Channels) pays for everything you sign, our own account pays for setting up the vault and for the payment by the agent, and every receipt names the account that paid.',
  },
]

/** True while a button that sends something has to wait: real money, and the box is not ticked. */
export function realMoneyHeld(realMoney: boolean, acknowledged: boolean): boolean {
  return realMoney && !acknowledged
}
