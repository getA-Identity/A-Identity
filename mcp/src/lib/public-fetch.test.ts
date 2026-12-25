import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { LookupAddress } from 'node:dns'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { AGENT_DOCUMENT_MAX_BYTES, BodyTooLargeError, readTextBounded } from './bounded-body.js'
import { guardedLookup, guardedRequest, isBlockedIp, isOwnToolUrl, isReadableDocumentUrl, isSafePublicHttpUrl, publicFetch, publicTransport, type Resolver } from './public-fetch.js'

const answers = (...addresses: string[]): Resolver => (_host, _options, cb) => cb(null, addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })))

/** A server on this machine. guardedRequest reaches it by its IP literal, which is the URL
 *  screen's to refuse (publicFetch does) and is never looked up. */
async function withServer(handler: http.RequestListener, use: (base: string) => Promise<void>): Promise<void> {
  const server = http.createServer(handler)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  try {
    await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  } finally {
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
  }
}

type Answer = { err?: NodeJS.ErrnoException; addresses?: LookupAddress[] }
const resolver = (answer: Answer) => (_host: string, _opts: unknown, cb: (err: NodeJS.ErrnoException | null, a: LookupAddress[]) => void) =>
  cb(answer.err ?? null, answer.addresses ?? [])

function lookupWith(answer: Answer, options: unknown): Promise<{ err: NodeJS.ErrnoException | null; address?: unknown; family?: unknown }> {
  return new Promise((done) => {
    guardedLookup(resolver(answer))('seller.example', options, (err: NodeJS.ErrnoException | null, address?: unknown, family?: unknown) => done({ err, address, family }))
  })
}

test('addresses: only a public one is ever connected to', async (t) => {
  await t.test('isBlockedIp: every private, loopback, link-local, CGNAT, documentation and mapped range', () => {
    for (const ip of ['10.0.0.5', '127.0.0.1', '169.254.169.254', '172.20.1.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '198.18.0.1', '203.0.113.9', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:93.184.216.34', '2001:db8::1', 'not-an-ip']) {
      assert.equal(isBlockedIp(ip), true, ip)
    }
    for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700::1111']) assert.equal(isBlockedIp(ip), false, ip)
  })

  await t.test('guardedLookup: a name that resolves to ANY private address is refused, not just the first', async () => {
    const r = await lookupWith({ addresses: [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }] }, { all: true })
    assert.equal(r.err?.code, 'EBLOCKED')
  })

  await t.test('guardedLookup: public addresses are handed to the socket exactly as vetted', async () => {
    const one = await lookupWith({ addresses: [{ address: '93.184.216.34', family: 4 }] }, {})
    assert.equal(one.err, null)
    assert.equal(one.address, '93.184.216.34')
    assert.equal(one.family, 4)
    const all = await lookupWith({ addresses: [{ address: '93.184.216.34', family: 4 }, { address: '2606:4700::1111', family: 6 }] }, { all: true })
    assert.deepEqual(all.address, [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:4700::1111', family: 6 },
    ])
  })

  await t.test('guardedLookup: a name that does not resolve is an error, never an empty success', async () => {
    const r = await lookupWith({ addresses: [] }, {})
    assert.equal(r.err?.code, 'ENOTFOUND')
  })

  await t.test('the address a name resolves to is judged inside the connection, over http and https', async () => {
    let reached = 0
    await withServer((_req, res) => { reached++; res.end() }, async (base) => {
      const { port } = new URL(base)
      for (const url of [`http://seller.example:${port}/`, `https://seller.example:${port}/`]) {
        for (const found of [['127.0.0.1'], ['::1'], ['::ffff:127.0.0.1'], ['93.184.216.34', '127.0.0.1']]) {
          await assert.rejects(guardedRequest(new URL(url), {}, answers(...found)), { code: 'EBLOCKED' }, `${url} ${found}`)
        }
      }
    })
    assert.equal(reached, 0)
  })
})

