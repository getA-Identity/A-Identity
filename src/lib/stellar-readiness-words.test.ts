/**
 * The words around the readiness checklist, held to the checklist: the floors of the page name
 * every item once and in the order of SOW 3, an address on the page means one thing, and a
 * sentence with a number in it is counted from the rows.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { READINESS_ITEMS, readinessCounts, type ReadinessItem, type ReadinessStatus } from './stellar-readiness.ts'
import {
  KIND_WORDS,
  READINESS_GROUPS,
  READINESS_PAGE,
  SOW3_BLOCK,
  STATUS_ORDER,
  STATUS_WORDS,
  d3Words,
  evidenceHeading,
  groupItems,
  longDate,
  progressWords,
  readinessFigures,
  resultCounts,
  sow3Lede,
} from './stellar-readiness-words.ts'

test('the floors of the page hold every item once, in the order of the checklist', () => {
  assert.deepEqual(
    READINESS_GROUPS.flatMap((g) => g.items),
    READINESS_ITEMS.map((i) => i.id),
  )
  assert.deepEqual(
    READINESS_GROUPS.flatMap((g) => groupItems(g).map((i) => i.n)),
    READINESS_ITEMS.map((i) => i.n),
  )
  // The external audit stands alone on the last floor, so no other item reads as part of it.
  assert.deepEqual(READINESS_GROUPS[READINESS_GROUPS.length - 1].items, ['external-audit'])
  for (const g of READINESS_GROUPS) assert.ok(g.stop && g.title && g.lede, `${g.id}: stop, title and lede`)
})

test('an address on the page is one thing: a floor, an item or a result', () => {
  const ids = [
    'how-to-read',
    ...READINESS_GROUPS.map((g) => g.id),
    ...READINESS_ITEMS.map((i) => i.id),
    ...READINESS_ITEMS.flatMap((i) => i.results.map((r) => r.id)),
  ]
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(SOW3_BLOCK.id, 'sow3-evidence', 'reports link to this address on /proof/stellar')
})

test('every status has its name and its rule, and only a done row calls its links evidence', () => {
  assert.deepEqual([...STATUS_ORDER], ['done', 'in-progress', 'open'])
  assert.deepEqual(
    STATUS_ORDER.map((s) => STATUS_WORDS[s].label),
    ['done', 'in progress', 'open'],
  )
  assert.match(STATUS_WORDS.done.rule, /A plan is never evidence\./)
  assert.match(STATUS_WORDS['in-progress'].rule, /the row says what is missing/)
  assert.match(STATUS_WORDS.open.rule, /No result yet/)
  assert.equal(evidenceHeading('done'), 'Evidence')
  for (const s of ['in-progress', 'open'] as ReadinessStatus[]) assert.equal(evidenceHeading(s), 'Where the result will be, not evidence yet')
  assert.deepEqual(Object.keys(KIND_WORDS).sort(), ['endpoint', 'file', 'page', 'run', 'tx'])
})

test('a sentence with a number in it is counted from the rows', () => {
  const item = (statuses: ReadinessStatus[]): ReadinessItem => ({
    n: 1,
    id: 'x',
    title: 'x',
    description: 'x',
    results: statuses.map((status, k) => ({ id: `x-${k}`, title: 'x', status, evidence: [], note: 'x' })),
  })
  assert.equal(progressWords(resultCounts(item(['done', 'done', 'done', 'in-progress', 'in-progress']))), '3 of 5 results done, 2 in progress.')
  assert.equal(progressWords(resultCounts(item(['open', 'open', 'open']))), '0 of 3 results done, 3 open.')
  assert.equal(progressWords(resultCounts(item(['done', 'in-progress', 'open']))), '1 of 3 results done, 1 in progress, 1 open.')
  assert.equal(progressWords(resultCounts(item(['done', 'done']))), '2 of 2 results done.')
  assert.equal(progressWords(resultCounts(item(['open']))), 'Its one result is not done.')
  assert.equal(progressWords(resultCounts(item(['in-progress']))), 'Its one result is not done.')
  assert.equal(progressWords(resultCounts(item(['done']))), 'Its one result is done.')

  const c = readinessCounts()
  for (const i of READINESS_ITEMS) {
    const r = resultCounts(i)
    assert.equal(r.done + r.inProgress + r.open, r.total, i.id)
    assert.equal(r.total, i.results.length, i.id)
  }
  const figures = readinessFigures(c)
  assert.deepEqual(
    figures.map((f) => f.value),
    [c.items.done, c.items.inProgress, c.items.open],
  )
  assert.equal(figures[0].label, `of ${c.items.total} items done`)
  assert.equal(figures[0].note, `${c.results.done} of ${c.results.total} results done`)
  // The audit is open by the checklist's own test, which is what lets the third figure name it.
  assert.ok(c.items.open >= 1)
  assert.match(figures[2].label, /the external audit among them/)

  // D3 on the proof page: the audit never counts toward the items that can be done.
  assert.equal(
    d3Words(c),
    `Today: ${c.items.done} of ${c.items.total - 1} items done, counted from the checklist itself. By result: ${c.results.done} of ${c.results.total} done, ${c.results.inProgress} in progress, ${c.results.open} open.`,
  )
})

test('a date is written out without moving the day, and the copy is plain ASCII', () => {
  assert.equal(longDate('2026-12-24'), '24 December 2026')
  assert.equal(longDate('2027-01-01'), '1 January 2027')
  assert.match(sow3Lede('2026-12-24'), /its status on 24 December 2026/)
  const copy = JSON.stringify([STATUS_WORDS, KIND_WORDS, READINESS_GROUPS, READINESS_PAGE, SOW3_BLOCK])
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(copy, /[^\x00-\x7F]/, 'plain ASCII punctuation only')
  // No price anywhere on the site, and the page never says the contract was audited.
  assert.doesNotMatch(copy, /\bUSD\b|\$\d/)
  assert.match(READINESS_PAGE.noAudit, /no third-party audit/)
  assert.match(READINESS_PAGE.byHand, /Nothing on this page is read live\./)
})
