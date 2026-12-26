import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { LookupAddress } from 'node:dns'
import { preflight, safeHttpsGet } from './safe-get.js'

type Answer = { err?: NodeJS.ErrnoException; addresses?: LookupAddress[] }
const resolver = (answer: Answer) => (_host: string, _opts: unknown, cb: (err: NodeJS.ErrnoException | null, a: LookupAddress[]) => void) =>
  cb(answer.err ?? null, answer.addresses ?? [])

test('preflight: https on 443 with a domain name, nothing else', () => {
  assert.ok('url' in preflight('https://seller.example/api/tool'))
  assert.ok('url' in preflight('https://seller.example:443/api/tool'))
  for (const bad of ['http://seller.example/', 'https://seller.example:8443/', 'https://user:pw@seller.example/', 'https://127.0.0.1/', 'https://[::1]/', 'https://localhost/', 'https://box.internal/', 'https://printer.local/', 'https://intranet/', 'not a url']) {
    assert.ok('refused' in preflight(bad), bad)
  }
})

test('safeHttpsGet: a rebinding answer stops the request inside the connection, before any byte is sent', async () => {
  // A real https.request with a resolver that answers a private address: the refusal has to
  // come from the connect-time lookup, because the URL itself passes every screen.
  const out = await safeHttpsGet('https://rebind.example/pay', 'application/json', resolver({ addresses: [{ address: '169.254.169.254', family: 4 }] }))
  assert.deepEqual(out, { refused: 'That link resolves to a private network, so it is not read.' })
})

test('safeHttpsGet: a refused URL never reaches the resolver', async () => {
  let asked = false
  const out = await safeHttpsGet('http://seller.example/', 'application/json', (_h, _o, cb) => {
    asked = true
    cb(null, [{ address: '93.184.216.34', family: 4 }])
  })
  assert.ok('refused' in out)
  assert.equal(asked, false)
})