test('URLs: a public host, and a document rather than a tool', async (t) => {
  await t.test('a public host is a domain name or a public address, however it is written', () => {
    for (const ok of ['https://seller.example/card.json', 'http://seller.example:8080/', 'https://seller.example./', 'https://1.2.3.4/x', 'https://[2606:4700::1111]/']) {
      assert.equal(isSafePublicHttpUrl(ok), true, ok)
    }
    for (const bad of [
      'http://localhost./', 'http://box.localhost/', 'http://box.internal./', 'http://printer.local/', 'http://intranet/', 'http://router.home.arpa/',
      'http://2130706433/', 'http://0x7f.1/', 'http://0/', 'http://198.18.0.1/', 'http://224.0.0.1/',
      'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://[::127.0.0.1]/', 'http://[fe90::1]/', 'http://[febf::1]/', 'http://[fec0::1]/',
      'http://[64:ff9b::a00:1]/', 'http://[2002:7f00:1::]/', 'http://[fd00::1]/', 'https://user:pw@seller.example/',
    ]) {
      assert.equal(isSafePublicHttpUrl(bad), false, bad)
    }
    assert.equal(isBlockedIp('fe80::1%en0'), true)
  })

  await t.test('our own registration files are documents, and our own tools are not', () => {
    for (const file of ['https://a-identity.xyz/', 'https://a-identity.xyz/.well-known/agent-card.json', 'https://a-identity.xyz/.well-known/stellar-8004.json', 'https://www.a-identity.xyz/llms.txt', 'https://a-identity-asp.onrender.com/']) {
      assert.equal(isReadableDocumentUrl(file), true, file)
    }
    for (const tool of [
      'https://a-identity-asp.onrender.com/tools/verify_agent?agentId=1', 'https://A-IDENTITY-ASP.onrender.com./tools/verify_agent', 'https://a-identity-backend.onrender.com/api/agent?q=1',
      'https://a-identity.xyz/asp/tools/verify_agent', 'https://a-identity.xyz/ASP/tools/verify_agent', 'https://a-identity.xyz/x/../asp/tools/verify_agent', 'https://a-identity.xyz/%61sp/tools/verify_agent',
      'https://a-identity.xyz//asp/tools/verify_agent', 'https://test.a-identity.xyz/api/agent?q=1', 'https://a-identity.xyz/mcp',
    ]) {
      assert.equal(isOwnToolUrl(tool), true, tool)
      assert.equal(isReadableDocumentUrl(tool), false, tool)
    }
    assert.equal(isOwnToolUrl('https://not-a-identity.xyz/api/agent'), false)
    assert.equal(isOwnToolUrl('https://staging.onrender.com/api/agent', { RENDER_EXTERNAL_HOSTNAME: 'staging.onrender.com' }), true)
  })

  await t.test('the site paths called tools are the ones vercel.json hands to a backend', () => {
    const { rewrites } = JSON.parse(readFileSync(new URL('../../../vercel.json', import.meta.url), 'utf8')) as { rewrites: { source: string; destination: string }[] }
    const proxied = rewrites.filter((r) => /^https?:/.test(r.destination))
    assert.ok(proxied.length >= 3)
    for (const r of proxied) {
      // The host's health line reads nothing, so it is the one proxied path left readable.
      assert.equal(isOwnToolUrl(`https://a-identity.xyz${r.source.replace(':path*', 'x')}`), r.source !== '/health', r.source)
      assert.equal(isOwnToolUrl(`${new URL(r.destination).origin}/x`), true, r.destination)
    }
  })
})

