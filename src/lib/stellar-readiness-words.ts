/**
 * The words around the Mainnet Readiness Checklist: what /stellar/readiness and the third-sprint
 * floor of /proof/stellar say that is not a row of the checklist itself.
 *
 * The rows, their statuses, their links and their notes are stellar-readiness.ts and nothing
 * here repeats one of them. This file holds the page's own sentences, the name of each status
 * and of each kind of link, the floors the fifteen items stand on, and the sentences that are
 * counted from the checklist, so a number on the page can never be typed.
 */
import {
  READINESS_ITEMS,
  type EvidenceKind,
  type ReadinessCounts,
  type ReadinessItem,
  type ReadinessStatus,
} from './stellar-readiness.ts'

/** The name of a status, and the rule a row has to meet to carry it. */
export const STATUS_WORDS: Record<ReadinessStatus, { label: string; rule: string }> = {
  done: {
    label: 'done',
    rule: 'The result exists, and the link opens it: a transaction, a live endpoint, a file. A plan is never evidence.',
  },
  'in-progress': {
    label: 'in progress',
    rule: 'The file, page or workflow that will carry the result is part of this release. The link shows where, and the row says what is missing.',
  },
  open: {
    label: 'open',
    rule: 'No result yet, and getting one needs a step outside the code: a mainnet transaction signed by a key holder, or another party.',
  },
}

/** The three statuses in the order the page explains and counts them. */
export const STATUS_ORDER: readonly ReadinessStatus[] = ['done', 'in-progress', 'open']

/** What a link opens, said next to it. */
export const KIND_WORDS: Record<EvidenceKind, string> = {
  tx: 'transaction',
  file: 'repository',
  endpoint: 'live endpoint',
  page: 'page',
  run: 'workflow run',
}

/** The line over the links of a row. Only a done row may call its links evidence. */
export const evidenceHeading = (status: ReadinessStatus): string =>
  status === 'done' ? 'Evidence' : 'Where the result will be, not evidence yet'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** '2026-12-24' as '24 December 2026', without a Date, so no time zone can move the day. */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** One item's results by status, for its line of progress. */
export function resultCounts(item: ReadinessItem): ReadinessCounts {
  const of = (s: ReadinessStatus) => item.results.filter((r) => r.status === s).length
  return { done: of('done'), inProgress: of('in-progress'), open: of('open'), total: item.results.length }
}

/** "3 of 5 results done, 2 in progress." A status nothing stands under is left out. */
export function progressWords(c: ReadinessCounts): string {
  const head = c.total === 1 ? (c.done === 1 ? 'Its one result is done' : 'Its one result is not done') : `${c.done} of ${c.total} results done`
  const rest = [c.inProgress > 0 ? `${c.inProgress} in progress` : '', c.open > 0 ? `${c.open} open` : ''].filter(Boolean)
  // With one result the status beside the title already says which of the two it is.
  return c.total === 1 ? `${head}.` : `${[head, ...rest].join(', ')}.`
}

export const resultsWord = (n: number): string => `${n} ${n === 1 ? 'result' : 'results'}`
export const linksWord = (n: number): string => `${n} ${n === 1 ? 'link' : 'links'}`

/**
 * The floors of the page. The fifteen items keep the order of SOW 3; a floor only says which
 * question a run of them answers, in words a person outside the team can read. The test holds
 * the floors to every item, once, in order, so the page cannot leave a row out.
 */
export type ReadinessGroup = {
  /** The id of the floor. Never the id of an item or a result, because the page links to all three. */
  id: string
  /** The word in the row of stops. */
  stop: string
  title: string
  lede: string
  items: readonly string[]
}

export const READINESS_GROUPS: readonly ReadinessGroup[] = [
  {
    id: 'part-network',
    stop: 'The vault',
    title: 'The vault on the network.',
    lede: 'Does the vault stay where it is, and can anyone compare what runs there with the public source?',
    items: ['rent', 'release', 'current-version'],
  },
  {
    id: 'part-owners',
    stop: 'Owners',
    title: 'An owner in control.',
    lede: 'Can a person create a vault and stop it themselves, with a wallet or with only their device?',
    items: ['wallet-path', 'passkey-path'],
  },
  {
    id: 'part-operations',
    stop: 'Keys and running',
    title: 'Keys and daily running.',
    lede: 'Who holds which key, how we hear that something happened, and what we do when it goes wrong.',
    items: ['keys', 'monitoring-hosting', 'broadcast', 'runbooks'],
  },
  {
    id: 'part-public',
    stop: 'Public and legal',
    title: 'What we say in public.',
    lede: 'Our accounts say whose they are, and a person can read the terms before any money goes in.',
    items: ['identity-copy', 'legal'],
  },
  {
    id: 'part-assurance',
    stop: 'Our own checks',
    title: 'Checked by ourselves.',
    lede: 'What we can test without an outside party, what an auditor asks for before starting, and a kept copy of every transaction we point to.',
    items: ['assurance', 'audit-package', 'archive'],
  },
  {
    id: 'part-audit',
    stop: 'External audit',
    title: 'Checked by someone else.',
    lede: 'The one item that stays open. It is listed with its plan, not with a date.',
    items: ['external-audit'],
  },
]

