/**
 * Optional read of vet402.com's third-party record of what a counterparty's Celo x402 endpoint
 * delivered when it was paid. Off without VET402_API_KEY. Surfaced on risk_check and
 * agent_passport, never scored, and every failure reads as null.
 */
import { AGENT_DOCUMENT_MAX_BYTES, readTextBounded } from './bounded-body.js'
import { getChainById } from './chains/index.js'
import type { AgentIdentity } from './data.js'
import { parseJsonBounded } from './json-text.js'
import { isSafePublicHttpUrl, publicFetch } from './public-fetch.js'

const DECISION_URL = 'https://vet402.com/api/v1/decision'
const MAX_ANSWER_BYTES = 64 * 1024
/** One budget for the whole read, the registration file and vet402: the most an answer waits on it. */
const TIMEOUT_MS = 3000

export const vet402Configured = (env: NodeJS.ProcessEnv = process.env): boolean => Boolean(env.VET402_API_KEY?.trim())

const isPublicHttps = (raw: unknown): raw is string => typeof raw === 'string' && raw.startsWith('https://') && isSafePublicHttpUrl(raw)

/** The x402 endpoint a registration file publishes: an `x402` service row, else a priced `web` row. */
function endpointOf(doc: unknown): string | null {
  const { services, endpoints } = doc as { services?: unknown; endpoints?: unknown }
  const list = services ?? endpoints
  type Row = { name?: unknown; endpoint: string; price?: unknown }
  const rows = (Array.isArray(list) ? list : []).filter((r): r is Row => isPublicHttps((r as Row | null)?.endpoint))
  const named = rows.find((r) => typeof r.name === 'string' && /^x402(?:[ -]|$)/i.test(r.name))
  return (named ?? rows.find((r) => r.name === 'web' && Number(r.price) > 0))?.endpoint ?? null
}

async function registrationOf(uri: string, signal: AbortSignal): Promise<unknown> {
  const data = /^data:application\/json[^,]*,/i.exec(uri)
  if (data) {
    if (uri.length > AGENT_DOCUMENT_MAX_BYTES) return null
    const body = uri.slice(data[0].length)
    return parseJsonBounded(/;base64,$/i.test(data[0]) ? Buffer.from(body, 'base64').toString('utf8') : decodeURIComponent(body))
  }
  if (!isPublicHttps(uri)) return null
  const res = await publicFetch(uri, { signal, redirect: 'error' })
  return res.ok ? parseJsonBounded(await readTextBounded(res, AGENT_DOCUMENT_MAX_BYTES)) : null
}

export async function readX402Delivery(identity: AgentIdentity | null, timeoutMs = TIMEOUT_MS) {
  const key = process.env.VET402_API_KEY?.trim()
  if (!key || identity?.chain !== 'celo' || identity.partial) return null
  const signal = AbortSignal.timeout(timeoutMs)
  try {
    const url = endpointOf(await registrationOf(identity.registrationUri, signal))
    if (!url) return null
    // A POST resource has no record under GET, so a null recommendation is asked once more as POST.
    for (const method of ['GET', 'POST']) {
      const query = new URLSearchParams({ url, method, network: getChainById('celo')!.caip2 })
      const res = await fetch(`${DECISION_URL}?${query}`, { headers: { authorization: `Bearer ${key}` }, redirect: 'error', signal })
      if (!res.ok) return null
      const answer = parseJsonBounded(await readTextBounded(res, MAX_ANSWER_BYTES)) as { recommendation?: unknown; reason_codes?: unknown; record_url?: unknown }
      const { recommendation, reason_codes: codes, record_url: record } = answer
      if (recommendation === null) continue
      if (recommendation !== 'ALLOW' && recommendation !== 'WARN' && recommendation !== 'BLOCK') return null
      const out = {
        source: 'vet402',
        url,
        recommendation,
        reason_codes: (Array.isArray(codes) ? codes : []).filter((c): c is string => typeof c === 'string' && /^\w{1,64}$/.test(c)).slice(0, 20),
        record_url: typeof record === 'string' && record.startsWith('https://vet402.com/') ? record : null,
        note: 'Third-party delivery record from vet402.com; not used in this verdict.',
      }
      // Never hand the key back, whatever the answer put it in.
      return JSON.stringify(out).includes(key) ? null : out
    }
    return null
  } catch {
    return null
  }
}
