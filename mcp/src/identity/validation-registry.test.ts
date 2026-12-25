import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readValidationOn } from './validation-registry.js'
import { CHAINS } from '../chains/index.js'

/**
 * The one thing this module exists to keep true: a chain that cannot anchor an attestation
 * must never answer with a count.
 *
 * Only the refusal paths are exercised here, and deliberately: they are the ones that are
 * pure. A real read needs an RPC, and a unit test that dials one is a unit test that fails
 * on a plane.
 */

test('a chain with no ValidationRegistry returns supported:false, never kyaCount:0', async () => {
  const without = CHAINS.find((c) => c.ecosystem === 'evm' && !c.contracts.validationRegistry)!
  const r = await readValidationOn(without.id, 7n)
  assert.equal(r.supported, false)
  assert.equal('kyaCount' in r, false, 'reporting zero would claim we looked and found nothing')
  assert.equal('validations' in r, false)
  if (r.supported) return
  assert.match(r.reason, /not the same as/i, 'the reason must say what the absence does NOT mean')
  assert.match(r.reason, /wired/i, 'the reason must say no registry is wired, not that none exists: a chain can carry one we have not wired')
  assert.equal(r.agentId, '7')
  assert.equal(r.chain, without.id)
})

test('an unknown chain is refused by name rather than defaulted to Arc', async () => {
  // Defaulting would read the RIGHT number off the WRONG chain: the same ERC-8004 token id
  // belongs to a different agent elsewhere, so a silent fallback is a wrong answer that
  // looks right.
  const r = await readValidationOn('not-a-chain', 1n)
  assert.equal(r.supported, false)
  if (r.supported) return
  assert.match(r.reason, /not in the chain registry/i)
  assert.equal(r.chain, 'not-a-chain')
})

test('a non-EVM chain is refused before any client is built', async () => {
  const nonEvm = CHAINS.find((c) => c.ecosystem !== 'evm')
  assert.ok(nonEvm, 'expected a non-EVM chain in the registry')
  const r = await readValidationOn(nonEvm!.id, 1n)
  assert.equal(r.supported, false)
  if (r.supported) return
  assert.match(r.reason, /EVM-only/i)
})
