import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findLookalikePayee, looksLikeAddress } from './payee-lookalike.js'

/**
 * Three addresses of each kind, all made from fixed bytes, so nobody holds a key for them:
 * a payee the owner knows, its twin with the same visible ends, and an unrelated one.
 */
const EVM = {
  known: '0x1a2B3c4D5e6F708192a3B4c5D6e7F8091a2bf809',
  twin: '0x1a2b00000000000000000000000000000000f809',
  other: '0x1a2b00000000000000000000000000000000f80a',
}
const STELLAR = {
  known: 'GAIRCEIRCEIRCEIRCEAQAAAACEIRCEIRCEIRCEIRCEIRCEIRCEIRDSE2',
  twin: 'GAIRCEIRCEIRCEIRCERBIAIACEIRCEIRCEIRCEIRCEIRCEIRCEIRDSE2',
  other: 'GAIRCEIRCEIRCEIRCEBQAAAACEIRCEIRCEIRCEIRCEIRCEIRCEIRC6CB',
}
const ALGORAND = {
  known: 'CEIRCEIRCEIRCEIRAEAAAAARCEIRCEIRCEIRCEIRCEIRCEIRCEIX7JSTXE',
  twin: 'CEIRCEIRCEIRCEIREQ2QMAARCEIRCEIRCEIRCEIRCEIRCEIRCEIQVRSTXE',
  other: 'CEIRCEIRCEIRCEIRAMAAAAARCEIRCEIRCEIRCEIRCEIRCEIRCEIS347YMU',
}

test('an address with the same first and last characters as a known payee is a look-alike', () => {
  for (const { known, twin } of [EVM, STELLAR, ALGORAND]) {
    assert.equal(looksLikeAddress(twin, known), true, `${twin} reads like ${known}`)
    assert.equal(findLookalikePayee(twin, [EVM.other, known]), known, 'and the answer names the payee it imitates')
  }
})

test('one different character inside the visible ends is a different address', () => {
  for (const { known, other } of [EVM, STELLAR, ALGORAND]) {
    assert.equal(looksLikeAddress(other, known), false)
    assert.equal(findLookalikePayee(other, [known]), null)
  }
})

test('a payee already on the list is never a look-alike, whatever the letter case', () => {
  const lower = EVM.known.toLowerCase()
  assert.equal(looksLikeAddress(lower, EVM.known), false, 'the same EVM address in another case is the same address')
  assert.equal(findLookalikePayee(lower, [EVM.twin, EVM.known]), null, 'even when the list also holds its twin')
})

test('addresses of different kinds, and text that is not an address, never match', () => {
  assert.equal(looksLikeAddress(STELLAR.twin, ALGORAND.known), false)
  for (const bad of ['', '0x1a2bf809', 'merchant.example', `${STELLAR.twin.slice(0, -1)}3`]) {
    assert.equal(looksLikeAddress(bad, EVM.known), false, bad)
    assert.equal(looksLikeAddress(bad, STELLAR.known), false, bad)
    assert.equal(findLookalikePayee(bad, [bad, EVM.known]), null, bad)
  }
  assert.equal(findLookalikePayee(EVM.twin, []), null)
})
