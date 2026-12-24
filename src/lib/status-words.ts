/**
 * The words of /status. A visitor may land here while something is wrong, so every line is
 * short, says one thing, and says "could not be read" where nothing was read.
 *
 * Pure strings and small functions, no React. The technical side of each line (the address
 * that was asked, the status it drew) is shown only in the part for developers.
 */
import type { LogKey } from './settlement-logs.ts'
import { clock, type Selling, type Summary } from './status.ts'

export const STATUS_META = {
  title: 'Status: what is working right now | A-Identity',
  description:
    'Asked live when you open the page: is our service answering, do its limits hold, which ways to pay are open, and when each last took a payment. Every answer carries the time it was read. No uptime percentage, because we do not measure one.',
  canonical: 'https://a-identity.xyz/status',
} as const

export const STATUS_WORDS = {
  title: 'What is working right now.',
  lede: 'This page asks our service the moment you open it. Every answer carries the time it was read, and a question that got no answer says so.',
  again: 'Read again',
  reading: 'Reading',
  once: 'Each question is asked once. Nothing is tried again and nothing is kept from an earlier visit.',

  service: {
    title: 'Our service.',
    text: 'The part that answers every check.',
    answering: 'Answering checks',
    limits: 'The limits',
    since: 'A recent time means an update or a restart, not an outage of that length.',
  },

  pay: {
    title: 'Paying for a check.',
    text: 'We ask each way to pay for one check without paying. If it asks for payment, it is open. This page pays nothing.',
    last: 'Last payment',
    none: 'No payment among the newest ones on record.',
    unread: 'When it last took a payment could not be read.',
    record: 'Its record',
  },

  vault: {
    title: 'A vault on Stellar.',
    text: 'Setting up a vault with a fingerprint, a face or a device code, on each of the two networks.',
    ready: 'What is ready for real money on Stellar, step by step',
    prepared: 'A step that is not ready is checked and then stops. It sends nothing.',
  },

  past: {
    title: 'The record of past checks.',
    text: 'This page shows only this moment. What we have of the past is public and kept by somebody else.',
    how: 'Two programs on GitHub ask our service from outside on a timetable, and GitHub keeps the history of every run for anyone to open. This page links that history and does not read it, so nothing here is a summary of it.',
    often:
      'How often they really run: they ask for every hour and every ten minutes, and GitHub starts them when it has room. When we read both histories on 2026-12-24, the last eight runs of each were four to eight hours apart. So this record is a few checks a day, not continuous monitoring, and a short outage between two runs would not appear in it.',
    noPercent: 'There is no uptime percentage on this page, because we do not measure one.',
    history: 'Run history',
  },
} as const

/** The one line under the title. */
export function summaryLine(s: Summary): { tone: 'plain' | 'good' | 'careful' | 'stop'; text: string } {
  switch (s.kind) {
    case 'reading':
      return { tone: 'plain', text: 'Asking our service now.' }
    case 'no-answer':
      return { tone: 'stop', text: `Our service did not answer at ${clock(s.at)}. It may be waking up, which can take up to a minute.` }
    case 'limits-down':
      return { tone: 'stop', text: `Our service answers, but its limits did not hold when it tested them at ${clock(s.at)}.` }
    case 'limits-unread':
      return { tone: 'careful', text: `Our service answers. Whether its limits hold could not be read at ${clock(s.at)}.` }
    case 'answering':
      return {
        tone: s.asked > 0 && s.selling === 0 ? 'careful' : 'good',
        text: `Our service answers and its limits hold${s.asked > 0 ? `. ${s.selling} of ${s.asked} ways to pay are open` : ''}. Read at ${clock(s.at)}.`,
      }
  }
}

/** The limits, in one sentence for each of the three things the read can say. */
export const LIMITS_SAY = {
  holding: 'Our service tested its own limits just now, and they stopped what they have to stop.',
  down: 'Our service tested its own limits just now, and they did not hold. Do not rest a payment on our answer until this line says holding.',
  unread: 'Whether the limits hold could not be read. That is not the same as holding.',
} as const

/** Each way to pay by the name a buyer knows it by. The proof pages use the same names. */
export const RAIL_WORDS: Partial<Record<LogKey, { name: string; what: string }>> = {
  stellar: { name: 'Stellar', what: 'Paid in USDC on Stellar.' },
  facilitator: { name: 'Our own payment service', what: 'We run this one ourselves.' },
  gateway: { name: 'Through Circle', what: 'Circle carries the payment and credits us.' },
  celo: { name: 'Celo', what: 'Paid in USDC, through the payment service that Celo runs.' },
  algorand: { name: 'Algorand', what: 'Paid in USDC on Algorand.' },
}

export const SELLING_SAY: Record<Selling, { tone: 'ok' | 'warn' | 'danger' | 'muted'; chip: string }> = {
  selling: { tone: 'ok', chip: 'open' },
  'asked-too-often': { tone: 'muted', chip: 'not read: asked too often' },
  'not-set-up': { tone: 'warn', chip: 'closed: not set up' },
  'not-selling': { tone: 'danger', chip: 'closed' },
}

/** The two programs that keep the public record. Their names are their own. */
export const PAST_CHECKS = [
  {
    file: 'guardrail-canary.yml',
    name: 'Guardrail canary',
    does: 'Asks our live service whether its limits hold, and asks each open way to pay for one check without paying, which has to be answered with a request for payment. A run fails when one of them answers wrongly, so its pass or fail is a check of the service.',
  },
  {
    file: 'keep-warm.yml',
    name: 'Keep-warm',
    does: 'Asks our service and our trust service whether they are awake. It is written never to fail its run, so a green run is not by itself a pass: what each try was answered is in the record of the run.',
  },
] as const
