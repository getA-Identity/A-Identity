/**
 * The one way this server reads a document at an address somebody else chose: an agent's
 * registration file, its public endpoint, a merchant's card, a manifest link.
 *
 * Two questions, asked in the two places they can be answered:
 *   - the URL itself, before any network: http(s), a public host, and not one of our own tools
 *     (isReadableDocumentUrl);
 *   - the address the name resolves to, inside the connection's own lookup, on every address the
 *     resolver returns. The socket only connects to an address that passed, so nothing is checked
 *     in one place and used in another.
 *
 * publicFetch is shaped like fetch, so a caller keeps its own timeout, its own size limit
 * (bounded-body.ts) and its own reading of the answer. It never follows a redirect.
 */
import http from 'node:http'
import https from 'node:https'
import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { BlockList, isIP } from 'node:net'
import { pipeline, Readable } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'

const USER_AGENT = 'A-Identity (+https://a-identity.xyz)'
/** For a caller that passes no signal of its own. */
const DEFAULT_TIMEOUT_MS = 15_000

// -- addresses -------------------------------------------------------------------------

/**
 * Every range a public web server cannot legitimately live in, one list per family. Two lists,
 * not one: a BlockList checks an IPv4 address against its IPv6 rules too, as ::ffff:a.b.c.d,
 * so a single list holding the mapped range would refuse every IPv4 address there is.
 */
const BLOCKED_V4 = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) BLOCKED_V4.addSubnet(net, prefix, 'ipv4')
/** The ranges that carry an IPv4 address inside them (mapped, compatible, NAT64, 6to4, Teredo)
 *  are refused whole: a public host has an address of its own. */
const BLOCKED_V6 = new BlockList()
for (const [net, prefix] of [
  ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23],
  ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) BLOCKED_V6.addSubnet(net, prefix, 'ipv6')

/** True for anything that is not a public unicast address, including anything unparseable. Pure. */
export function isBlockedIp(ip: string): boolean {
  // A zone ("%en0") only ever names a link on this machine.
  if (ip.includes('%')) return true
  const v = isIP(ip)
  if (v === 4) return BLOCKED_V4.check(ip, 'ipv4')
  if (v === 6) return BLOCKED_V6.check(ip, 'ipv6')
  return true
}

export type Resolver = (hostname: string, options: { all: true; verbatim: true }, callback: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void

/**
 * A `lookup` for http(s).request that refuses the connection when ANY resolved address is
 * blocked, and otherwise hands the socket exactly the addresses it vetted. Honors
 * `options.all`, which Node's happy-eyeballs connect asks for.
 */
export function guardedLookup(resolve: Resolver = dnsLookup as unknown as Resolver) {
  return (hostname: string, options: unknown, callback?: unknown) => {
    const cb = (typeof options === 'function' ? options : callback) as (err: NodeJS.ErrnoException | null, address?: string | LookupAddress[], family?: number) => void
    const wantAll = typeof options === 'object' && options !== null && (options as { all?: boolean }).all === true
    resolve(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) return cb(err)
      if (!addresses?.length) {
        const e: NodeJS.ErrnoException = new Error(`${hostname} does not resolve`)
        e.code = 'ENOTFOUND'
        return cb(e)
      }
      if (addresses.some((a) => isBlockedIp(a.address))) {
        const e: NodeJS.ErrnoException = new Error(`${hostname} resolves to a non-public address`)
        e.code = 'EBLOCKED'
        return cb(e)
      }
      if (wantAll) return cb(null, addresses)
      cb(null, addresses[0].address, addresses[0].family)
    })
  }
}

// -- URLs ------------------------------------------------------------------------------

/** A URL's host as the rules below compare it: lower case, no brackets, no root dot. */
const hostOf = (u: URL): string => u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')

/**
 * An http(s) URL whose host could be a public one. This looks at the text alone; the address a
 * name resolves to is checked when the connection is made (guardedLookup). Pure.
 */
export function isSafePublicHttpUrl(raw: string): boolean {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
  if (u.username || u.password) return false
  const host = hostOf(u)
  if (isIP(host)) return !isBlockedIp(host)
  // A name with no dot is resolved on the local network, never on the public one.
  return host.includes('.') && !/\.(localhost|local|internal|home\.arpa|onion)$/.test(host)
}

const SITE_HOST = 'a-identity.xyz'
/** The site's path prefixes that vercel.json hands to a backend. The rest of the site is files. */
const SITE_TOOL_PATHS = ['api', 'asp', 'mcp']
const TOOL_HOSTS = ['a-identity-backend.onrender.com', 'a-identity-asp.onrender.com']

