import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { handleRetiredRoutes, RETIRED_API_PATHS } from './retired-routes.js'
import type { RouteCtx } from './shared.js'

// http.ts boots a server on import unless this is set first (see LISTENER_ONLY there).
;(globalThis as Record<symbol, unknown>)[Symbol.for('a-identity.http.listener-only')] = true
const { requestListener } = await import('../http.js')

const GONE = { error: 'gone', message: 'This endpoint is no longer offered.' }

function call(method: string, path: string) {
  const out: { status?: number; type?: string; body?: unknown } = {}
  const res = {
    writeHead(status: number, headers: Record<string, string>) {
      out.status = status
      out.type = headers['Content-Type']
      return this
    },
    end: (payload: string) => {
      out.body = JSON.parse(payload)
    },
  }
  const ctx: RouteCtx = { req: { method, headers: {} } as never, res: res as never, url: new URL(`http://localhost${path}`), caller: null, callerId: undefined }
  return { handled: handleRetiredRoutes(ctx), ...out }
}

test('every path that is no longer offered answers 410 with one JSON body, for any method and any query', () => {
  assert.deepEqual([...RETIRED_API_PATHS].sort(), ['/api/arc/session-key-demo', '/api/near/check', '/api/near/x402/check', '/api/stellar/soroswap/quote'])
  for (const path of RETIRED_API_PATHS) {
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE']) {
      for (const query of ['', '?account=demo-shop.testnet']) {
        assert.deepEqual(call(method, path + query), { handled: true, status: 410, type: 'application/json', body: GONE }, `${method} ${path}${query}`)
      }
    }
  }
})

test('a path beside a retired one is left to the other routes', () => {
  for (const path of ['/', '/api/near', '/api/near/check/more', '/api/algorand/check', '/api/stellar/vaults', '/mcp']) {
    assert.deepEqual(call('GET', path), { handled: false }, path)
  }
})

test('the server answers a retired path before it asks for a session, with the CORS headers every route has', async () => {
  const server = http.createServer(requestListener)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  try {
    for (const path of RETIRED_API_PATHS) {
      for (const method of ['GET', 'POST']) {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { origin: 'https://example.com' } })
        assert.equal(res.status, 410, `${method} ${path}`)
        assert.ok(res.headers.get('access-control-allow-origin'), `${method} ${path}`)
        assert.deepEqual(await res.json(), GONE)
      }
    }
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
