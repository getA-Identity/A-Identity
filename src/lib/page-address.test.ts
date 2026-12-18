/**
 * What analytics may see of a page address (page-address.ts). The first test is the promise made
 * in analytics.ts and on /privacy: what someone looks up, opens or signs in with stays with us.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publicAddress } from './page-address.ts'

const SITE = 'https://a-identity.xyz'

test('what a visitor looked up, opened or signed in with is not in the reported address', () => {
  for (const query of [
    'q=0x1111111111111111111111111111111111111111',
    'q=someone@example.com',
    'network=eip155:5042002&contract=0x2222222222222222222222222222222222222222&flow=abc',
    'vault=someone.testnet',
    'token=a-one-time-sign-in-code',
    'tab=hire&agent=41&service=7',
    'a_parameter_nobody_has_added_yet=1',
  ]) {
    assert.equal(publicAddress(`${SITE}/check/arbitrum?${query}#section`), `${SITE}/check/arbitrum`, query)
  }
})

test('the campaign tags of a link we shared survive, and nothing else beside them does', () => {
  assert.equal(
    publicAddress(`${SITE}/?q=0x1111&utm_source=x&utm_medium=post&ref=1&utm_campaign=arc`),
    `${SITE}/?utm_source=x&utm_medium=post&utm_campaign=arc`,
  )
  assert.equal(publicAddress(`${SITE}/stats?utm_source=`), `${SITE}/stats`, 'an empty tag says nothing')
})

test('a referrer keeps its site and path, and no referrer stays empty', () => {
  assert.equal(publicAddress('https://example.com/search?q=secret'), 'https://example.com/search')
  assert.equal(publicAddress(''), '')
  assert.equal(publicAddress('not an address'), '')
})