/**
 * Whether a URL is one of our own tools rather than a document. Our own agents keep their
 * registration files on the site, so those stay readable; a tool is not a registration file, and
 * reading one as if it were would have this server call itself. Pure.
 */
export function isOwnToolUrl(raw: string, env: NodeJS.ProcessEnv = process.env): boolean {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  const host = hostOf(u)
  // The root of a tool host is its service card, which reads nothing.
  if (TOOL_HOSTS.includes(host) || (env.RENDER_EXTERNAL_HOSTNAME && host === env.RENDER_EXTERNAL_HOSTNAME.toLowerCase())) return u.pathname !== '/'
  if (host !== SITE_HOST && !host.endsWith(`.${SITE_HOST}`)) return false
  // No file of ours has an escape or an empty segment in its path, and either can be read as
  // another path further along.
  if (/%|\/\//.test(u.pathname)) return true
  return SITE_TOOL_PATHS.includes(u.pathname.split('/')[1].toLowerCase())
}

/** Whether publicFetch will ask for this URL at all. Pure. */
export const isReadableDocumentUrl = (raw: string): boolean => isSafePublicHttpUrl(raw) && !isOwnToolUrl(raw)

// -- the request -----------------------------------------------------------------------

const NULL_BODY = new Set([204, 205, 304])

const decoderFor = (encoding: string | undefined) => {
  switch (encoding?.trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip':
      return createGunzip()
    case 'deflate':
      return createInflate()
    case 'br':
      return createBrotliDecompress()
    default:
      return null
  }
}

/** One GET whose socket can only connect to an address guardedLookup passed. The URL is the
 *  caller's to have screened: an IP literal is never looked up. */
export function guardedRequest(url: URL, init: RequestInit = {}, resolve?: Resolver): Promise<Response> {
  return new Promise((done, fail) => {
    const headers = new Headers(init.headers)
    if (!headers.has('accept')) headers.set('accept', '*/*')
    if (!headers.has('user-agent')) headers.set('user-agent', USER_AGENT)
    headers.set('accept-encoding', 'gzip, deflate, br')
    const req = (url.protocol === 'https:' ? https : http).request(
      url,
      {
        method: 'GET',
        // A connection of its own: a pooled one could have been opened by anybody's rules.
        agent: false,
        lookup: guardedLookup(resolve) as never,
        headers: Object.fromEntries(headers),
        maxHeaderSize: 32 * 1024,
        signal: init.signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      },
      (res) => {
        const status = res.statusCode ?? 0
        const redirect = status >= 300 && status < 400 && status !== 304
        if (redirect && init.redirect !== 'manual') {
          res.destroy()
          return fail(new TypeError('the address answered with a redirect, which is not followed'))
        }
        try {
          const out = new Headers()
          for (const [k, v] of Object.entries(res.headers)) if (v != null) out.set(k, Array.isArray(v) ? v.join(', ') : String(v))
          if (redirect || NULL_BODY.has(status)) {
            res.destroy()
            return done(new Response(null, { status, headers: out }))
          }
          const decoder = decoderFor(res.headers['content-encoding'])
          // A failure of either half reaches the reader through the decoder's own error.
          const body: Readable = decoder ? pipeline(res, decoder, () => {}) : res
          done(new Response(Readable.toWeb(body) as unknown as ReadableStream<Uint8Array>, { status, headers: out }))
        } catch (e) {
          // A status or a header the Response constructor will not hold.
          res.destroy()
          fail(e)
        }
      },
    )
    req.on('error', fail)
    // Some answers (a 101 nobody asked for) end the request with neither a response nor an error.
    // After either of those this changes nothing.
    req.on('close', () => fail(new TypeError('the connection closed without an answer')))
    req.end()
  })
}

/** What publicFetch sends with. A test puts its own answer here, and no socket is opened. */
export const publicTransport: { request: (url: URL, init: RequestInit) => Promise<Response> } = { request: guardedRequest }

/**
 * `fetch`, for a GET to an address somebody else chose. It rejects, as fetch does, for a URL that
 * is not a readable document, a name that resolves to an address that is not public, a redirect
 * (unless `redirect: 'manual'`, which hands the 3xx back unfollowed) and any network failure.
 */
export async function publicFetch(input: URL | RequestInfo, init: RequestInit = {}): Promise<Response> {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if ((init.method ?? 'GET').toUpperCase() !== 'GET' || init.body != null) throw new TypeError('publicFetch only reads')
  if (!isReadableDocumentUrl(raw)) throw new TypeError('not the address of a public document')
  return publicTransport.request(new URL(raw), init)
}