/** The items of a floor, read from the checklist by id. */
export const groupItems = (group: ReadinessGroup, items: readonly ReadinessItem[] = READINESS_ITEMS): ReadinessItem[] =>
  group.items.flatMap((id) => items.filter((i) => i.id === id))

/** The page's own sentences. */
export const READINESS_PAGE = {
  meta: {
    title: 'Stellar Mainnet Readiness Checklist | A-Identity',
    description:
      'Every gap between a deployed vault and a launch on Stellar mainnet, one row per item: done with a link to the result, in progress with what is missing, and the external audit open with its plan.',
    canonical: 'https://a-identity.xyz/stellar/readiness',
  },
  back: { to: '/proof/stellar', label: 'Payments on Stellar' },
  title: 'Mainnet Readiness Checklist',
  lede: 'What stands between a vault on Stellar mainnet, where the money is real, and a launch a customer can trust with money. A row is marked done only when its link opens the result.',
  /** After the date. A status is a person's reading on that day, and the page says so. */
  byHand: 'Every status is set by hand with each release. Nothing on this page is read live.',
  figures: 'The checklist in numbers',
  readStop: 'How to read',
  readTitle: 'How to read this page.',
  readRule: 'An item is done only when every result it names is done.',
  readLinks: 'Every evidence link opens in a new tab, without an account or a wallet, and carries one line that says what you should see.',
  noAudit: 'The contract has had no third-party audit; that is the last row.',
  proofLink: { to: '/proof/stellar', label: 'Payments and vault state on the proof page' },
  devTitle: 'For developers',
  call: {
    title: 'See the payments behind it.',
    text: 'Every payment on Stellar, with a receipt anyone can open.',
    to: '/proof/stellar',
    label: 'Open the Stellar record',
    second: { href: '/contact', label: 'Talk to us' },
  },
} as const

/** The three figures at the top: items by status, with the same count by result under each. */
export function readinessFigures(counts: { items: ReadinessCounts; results: ReadinessCounts }) {
  return [
    {
      value: counts.items.done,
      label: `of ${counts.items.total} items done`,
      note: `${counts.results.done} of ${resultsWord(counts.results.total)} done`,
    },
    { value: counts.items.inProgress, label: 'items in progress', note: `${resultsWord(counts.results.inProgress)} in progress` },
    { value: counts.items.open, label: 'items open, the external audit among them', note: `${resultsWord(counts.results.open)} open` },
  ] as const
}

/** The words of the third-sprint floor on /proof/stellar. */
export const SOW3_BLOCK = {
  /** The address reports already link to. */
  id: 'sow3-evidence',
  stop: 'Third sprint',
  title: 'The third Stellar sprint.',
  /** The name a reviewer looks for. */
  name: 'SoW 3 evidence',
  links: 'Every link opens in a new tab without an account or a wallet. A status here is reviewed by hand with each release, not read from the ledger.',
  open: { to: '/stellar/readiness', label: 'Open the readiness checklist' },
  devTitle: 'For developers',
} as const

/** Under the heading: what the floor is, and the day its statuses were set. */
export const sow3Lede = (reviewed: string): string =>
  `The three deliverables of the third Stellar sprint, each with its status on ${longDate(reviewed)} and the links that show it.`

/**
 * The D3 line, counted from the checklist. The external audit is the one item that stays open,
 * so the items that can be done are one fewer than the items there are.
 */
export function d3Words(counts: { items: ReadinessCounts; results: ReadinessCounts }): string {
  return `Today: ${counts.items.done} of ${counts.items.total - 1} items done, counted from the checklist itself. By result: ${counts.results.done} of ${counts.results.total} done, ${counts.results.inProgress} in progress, ${counts.results.open} open.`
}
