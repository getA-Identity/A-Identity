/**
 * Mirror the authorization server's metadata onto our own origin.
 *
 * Why this exists, and why it is safe:
 *
 * Some MCP clients look for authorization server metadata on the RESOURCE
 * server's origin rather than following Protected Resource Metadata to the real
 * issuer. Without a document there they get a 404 and the connection attempt
 * ends. With one, every one of the endpoints inside points at AuthKit, so a
 * client that uses it ends up talking to the real authorization server and the
 * flow completes correctly.
 *
 * The obvious objection is RFC 8414 section 3.3: a client that built this URL by
 * inserting the well-known string into an issuer identifier MUST reject metadata
 * whose `issuer` disagrees. That is true, and it is also harmless here, because
 * rejecting this document leaves such a client exactly where a 404 would have:
 * falling back to PRM, which is correct and which we serve. So the mirror is
 * neutral in the strict case and helpful in the lenient one.
 *
 * The one case that would genuinely break is OIDC: an ID token is validated by
 * the client, and a client that discovered us leniently would compare the token
 * issuer against our origin and reject a legitimate token. That is why this
 * mirrors ONLY /.well-known/oauth-authorization-server and deliberately does NOT
 * mirror /.well-known/openid-configuration. Access tokens are opaque to clients;
 * ID tokens are not.
 *
 * The two commands do different jobs. Generating fetches the issuer's live document and is run
 * by hand. --check runs inside every site build, so it reads files only: it fails when the
 * committed copy no longer parses, names another issuer, points an endpoint somewhere else or
 * loses the agent_auth block below. It does not compare with the live issuer, because then a
 * change on the issuer's side, an optional grant type added or removed, stopped our own deploys.
 *
 * Run:   node scripts/gen-oauth-mirror.mjs
 * Check: node scripts/gen-oauth-mirror.mjs --check
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public/.well-known/oauth-authorization-server')
const RESOURCE = join(ROOT, 'public/.well-known/oauth-protected-resource')
const checking = process.argv.includes('--check')

/**
 * Single source of truth for the issuer; change it here when moving to production. The
 * environment can point a generate run elsewhere, never the check: that one is about the
 * committed files.
 */
const PUBLISHED_ISSUER = 'https://artistic-olive-45-staging.authkit.app'
const ISSUER = checking ? PUBLISHED_ISSUER : (process.env.OAUTH_ISSUER ?? PUBLISHED_ISSUER)

/**
 * Our own registration story, per the auth.md protocol, which places the
 * agent_auth block in authorization server metadata. AuthKit does not know how
 * A-Identity provisions agent keys, so this part is ours to state.
 */
const AGENT_AUTH = {
  skill: 'https://a-identity.xyz/auth.md',
  register_uri: 'https://a-identity.xyz/login',
  revocation_uri: 'https://a-identity.xyz/app',
  identity_types_supported: ['identity_assertion'],
  identity_assertion: {
    assertion_types_supported: ['verified_email'],
    credential_types_supported: ['oauth_access_token'],
    claim_uri: 'https://a-identity.xyz/login',
  },
  registration_methods: [
    {
      method: 'oauth',
      description:
        'Authorization code with PKCE against this issuer, then a bearer token. Grants ownership of the agents registered to the verified email.',
      authorization_server: ISSUER,
      requires_human: true,
    },
    {
      method: 'payment',
      description:
        'For autonomous agents with no human present. Paid endpoints authenticate the payment rather than the caller: an unpaid request returns HTTP 402 with a machine-readable challenge and is served on a paid retry.',
      challenge_endpoint: 'https://a-identity.xyz/api/x402/nano/data',
      requires_human: false,
    },
  ],
  notes:
    'No credential widens a spending limit. Caps, the approval line and the payee allowlist are enforced by an on-chain vault that cannot see how the caller authenticated. A verified session, from the oauth method above or a wallet sign-in or an email link, is required for register_agent and its REST doors (POST /api/agents/register, POST /api/agents/register-url), for the task tools (hire_agent, deliver_task, check_task_status, release_escrow) and for the owner tools (policy_get, policy_set, pre_action_check, audit_log, record_audit_outcome); each refuses a caller without one, and a guest token from the plain email login is not a verified session. verify_then_pay and verify_then_pay_receipt are open by design: the check is bought with a Gateway payment, and the receipt records only what the chain proves. There is no separate provisioned key.',
}

async function fetchUpstream() {
  const res = await fetch(`${ISSUER}/.well-known/oauth-authorization-server`, {
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`${ISSUER} metadata returned HTTP ${res.status}`)
  const doc = await res.json()
  if (doc.issuer?.replace(/\/$/, '') !== ISSUER.replace(/\/$/, '')) {
    throw new Error(`upstream issuer ${doc.issuer} does not match ${ISSUER}`)
  }
  return doc
}

/** What is wrong with the committed copy, from the files alone. Empty when nothing is. */
function problemsInCommittedCopy() {
  let mine
  let resource
  try {
    mine = JSON.parse(readFileSync(OUT, 'utf8'))
    resource = JSON.parse(readFileSync(RESOURCE, 'utf8'))
  } catch (e) {
    return [`could not read the published metadata: ${e.message}`]
  }
  const problems = []
  if (mine.issuer !== ISSUER) problems.push(`issuer is ${mine.issuer}, expected ${ISSUER}`)
  for (const field of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
    if (typeof mine[field] !== 'string') problems.push(`${field} is missing`)
  }
  for (const [field, value] of Object.entries(mine)) {
    if (!field.endsWith('_endpoint') && field !== 'jwks_uri') continue
    if (!String(value).startsWith(`${ISSUER}/`)) problems.push(`${field} is not on the issuer: ${value}`)
  }
  if (!mine.grant_types_supported?.includes('authorization_code')) problems.push('the authorization_code grant is missing')
  if (!mine.code_challenge_methods_supported?.includes('S256')) problems.push('PKCE S256 is missing')
  if (!isDeepStrictEqual(mine.agent_auth, AGENT_AUTH)) problems.push('agent_auth differs from the block in this script')
  if (!resource.authorization_servers?.includes(ISSUER)) problems.push('oauth-protected-resource names another issuer')
  return problems
}

if (checking) {
  const problems = problemsInCommittedCopy()
  if (problems.length) {
    console.error(`${OUT}\n  ${problems.join('\n  ')}\nRun: node scripts/gen-oauth-mirror.mjs`)
    process.exit(1)
  }
  console.log(`OAuth metadata copy is complete and names ${ISSUER}`)
} else {
  const upstream = await fetchUpstream()
  const doc = {
    ...upstream,
    // Kept exactly as AuthKit publishes it. A client that validates strictly will
    // notice this does not match our origin and fall back to PRM, which is the
    // correct outcome and the reason we do not rewrite it.
    issuer: upstream.issuer,
    agent_auth: AGENT_AUTH,
    'x-mirror-note':
      'Mirrored from the issuer named above so that MCP clients probing this origin find a document. Authoritative copy: ' +
      `${ISSUER}/.well-known/oauth-authorization-server`,
  }
  writeFileSync(OUT, JSON.stringify(doc, null, 2) + '\n')
  console.log(`wrote ${OUT}`)
  console.log(`  issuer: ${doc.issuer}`)
  console.log(`  endpoints: ${Object.keys(upstream).filter((k) => k.endsWith('_endpoint')).join(', ')}`)
}