test('requests: publicFetch reads like fetch', async (t) => {
  await t.test('publicFetch sends nothing for a URL it does not read, and only ever sends a GET', async () => {
    const real = publicTransport.request
    const sent: string[] = []
    publicTransport.request = async (url) => {
      sent.push(url.href)
      return Response.json({})
    }
    try {
      for (const bad of ['http://127.0.0.1/', 'http://[::]/', 'ftp://seller.example/', 'not a url', 'https://a-identity.xyz/api/agent?q=1']) await assert.rejects(publicFetch(bad), TypeError, bad)
      await assert.rejects(publicFetch('https://seller.example/', { method: 'POST' }), TypeError)
      assert.deepEqual(sent, [])
      assert.equal((await publicFetch('https://seller.example/card.json')).ok, true)
      assert.deepEqual(sent, ['https://seller.example/card.json'])
    } finally {
      publicTransport.request = real
    }
  })

  await t.test('an answer reads as it does from fetch: status, headers, encodings and size', async () => {
    const large = JSON.stringify({ name: 'large', padding: 'x'.repeat(300_000) })
    const seen: http.IncomingHttpHeaders[] = []
    await withServer((req, res) => {
      seen.push(req.headers)
      if (req.url === '/gzip') return void res.writeHead(200, { 'content-encoding': 'gzip', 'content-type': 'application/json' }).end(gzipSync(large))
      if (req.url === '/bomb') return void res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('x'.repeat(8 * AGENT_DOCUMENT_MAX_BYTES)))
      if (req.url === '/broken') return void res.writeHead(200, { 'content-encoding': 'gzip' }).end('not gzip')
      if (req.url === '/empty') return void res.writeHead(204).end()
      if (req.url === '/moved') return void res.writeHead(302, { location: '/plain' }).end()
      if (req.url === '/missing') return void res.writeHead(404).end('no')
      res.end(large)
    }, async (base) => {
      const get = (path: string, init?: RequestInit) => guardedRequest(new URL(base + path), init)
      assert.equal(await readTextBounded(await get('/plain', { headers: { accept: 'application/json', 'signature-agent': 'us' } }), AGENT_DOCUMENT_MAX_BYTES), large)
      assert.equal(seen[0].accept, 'application/json')
      assert.equal(seen[0]['signature-agent'], 'us')
      const zipped = await get('/gzip')
      assert.equal(zipped.headers.get('content-type'), 'application/json')
      assert.equal(await readTextBounded(zipped, AGENT_DOCUMENT_MAX_BYTES), large)
      // The size limit counts what the document decodes to, not what crossed the network.
      await assert.rejects(readTextBounded(await get('/bomb'), AGENT_DOCUMENT_MAX_BYTES), BodyTooLargeError)
      await assert.rejects(async () => readTextBounded(await get('/broken'), AGENT_DOCUMENT_MAX_BYTES))
      assert.equal((await get('/empty')).status, 204)
      assert.equal((await get('/missing')).status, 404)
      await assert.rejects(get('/moved', { redirect: 'error' }), TypeError)
      await assert.rejects(get('/moved'), TypeError)
      assert.equal((await get('/moved', { redirect: 'manual' })).status, 302)
    })
    assert.ok(!seen.some((h) => h['signature-agent'] && h.accept !== 'application/json'))
  })

  await t.test("the caller's timeout covers a silent host and a body that never ends", async () => {
    await withServer((req, res) => {
      if (req.url === '/slow-body') res.write('{"name":')
      if (req.url === '/switch') res.socket?.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n')
    }, async (base) => {
      await assert.rejects(guardedRequest(new URL(`${base}/silent`), { signal: AbortSignal.timeout(100) }))
      await assert.rejects(guardedRequest(new URL(`${base}/switch`), { signal: AbortSignal.timeout(5000) }), TypeError)
      const started = await guardedRequest(new URL(`${base}/slow-body`), { signal: AbortSignal.timeout(200) })
      await assert.rejects(readTextBounded(started, AGENT_DOCUMENT_MAX_BYTES))
    })
  })
})

test('every reader of an address an agent or a merchant names goes through publicFetch', () => {
  for (const file of ['identity/erc8004.ts', 'marketplace/commerce.ts', 'asp/tools.ts', 'http/guardrail-routes.ts', 'chains/stellar/stellar8004.ts']) {
    const code = readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    assert.match(code, /\bpublicFetch\b/, file)
    assert.doesNotMatch(code, /(?<![\w.])fetch\(|globalThis\.fetch\(|\?\? (?:globalThis\.)?fetch\b/, `${file} calls fetch directly`)
  }
})
