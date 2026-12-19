/**
 * Which /check?q= links move to /check/algorand: the two shapes only the Algorand check reads.
 * The rest is what the per-chain check reads, and moving any of it would break a good link.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isAlgorandQuery } from './check-query.ts'

const ALGORAND_ADDRESS = 'WHZ74ZGNGZGAVEQZTHESENVP5RTHMEQ4BOUKF7UHWOADQMKXDKAK3FESJE'

test('an Algorand address or a bare domain goes to the Algorand check', () => {
  for (const q of [ALGORAND_ADDRESS, 'onestepchess.xyz', 'www.onestepchess.xyz', 'OneStepChess.xyz']) {
    assert.equal(isAlgorandQuery(q), true, q)
  }
})

test('what the per-chain check reads stays on /check', () => {
  for (const q of [
    '0xA913C4C2F28AA7b0B15A7C6008a6e19Ff8Bf85c0',
    '#1259',
    'agent #1259',
    'eip155:42161:8004/1259',
    'https://a-identity.xyz/api/x402/tools/verify_agent',
    'https://onestepchess.xyz',
  ]) {
    assert.equal(isAlgorandQuery(q), false, q)
  }
})

test('anything that is neither shape stays, so /check can say what it needs', () => {
  for (const q of ['', 'hello', '1.5', ALGORAND_ADDRESS.slice(1), `${ALGORAND_ADDRESS}A`, ALGORAND_ADDRESS.toLowerCase(), 'onestepchess.xyz/pay', 'two words.xyz']) {
    assert.equal(isAlgorandQuery(q), false, q || '(empty)')
  }
})
