import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseCaip2,
  isValidCaip2,
  evmChainIdFromCaip2,
} from './caip.js'

test('parseCaip2 splits a valid EVM chain id', () => {
  assert.deepEqual(parseCaip2('eip155:5042002'), { namespace: 'eip155', reference: '5042002' })
})

// The parser is namespace-agnostic on purpose, so it is exercised with a namespace we
// do NOT ship a descriptor for. bip122 is a real CAIP-2 namespace and stands in for any
// future non-EVM chain: the parser must not need to know a chain to read its id.
test('parseCaip2 handles non-EVM references (Stellar label, unknown namespace)', () => {
  assert.deepEqual(parseCaip2('stellar:testnet'), { namespace: 'stellar', reference: 'testnet' })
  assert.deepEqual(parseCaip2('bip122:000000000019d6689c085ae165831e93'), {
    namespace: 'bip122',
    reference: '000000000019d6689c085ae165831e93',
  })
})

test('parseCaip2 rejects malformed ids', () => {
  assert.equal(parseCaip2('nocolon'), null)
  assert.equal(parseCaip2(':5042002'), null)
  assert.equal(parseCaip2('ab:1'), null) // namespace too short (min 3)
  assert.equal(parseCaip2('toolongns:1'), null) // namespace too long (max 8)
})

test('isValidCaip2 matches parseCaip2', () => {
  assert.equal(isValidCaip2('eip155:1'), true)
  assert.equal(isValidCaip2('bad'), false)
})

test('evmChainIdFromCaip2 extracts the numeric id, null for non-EVM', () => {
  assert.equal(evmChainIdFromCaip2('eip155:5042002'), 5042002)
  assert.equal(evmChainIdFromCaip2('stellar:testnet'), null)
  assert.equal(evmChainIdFromCaip2('eip155:notanumber'), null)
})
