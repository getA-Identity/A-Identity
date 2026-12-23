/**
 * The escrow lock: a hire already reads `funded` while its escrow is still locking on chain, so
 * a stored mark is what stops it from being released or refunded in the meantime.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { __resetPlatformStateForTests, createAgent, hireAgent, releaseTask, disputeTask, escrowLocking } from '../platform.js'

function seed() {
  const state = __resetPlatformStateForTests()
  const agent = createAgent({
    name: 'Translator', description: 'A worker seeded for an escrow lock test.', category: 'Translation',
    capabilities: [], permissions: {}, owner: 'operator@example.test',
  })
  agent.kya = 'verified'
  agent.services = [{ name: 'translation', priceUsd: 2, unit: 'per doc' }]
  return { state, agent }
}

test('escrow lock: a hire is marked while its escrow locks, and nothing settles it until the lock ends', async () => {
  const { state, agent } = seed()
  const client = 'client@example.test'
  // The code before the first await runs at once: the task is in the list, funded and marked.
  const hiring = hireAgent({ agentId: agent.id, service: 'translation', priceUsd: 2, description: 'x', client })
  const task = state.tasks[state.tasks.length - 1]
  assert.equal(task.status, 'funded')
  assert.equal(escrowLocking(task), true)
  // A lock can outlast any clock: however old its mark reads, the task is locking for as long
  // as this process is still running the lock.
  task.escrowLockingAt = new Date(Date.now() - 10 * 60_000).toISOString()
  assert.equal(escrowLocking(task), true)
  await hiring
  // The lock ended (here with no signer, so nothing was locked on chain): the mark is gone.
  assert.equal(task.escrowLockingAt, undefined)
  assert.equal(escrowLocking(task), false)

  // While a lock is running, neither way of settling goes through. Marked by hand here, so the
  // check does not depend on how long a lock happens to take.
  task.escrowLockingAt = new Date().toISOString()
  assert.match((await disputeTask(task.id, 'x', client) as { error: string }).error, /still locking/)
  assert.equal(task.status, 'funded')
  // An owner can still deliver by hand during a lock. The payment waits for the lock even so.
  task.status = 'delivered'
  assert.match((await releaseTask(task.id, {}, client) as { error: string }).error, /still locking/)
  assert.equal(task.status, 'delivered')
  task.status = 'funded'
  // A mark left behind by a process that ended mid-lock does not hold the task forever.
  task.escrowLockingAt = new Date(Date.now() - 10 * 60_000).toISOString()
  assert.equal(escrowLocking(task), false)
})
