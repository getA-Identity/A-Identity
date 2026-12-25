/**
 * The Mainnet Readiness Checklist, held to the rule the page exists for: a row says done only
 * when a link shows the result. SOW 3 scores the whole deliverable zero for one done mark without
 * a working link, so the shape of every claim is checked here; whether a link opens and shows
 * what its caption says is checked by a person, row by row.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  LAST_REVIEWED,
  READINESS_ITEMS,
  SOW3_DELIVERABLES,
  checklistComplete,
  itemStatus,
  readinessCounts,
  sitePath,
  type ReadinessEvidence,
  type ReadinessItem,
} from './stellar-readiness.ts'

const KINDS = ['tx', 'file', 'endpoint', 'page', 'run']
const STATUSES = ['done', 'in-progress', 'open']
const results = READINESS_ITEMS.flatMap((i) => i.results.map((r) => ({ item: i, result: r })))
const allLinks: { where: string; link: ReadinessEvidence }[] = [
  ...results.flatMap(({ result }) => result.evidence.map((link) => ({ where: result.id, link }))),
  ...SOW3_DELIVERABLES.flatMap((d) => d.links.map((link) => ({ where: d.id, link }))),
]

test('the checklist is the 14 items of SOW 3, D3, in order, then the external audit', () => {
  assert.deepEqual(
    READINESS_ITEMS.map((i) => i.id),
    [
      'rent',
      'release',
      'current-version',
      'wallet-path',
      'passkey-path',
      'keys',
      'monitoring-hosting',
      'broadcast',
      'runbooks',
      'identity-copy',
      'legal',
      'assurance',
      'audit-package',
      'archive',
      'external-audit',
    ],
  )
  assert.deepEqual(
    READINESS_ITEMS.map((i) => i.n),
    Array.from({ length: 15 }, (_, k) => k + 1),
  )
  for (const item of READINESS_ITEMS) {
    assert.ok(item.results.length > 0, `${item.id}: an item names at least one result`)
    assert.ok(item.title && item.description, `${item.id}: title and description`)
  }
  const ids = [...READINESS_ITEMS.map((i) => i.id), ...results.map((r) => r.result.id)]
  assert.equal(new Set(ids).size, ids.length, 'every id is unique, because the page links to rows by id')
})

test('a done row has at least one evidence link, and every row says what is missing or not shown', () => {
  for (const { result } of results) {
    assert.ok(STATUSES.includes(result.status), `${result.id}: status`)
    if (result.status === 'done') {
      assert.ok(result.evidence.length > 0, `${result.id}: done without an evidence link scores zero`)
    }
    assert.ok(result.note.trim().length > 0, `${result.id}: a note`)
  }
})

test('every link is https, has a known kind, and carries a one-line caption', () => {
  assert.ok(allLinks.length > 0)
  for (const { where, link } of allLinks) {
    const url = new URL(link.href)
    assert.equal(url.protocol, 'https:', `${where}: ${link.href}`)
    assert.ok(KINDS.includes(link.kind), `${where}: kind ${link.kind}`)
    assert.ok(link.label.trim() && link.caption.trim(), `${where}: label and caption`)
    assert.doesNotMatch(link.caption, /\n/, `${where}: the caption is one line`)
    // SOW 3, section 6: a repository citation points at a file, a directory or a release, never a commit.
    assert.doesNotMatch(link.href, /\/commit\/|\/blob\/[0-9a-f]{7,40}\//, `${where}: not a commit page`)
  }
})

test('a transaction link opens a mainnet transaction by its full hash', () => {
  const txs = allLinks.filter(({ link }) => link.kind === 'tx')
  assert.ok(txs.length >= 3, 'the three rent extensions')
  for (const { where, link } of txs) {
    assert.match(link.href, /^https:\/\/stellar\.expert\/explorer\/public\/tx\/[0-9a-f]{64}$/, `${where}: ${link.href}`)
  }
})

test('the external audit is the last row and it is open, with its plan', () => {
  const audit = READINESS_ITEMS[READINESS_ITEMS.length - 1]
  assert.equal(audit.id, 'external-audit')
  assert.equal(itemStatus(audit), 'open')
  for (const r of audit.results) {
    assert.equal(r.status, 'open', 'no row of the audit may read done or in progress')
    assert.match(r.note, /SCF Build Award/)
    assert.match(r.note, /Audit Bank/)
  }
})

test('an item is done only when every result in it is done, and the counts add up', () => {
  const item = (statuses: ReadinessItem['results'][number]['status'][]): ReadinessItem => ({
    n: 1,
    id: 'x',
    title: 'x',
    description: 'x',
    results: statuses.map((status, k) => ({ id: `x-${k}`, title: 'x', status, evidence: [], note: 'x' })),
  })
  assert.equal(itemStatus(item(['done', 'done'])), 'done')
  assert.equal(itemStatus(item(['done', 'in-progress'])), 'in-progress')
  assert.equal(itemStatus(item(['done', 'open'])), 'in-progress', 'one done result does not make the item done')
  assert.equal(itemStatus(item(['open', 'open'])), 'open')

  const c = readinessCounts()
  assert.equal(c.items.total, 15)
  assert.equal(c.items.done + c.items.inProgress + c.items.open, c.items.total)
  assert.equal(c.results.total, results.length)
  assert.equal(c.results.done + c.results.inProgress + c.results.open, c.results.total)
  assert.equal(c.results.done, results.filter((r) => r.result.status === 'done').length)
  // The audit never counts toward completeness, and never away from it.
  assert.equal(checklistComplete(), READINESS_ITEMS.slice(0, 14).every((i) => itemStatus(i) === 'done'))
})

test('the SOW 3 deliverables are D1, D2, D3, and a done one has a link', () => {
  assert.deepEqual(
    SOW3_DELIVERABLES.map((d) => d.id),
    ['D1', 'D2', 'D3'],
  )
  for (const d of SOW3_DELIVERABLES) {
    assert.ok(STATUSES.includes(d.status), `${d.id}: status`)
    assert.ok(d.links.length > 0, `${d.id}: at least one link`)
    assert.ok(d.caption.trim(), `${d.id}: caption`)
  }
  const d3 = SOW3_DELIVERABLES[2]
  assert.ok(
    d3.links.some((l) => l.href === 'https://a-identity.xyz/stellar/readiness'),
    'D3 links the checklist page',
  )
})

test('a link that leaves the site keeps its whole address, and a page of the site gives its path', () => {
  assert.equal(sitePath('https://a-identity.xyz/stellar/readiness'), '/stellar/readiness')
  assert.equal(sitePath('https://a-identity.xyz/terms#pilot-consent'), '/terms#pilot-consent')
  assert.equal(sitePath('https://github.com/getA-Identity/A-Identity/blob/main/README.md'), null)
  // The D3 card shows its links in the open and opens a page of this site in place. The spend
  // record is a file in the repository: cut down to a path it would be a dead link on the page.
  const d3 = SOW3_DELIVERABLES[2]
  const checklist = d3.links.find((l) => l.href.endsWith('/stellar/readiness'))
  const spend = d3.links.find((l) => l.href.includes('sow3-spend'))
  assert.equal(checklist && sitePath(checklist.href), '/stellar/readiness')
  assert.ok(spend, 'D3 links the spend record')
  assert.equal(sitePath(spend.href), null)
  assert.match(spend.href, /^https:\/\/github\.com\//)
})

test('the reviewed date is a real date, and the copy is plain ASCII', () => {
  assert.match(LAST_REVIEWED, /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(new Date(`${LAST_REVIEWED}T00:00:00Z`).toISOString().slice(0, 10), LAST_REVIEWED)
  const copy = JSON.stringify([READINESS_ITEMS, SOW3_DELIVERABLES])
  // JSON.stringify leaves non-ASCII characters as they are, so one curly quote or dash fails here.
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(copy, /[^\x00-\x7F]/, 'plain ASCII punctuation only')
})
