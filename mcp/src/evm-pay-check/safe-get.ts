/**
 * GET a link a stranger pasted, without letting it reach this server's own network.
 *
 * The pay check reads the 402 challenge behind an x402 link, which means this server makes a
 * request to a URL it did not choose. Screening the URL's host and then handing it to fetch
 * leaves a window: the name can resolve to a public address when checked and a private one
 * when connected (DNS rebinding). So the screen runs INSIDE the connection's own lookup, on
 * every address the resolver returns, and the socket only ever connects to an address that
 * passed. Nothing is checked in one place and used in another.
 *
 * Also: https on port 443 only, no credentials in the URL, no IP literals, no redirects
 * followed, GET with no body and no forwarded headers, 8 s to answer, 64 KiB of body at most.
 */
import https from 'node:https'
import { isIP } from 'node:net'
import { guardedLookup, isSafePublicHttpUrl, type Resolver } from '../lib/public-fetch.js'

const MAX_BYTES = 64 * 1024
const SOCKET_MS = 8000
const OVERALL_MS = 9000
const USER_AGENT = 'A-Identity pay check (+https://a-identity.xyz/check/robinhood)'

export type Fetched = { status: number; headers: Headers; body: string }
export type Refused = { refused: string }

/** The URL-level screen, before any network. Pure. */
export function preflight(raw: string): { url: URL } | Refused {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { refused: 'That is not a link we can read.' }
  }
  if (url.protocol !== 'https:') return { refused: 'Only https links are read.' }
  if (url.username || url.password) return { refused: 'Links with credentials in them are not read.' }
  if (url.port && url.port !== '443') return { refused: 'Only links on the standard https port are read.' }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (isIP(host)) return { refused: 'Links to a bare IP address are not read. Paste the link with its domain name.' }
  if (host === 'localhost' || /\.(localhost|local|internal|onion)$/.test(host) || !host.includes('.')) {
    return { refused: 'That link points at a private network, so it is not read.' }
  }
  if (!isSafePublicHttpUrl(url.toString())) return { refused: 'That link points at a private network, so it is not read.' }
  return { url }
}

/** One screened GET. Never throws: every failure is a sentence a person can act on. */
export function safeHttpsGet(raw: string, accept: string, resolve?: Resolver): Promise<Fetched | Refused> {
  const pf = preflight(raw)
  if ('refused' in pf) return Promise.resolve(pf)
  return new Promise((done) => {
    let settled = false
    const finish = (v: Fetched | Refused) => {
      if (settled) return
      settled = true
      clearTimeout(overall)
      done(v)
    }
    const req = https.request(
      pf.url,
      { method: 'GET', agent: false, lookup: guardedLookup(resolve) as never, headers: { accept, 'user-agent': USER_AGENT }, maxHeaderSize: 32 * 1024, timeout: SOCKET_MS },
      (res) => {
        const headers = new Headers()
        for (const [k, v] of Object.entries(res.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v))
        const status = res.statusCode ?? 0
        if (status >= 300 && status < 400) {
          // Never followed: a redirect is where a screened public URL becomes an internal one.
          res.resume()
          return finish({ status, headers, body: '' })
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > MAX_BYTES) {
            req.destroy()
            finish({ refused: 'That link answered with more than 64 KB, which is not a payment request.' })
          } else chunks.push(c)
        })
        res.on('end', () => finish({ status, headers, body: Buffer.concat(chunks).toString('utf8') }))
        res.on('error', () => finish({ refused: 'The link could not be read.' }))
      },
    )
    const overall = setTimeout(() => {
      req.destroy()
      finish({ refused: 'The link did not answer within 8 seconds.' })
    }, OVERALL_MS)
    req.on('timeout', () => {
      req.destroy()
      finish({ refused: 'The link did not answer within 8 seconds.' })
    })
    req.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code === 'EBLOCKED') finish({ refused: 'That link resolves to a private network, so it is not read.' })
      else if (e.code === 'ENOTFOUND') finish({ refused: `${pf.url.hostname} does not resolve.` })
      else finish({ refused: 'The link could not be reached.' })
    })
    req.end()
  })
}
