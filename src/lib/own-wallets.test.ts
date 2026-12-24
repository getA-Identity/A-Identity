import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ARC_LEDGER_KEYS, ARC_LEDGER_RETIRED } from './arc-ledger.ts'
import { gaveUp, isOurWallet } from './own-wallets.ts'

test('an address we gave up is found in any case and is never ours', () => {
  assert.ok(ARC_LEDGER_RETIRED.length > 0)
  for (const r of ARC_LEDGER_RETIRED) {
    assert.equal(gaveUp(r.address.toUpperCase().replace('0X', '0x'))?.retiredOn, r.retiredOn)
    assert.equal(isOurWallet(r.address), false)
  }
})

test('our own wallets are ours, and nobody else is', () => {
  for (const key of Object.values(ARC_LEDGER_KEYS).flat()) assert.equal(isOurWallet(key.toUpperCase().replace('0X', '0x')), true, key)
  for (const other of [null, undefined, '', '0x000000000000000000000000000000000000dead']) {
    assert.equal(isOurWallet(other), false)
    assert.equal(gaveUp(other), null)
  }
})
