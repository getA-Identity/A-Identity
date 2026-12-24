/**
 * The Stellar Mainnet Readiness Checklist, as data: the 14 items of SOW 3, deliverable D3, and
 * the external audit as the last row. /stellar/readiness renders this file and nothing else, so
 * the page cannot say more than what is written here.
 *
 * Honest status is the whole point of the file, and stellar-readiness.test.ts holds it to that:
 *
 * - done: the result exists, and at least one link opens the RESULT itself (a transaction, a live
 *   endpoint, a file on main, a workflow run) without an account or a wallet. A plan, a runbook
 *   for something that has not been run, or a page that says "soon" is never evidence.
 * - in-progress: the file, page or workflow that will carry the result is part of the release of
 *   the reviewed date. The link shows where the result will be, and the note says exactly what is
 *   still missing.
 * - open: there is no result yet, and getting one needs a step outside the code: a mainnet
 *   transaction signed by a key holder, or another party.
 *
 * To flip a row: change its status to 'done', replace its links with links to the result, give
 * each link a caption that says what the reader should see, and move LAST_REVIEWED. A row whose
 * SOW text names several results has one entry per result, and the item is done only when every
 * one of them is.
 *
 * Explorer links are derived from the chain registry (src/lib/chains.ts), never typed.
 */
import { CHAIN_BY_ID } from './chains.ts'

export type ReadinessStatus = 'done' | 'in-progress' | 'open'

/** What a link opens: a ledger transaction, a file or directory on main, a live endpoint, a page, a workflow run. */
export type EvidenceKind = 'tx' | 'file' | 'endpoint' | 'page' | 'run'

export type ReadinessEvidence = {
  /** The link text. */
  label: string
  /** Always https, always opens without an account or a wallet. */
  href: string
  kind: EvidenceKind
  /** One line: what the reader should see when the link opens. */
  caption: string
}

/** One result the SOW names. For a done result `evidence` is the proof; otherwise it is where the result will be published. */
export type ReadinessResult = {
  id: string
  title: string
  status: ReadinessStatus
  evidence: ReadinessEvidence[]
  /** For a row that is not done: exactly what is missing. For a done row: what the evidence does not show. */
  note: string
}

export type ReadinessItem = {
  /** Position in SOW 3, D3: 1 to 14, and 15 for the external audit. */
  n: number
  id: string
  title: string
  /** One plain line: what "ready" means for this item. */
  description: string
  results: ReadinessResult[]
}

/** The day every status and every "read on" figure below was last checked. */
export const LAST_REVIEWED = '2026-12-24'

const SITE = 'https://a-identity.xyz'
const DOCS = 'https://a-identity.mintlify.site'
const BACKEND = 'https://a-identity-backend.onrender.com'
const REPO = 'https://github.com/getA-Identity/A-Identity'
const EXPLORER = CHAIN_BY_ID.stellar.explorer ?? ''

const repoFile = (path: string) => `${REPO}/blob/main/${path}`
const repoDir = (path: string) => `${REPO}/tree/main/${path}`
const workflowRuns = (file: string) => `${REPO}/actions/workflows/${file}`
const mainnetTx = (hash: string) => `${EXPLORER}/tx/${hash}`
const mainnetAccount = (id: string) => `${EXPLORER}/account/${id}`

/** Our two mainnet accounts, as published on /proof/stellar. */
const OWNER_ACCOUNT = 'GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5'
const OPERATOR_ACCOUNT = 'GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S'

const JOURNEY_DIR: ReadinessEvidence = {
  label: 'Journey reports',
  href: repoDir('reports/stellar-journey'),
  kind: 'file',
  caption: 'The dated journey reports; the mainnet hashes of this result will be listed in the report of the run that produced them.',
}

export const READINESS_ITEMS: readonly ReadinessItem[] = [
  {
    n: 1,
    id: 'rent',
    title: 'Rent',
    description:
      'The mainnet vault stays on the ledger: its entries are extended before they expire, and a watch warns 45 days ahead.',
    results: [
      {
        id: 'rent-instance',
        title: 'Vault instance extended',
        status: 'done',
        evidence: [
          {
            label: 'Extension of 2026-12-16 (UTC)',
            href: mainnetTx('07b771c8dfec476db581dc811402fdcbc3138029f79511993427829fece4a512'),
            kind: 'tx',
            caption:
              'A successful mainnet transaction from our operator account with one "extend footprint TTL" operation; it keeps the vault instance live to ledger 69144633.',
          },
        ],
        note: 'The SOW planned this for the first week of the sprint; it was done on 2026-12-16. Landed in ledger 66034234 and extended by 3110399 ledgers.',
      },
      {
        id: 'rent-code',
        title: 'Vault contract code extended',
        status: 'done',
        evidence: [
          {
            label: 'Extension of 2026-12-19 (UTC)',
            href: mainnetTx('5c9368e1bf5cb9e590a21eb02b94d06cdf8061ee9f515f9629296d0a49c11bf7'),
            kind: 'tx',
            caption:
              'A successful mainnet transaction from our operator account with one "extend footprint TTL" operation; it keeps the contract code live to ledger 69196769.',
          },
        ],
        note: 'Landed in ledger 66086370 and extended by 3110399 ledgers. This is the v0.1.0 code the one mainnet vault runs.',
      },
      {
        id: 'rent-balance',
        title: "Vault's USDC balance entry extended",
        status: 'done',
        evidence: [
          {
            label: 'Extension of 2026-12-23 (UTC)',
            href: mainnetTx('da60a153db9beaf4a8dd0a9124f8c8291a45c73008e7ce19135432445864fc30'),
            kind: 'tx',
            caption:
              'A successful mainnet transaction from our operator account with one "extend footprint TTL" operation; it keeps the vault\'s USDC balance entry live to ledger 69251717.',
          },
        ],
        note: 'Landed in ledger 66141318 and extended by 3110399 ledgers.',
      },
      {
        id: 'rent-watch',
        title: 'Automated rent watch, alert 45 days before expiry',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar ops workflow',
            href: repoFile('.github/workflows/stellar-ops.yml'),
            kind: 'file',
            caption: 'The weekly workflow on main; its "Vault archival countdown" step runs with a 45-day warning.',
          },
          {
            label: 'Stellar alerts workflow',
            href: repoFile('.github/workflows/stellar-alerts.yml'),
            kind: 'file',
            caption: 'The new alerts workflow of this release.',
          },
        ],
        note: 'The weekly countdown for the vault already runs on main. Missing: a linked workflow run whose output names every entry the journey depends on (instance, code, balance entry) with its days left.',
      },
      {
        id: 'rent-policy',
        title: 'Written extension policy for smart accounts',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar operations page',
            href: `${DOCS}/chains/stellar-operations`,
            kind: 'page',
            caption: 'The operations page in the docs, where the extension policy is written.',
          },
        ],
        note: 'Missing: the page live in the docs with the policy on it.',
      },
    ],
  },
  {
    n: 2,
    id: 'release',
    title: 'Release',
    description:
      'The vault code on mainnet can be checked by anyone against the public source: built in public from a tag, rehearsed, uploaded with a receipt.',
    results: [
      {
        id: 'release-attested',
        title: 'Built by a public workflow from a tag, with a build attestation and SEP-55 source metadata',
        status: 'done',
        evidence: [
          {
            label: 'Release soroban-v0.1.3',
            href: `${REPO}/releases/tag/soroban-v0.1.3`,
            kind: 'file',
            caption: 'The release page: the wasm built from the tag soroban-v0.1.3 and its build receipt, with the sha256 554219a7...',
          },
          {
            label: 'Build attestation',
            href: `${REPO}/attestations/86420298`,
            kind: 'run',
            caption: 'The GitHub attestation naming the wasm sha256, the release workflow and the tag it was built from.',
          },
          {
            label: 'Workflow run of 2026-12-24',
            href: `${REPO}/actions/runs/51619228848`,
            kind: 'run',
            caption: 'The public run of the release workflow on the tag: contract tests, build, attestation, release.',
          },
          {
            label: 'Release workflow',
            href: repoFile('.github/workflows/soroban-release.yml'),
            kind: 'file',
            caption: 'The workflow that builds the contract from a tag and attests the build.',
          },
        ],
        note: 'The attestation shows which workflow and tag produced these bytes; it is not an audit of the source. The SEP-55 metadata inside the wasm names this repository as the source.',
      },
      {
        id: 'release-rehearsal',
        title: 'The same bytes rehearsed on testnet: settle, typed refusal, freeze, withdraw',
        status: 'done',
        evidence: [
          {
            label: 'Rehearsal of the attested bytes, 2026-12-24',
            href: repoFile('reports/stellar-journey/rehearsals/testnet-2026-12-24-attested-v0.1.3.md'),
            kind: 'file',
            caption: 'The rehearsal report with verdict PASS and a testnet transaction link for each step: settle, a refusal over the cap, freeze, a refusal while frozen, unfreeze, withdraw.',
          },
          {
            label: 'Testnet upload record',
            href: repoFile('soroban/releases/stellar-testnet-v0.1.3-2026-12-24.json'),
            kind: 'file',
            caption: 'The record of the testnet upload: the bytes read back from the ledger equal the release asset byte for byte.',
          },
        ],
        note: 'Testnet, test money. It shows the attested bytes behave as the journey needs; it says nothing about mainnet, which has its own row.',
      },
      {
        id: 'release-upload',
        title: 'Mainnet upload, with a receipt and the hash in our chain registry',
        status: 'done',
        evidence: [
          {
            label: 'Mainnet upload of 2026-12-24',
            href: mainnetTx('8992235104728683284aeff9acce96816ce83771e8359a3c3cb76e1f7c72cffd'),
            kind: 'tx',
            caption: 'A successful mainnet transaction from our operator account that uploads the contract code with the hash 554219a7...',
          },
          {
            label: 'Upload receipt',
            href: repoFile('soroban/releases/pubnet-v0.1.3-2026-12-24.json'),
            kind: 'file',
            caption: 'The receipt: transaction, ledger 66168190, the fee charged, and the read-back that found the same bytes as the release asset.',
          },
          {
            label: 'Chain registry',
            href: repoFile('mcp/src/chains/registry.ts'),
            kind: 'file',
            caption: 'The registry on main: the Stellar mainnet entry names 554219a7... as the code a new vault is created from.',
          },
        ],
        note: 'An upload puts the code on the ledger and creates no vault. A first submission with the default inclusion fee was not included and charged nothing; the receipt records it. The code entry was live until ledger 68241789 when read after the upload, about 120 days.',
      },
      {
        id: 'release-verified',
        title: 'stellar.expert shows the code as verified',
        status: 'open',
        evidence: [],
        note: 'Follows the attested build and the mainnet upload; there is nothing to verify before both exist.',
      },
      {
        id: 'release-sdk-decision',
        title: 'Dated decision on the Soroban SDK and CLI versions',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar operations page',
            href: `${DOCS}/chains/stellar-operations`,
            kind: 'page',
            caption: 'The operations page in the docs, where the version decision is written with its date.',
          },
        ],
        note: 'Missing: the decision written down with its date. What exists on main is the build record of the testnet upload of 2026-12-11 (soroban-sdk 30.0.0, stellar CLI 30.0.1), which is a fact about one build, not a decision.',
      },
    ],
  },
  {
    n: 3,
    id: 'current-version',
    title: 'Current version',
    description: 'A new vault on mainnet is created from the current contract version only.',
    results: [
      {
        id: 'current-version-deploys',
        title: 'New mainnet vaults deploy the current version only',
        status: 'open',
        evidence: [],
        note: 'Follows the mainnet upload in item 2: until the current code is on mainnet there is nothing to deploy from.',
      },
    ],
  },
  {
    n: 4,
    id: 'wallet-path',
    title: 'Wallet path on mainnet',
    description: 'An owner with a normal Stellar wallet creates and controls their own vault from the browser.',
    results: [
      {
        id: 'wallet-deploy',
        title: 'A user wallet deploys and pays for its own vault',
        status: 'open',
        evidence: [JOURNEY_DIR],
        note: 'Needs a mainnet transaction signed in a person\'s own wallet, after the mainnet upload in item 2. The wallet path that exists today was delivered on testnet (SOW 2).',
      },
      {
        id: 'wallet-owner-actions',
        title: 'Freeze, unfreeze and withdraw signed in the browser',
        status: 'open',
        evidence: [JOURNEY_DIR],
        note: 'Needs three mainnet transactions signed in the owner\'s wallet. None is recorded here yet.',
      },
      {
        id: 'wallet-backend-blocked',
        title: 'One freeze recorded with our backend blocked',
        status: 'open',
        evidence: [JOURNEY_DIR],
        note: 'Needs a recording of a mainnet freeze made while our backend is unreachable from the browser. None is recorded here yet.',
      },
    ],
  },
  {
    n: 5,
    id: 'passkey-path',
    title: 'Passkey path on mainnet',
    description: 'An owner with only a device passkey, no seed phrase, creates and freezes their own vault.',
    results: [
      {
        id: 'passkey-account-code',
        title: "Rebased on OpenZeppelin's v0.8.0 account code, rehearsed on testnet first",
        status: 'open',
        evidence: [
          {
            label: 'Passkey status, mainnet',
            href: `${BACKEND}/api/stellar/passkey/status?network=stellar:pubnet`,
            kind: 'endpoint',
            caption: 'The live status answer; "smartAccount.wasmHash" names the account code the mainnet path uses.',
          },
        ],
        note: 'Read on 2026-12-24: the endpoint names account code 1b5f4534 for mainnet, the v0.7.0 line, not the v0.8.0 code c514d35e the plan names. No result is recorded here yet.',
      },
      {
        id: 'passkey-readiness',
        title: 'Relay and operator configured, the readiness endpoint reports every step ready',
        status: 'in-progress',
        evidence: [
          {
            label: 'Passkey status, mainnet',
            href: `${BACKEND}/api/stellar/passkey/status?network=stellar:pubnet`,
            kind: 'endpoint',
            caption: 'The live status answer; the row is done when "readiness" reads relay true, operator true, allSteps true.',
          },
        ],
        note: 'Read on 2026-12-24: relay false, operator false, allSteps false. The endpoint is live and says so itself; two keys (the relay key and the operator key) are not set on the server, so every step answers prepared and submits nothing.',
      },
      {
        id: 'passkey-mainnet-run',
        title: 'A passkey account deploy and a passkey-signed freeze, fee payer named',
        status: 'open',
        evidence: [JOURNEY_DIR],
        note: 'Needs the two keys above and a person with a device passkey on mainnet. None is recorded here yet.',
      },
      {
        id: 'passkey-relay-budgets',
        title: 'Relay budgets that survive a restart',
        status: 'open',
        evidence: [],
        note: 'The status endpoint shows the relay budgets and where they are enforced; a result showing that they keep their count across a restart is not linked here yet.',
      },
    ],
  },
  {
    n: 6,
    id: 'keys',
    title: 'Keys',
    description: 'Who holds which key is written down, the owner needs two of three signers, and rotating a key has been done once for real.',
    results: [
      {
        id: 'keys-custody-record',
        title: 'Owner key custody record: role and device class per signer, no secrets',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar custody page',
            href: `${DOCS}/chains/stellar-custody`,
            kind: 'page',
            caption: 'The custody record in the docs.',
          },
          {
            label: 'Owner account',
            href: mainnetAccount(OWNER_ACCOUNT),
            kind: 'page',
            caption: 'The owner account on mainnet; its signers and thresholds show three signers of weight 1 and a threshold of 2.',
          },
        ],
        note: 'The 2-of-3 setting is on the ledger today (read from Horizon on 2026-12-24). Missing: the written record live in the docs.',
      },
      {
        id: 'keys-cosigned',
        title: 'One 2-of-3 transaction co-signed off the main machine',
        status: 'open',
        evidence: [],
        note: 'Needs a mainnet transaction carrying two signatures, one of them made on a second device. None is recorded here yet.',
      },
      {
        id: 'keys-rotation-runbook',
        title: 'Operator and fee-payer rotation runbook',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar runbooks page',
            href: `${DOCS}/chains/stellar-runbooks`,
            kind: 'page',
            caption: 'The runbooks in the docs; the rotation runbook is one of them.',
          },
        ],
        note: 'Missing: the page live in the docs.',
      },
      {
        id: 'keys-rotation-recorded',
        title: 'One recorded rotation',
        status: 'open',
        evidence: [],
        note: 'Needs the rotation run once on mainnet by a key holder, with its transaction. None is recorded here yet.',
      },
      {
        id: 'keys-calendar',
        title: 'Key and balance calendar with alerts',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar operations page',
            href: `${DOCS}/chains/stellar-operations`,
            kind: 'page',
            caption: 'The operations page in the docs, with the calendar of key expiries, fee-payer balances and top-ups.',
          },
          {
            label: 'Stellar alerts workflow',
            href: repoFile('.github/workflows/stellar-alerts.yml'),
            kind: 'file',
            caption: 'The workflow that raises the alerts.',
          },
        ],
        note: 'Missing: the calendar live in the docs and one workflow run linked here.',
      },
    ],
  },
  {
    n: 7,
    id: 'monitoring-hosting',
    title: 'Monitoring and hosting',
    description: 'We hear about a freeze, a withdrawal or a low fee balance without looking, and the service does not sleep.',
    results: [
      {
        id: 'monitoring-alerts',
        title: 'Alerts on set_frozen, withdraw, set_policy, large payments and low fee-payer XLM',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar alerts workflow',
            href: repoFile('.github/workflows/stellar-alerts.yml'),
            kind: 'file',
            caption: 'The workflow that watches the vault and the fee payer.',
          },
        ],
        note: 'Missing: the workflow on main and running on its schedule.',
      },
      {
        id: 'monitoring-test-alert',
        title: 'One test alert recorded',
        status: 'in-progress',
        evidence: [
          {
            label: 'Runs of the alerts workflow',
            href: workflowRuns('stellar-alerts.yml'),
            kind: 'run',
            caption: 'The list of runs of the alerts workflow.',
          },
        ],
        note: 'Missing: one run that raised a test alert, linked here by itself.',
      },
      {
        id: 'monitoring-status',
        title: 'Uptime monitoring and a public status view',
        status: 'in-progress',
        evidence: [
          {
            label: 'Status page',
            href: `${SITE}/status`,
            kind: 'page',
            caption: 'The public status view on the site.',
          },
        ],
        note: 'Missing: the page live on the site, reading the service state on every load.',
      },
      {
        id: 'hosting-paid',
        title: 'Paid hosting, so the service does not sleep',
        status: 'done',
        evidence: [
          {
            label: 'Backend health',
            href: `${BACKEND}/health`,
            kind: 'endpoint',
            caption:
              'Answers at once with status "ok" and "startedAt", the time the running process started. On 2026-12-24 it read 2026-12-23T18:09:48Z.',
          },
        ],
        note: 'On a paid plan since 2026-12-15, later than the first sprint week the SOW named. The link is uptime evidence, not an invoice: it shows the process has run without a restart since that time, and it does not show the plan.',
      },
    ],
  },
  {
    n: 8,
    id: 'broadcast',
    title: 'Broadcast',
    description: 'If the one route we use to send transactions to the network is down, there is a second one, or the risk is accepted in writing.',
    results: [
      {
        id: 'broadcast-second-path',
        title: 'A second broadcast path tested end to end, or a written risk acceptance',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar operations page',
            href: `${DOCS}/chains/stellar-operations`,
            kind: 'page',
            caption: 'The operations page in the docs, with the broadcast paths and the decision.',
          },
        ],
        note: 'Missing: either the test result of the second path or the dated risk acceptance, live in the docs.',
      },
    ],
  },
  {
    n: 9,
    id: 'runbooks',
    title: 'Runbooks',
    description: 'What to do in an incident or a key compromise is written down, and the first step is always to freeze.',
    results: [
      {
        id: 'runbooks-incident',
        title: 'Incident and key compromise runbooks, including a freeze that does not need our website',
        status: 'in-progress',
        evidence: [
          {
            label: 'Stellar runbooks page',
            href: `${DOCS}/chains/stellar-runbooks`,
            kind: 'page',
            caption: 'The runbooks in the docs.',
          },
        ],
        note: 'Missing: the page live in the docs.',
      },
    ],
  },
  {
    n: 10,
    id: 'identity-copy',
    title: 'Identity and copy',
    description: 'Our mainnet accounts say who they belong to, our agent is in the Stellar agent registry, and no public page says something that stopped being true.',
    results: [
      {
        id: 'identity-home-domain',
        title: 'home_domain set on our mainnet accounts',
        status: 'open',
        evidence: [
          {
            label: 'Owner account',
            href: mainnetAccount(OWNER_ACCOUNT),
            kind: 'page',
            caption: 'The owner account on mainnet; the row is done when its home domain reads a-identity.xyz.',
          },
          {
            label: 'Operator account',
            href: mainnetAccount(OPERATOR_ACCOUNT),
            kind: 'page',
            caption: 'The operator and fee-payer account on mainnet; the row is done when its home domain reads a-identity.xyz.',
          },
        ],
        note: 'Read from Horizon on 2026-12-24: neither account has a home domain. Needs one mainnet transaction per account, the owner one signed by two of its three signers.',
      },
      {
        id: 'identity-8004',
        title: 'Our agent registered on the Stellar-8004 identity registry on mainnet',
        status: 'open',
        evidence: [],
        note: 'Needs a mainnet transaction signed by a key holder. None is recorded here yet.',
      },
      {
        id: 'copy-corrected',
        title: 'Stale public copy corrected',
        status: 'in-progress',
        evidence: [
          {
            label: 'Broken list',
            href: repoFile('reports/stellar-journey/broken-list.md'),
            kind: 'file',
            caption: 'Everything found broken, confusing or stale in the review, each with its fix or its removal.',
          },
        ],
        note: 'Missing: the list on main with a fix or removal link on every row about public copy.',
      },
    ],
  },
  {
    n: 11,
    id: 'legal',
    title: 'Legal',
    description: 'Before any deposit a person can read, in Turkish or English, what we keep, what can go wrong and what we are not.',
    results: [
      {
        id: 'legal-en',
        title: 'Terms and privacy in English, with the risk disclosure',
        status: 'in-progress',
        evidence: [
          {
            label: 'Terms',
            href: `${SITE}/terms`,
            kind: 'page',
            caption: 'The terms page; the risk disclosure says the contract is unaudited, the owner is permanent and Circle can freeze USDC.',
          },
          {
            label: 'Privacy',
            href: `${SITE}/privacy`,
            kind: 'page',
            caption: 'The privacy page.',
          },
        ],
        note: 'The privacy page is live. Missing: the terms page live as its own page, with the three risk lines on it.',
      },
      {
        id: 'legal-tr',
        title: 'Terms and privacy in Turkish, with the KVKK data notice',
        status: 'in-progress',
        evidence: [
          {
            label: 'Terms, Turkish',
            href: `${SITE}/tr/terms`,
            kind: 'page',
            caption: 'The Turkish terms page, with the same risk disclosure.',
          },
          {
            label: 'Privacy, Turkish',
            href: `${SITE}/tr/privacy`,
            kind: 'page',
            caption: 'The Turkish privacy page, with the KVKK data notice.',
          },
        ],
        note: 'Missing: both pages live on the site.',
      },
      {
        id: 'legal-pilot-consent',
        title: 'Pilot consent in both languages',
        status: 'open',
        evidence: [],
        note: 'No page or section is linked here yet. If the consent text is published inside the terms pages, this row links that section.',
      },
      {
        id: 'legal-regulatory-position',
        title: 'Regulatory position page',
        status: 'in-progress',
        evidence: [
          {
            label: 'Regulatory position',
            href: `${DOCS}/chains/stellar-regulatory-position`,
            kind: 'page',
            caption: 'The position in the docs: owner keys are user-held, the server never holds owner funds, no fiat, not an anchor.',
          },
        ],
        note: 'Missing: the page live in the docs. It states our own position and is not legal advice.',
      },
    ],
  },
  {
    n: 12,
    id: 'assurance',
    title: 'Assurance',
    description: 'Everything short of an outside audit that we can run ourselves has been run on the current code, and every finding has an answer.',
    results: [
      {
        id: 'assurance-tests',
        title: 'Mutation testing, coverage and a longer fuzz run on the current version',
        status: 'in-progress',
        evidence: [
          {
            label: 'Audit package',
            href: repoDir('soroban/audit/package'),
            kind: 'file',
            caption: 'The audit-ready package, where the results for the current version are kept.',
          },
          {
            label: 'Earlier tool output',
            href: repoDir('audit/tool-output'),
            kind: 'file',
            caption: 'The archived tool output of the internal review; those runs were measured on v0.1.0.',
          },
        ],
        note: 'The numbers on main were measured on v0.1.0 in August 2026. Missing: the same runs on the current version, with their output in the package.',
      },
      {
        id: 'assurance-static-analysis',
        title: 'Free static analysis, each finding fixed or answered',
        status: 'in-progress',
        evidence: [
          {
            label: 'Audit package',
            href: repoDir('soroban/audit/package'),
            kind: 'file',
            caption: 'The audit-ready package, where the tool output and the answer to each finding are kept.',
          },
        ],
        note: 'Missing: the output of CoinFabrik Scout and the OpenZeppelin Soroban detectors in the package, or the stated reason a tool cannot run.',
      },
      {
        id: 'assurance-findings',
        title: 'Open internal findings moved to fixed or accepted, with dates',
        status: 'in-progress',
        evidence: [
          {
            label: 'Remediation log',
            href: repoFile('audit/REMEDIATION_LOG.md'),
            kind: 'file',
            caption: 'The log of every internal finding and its status; the row is done when its summary line counts no open finding.',
          },
        ],
        note: 'Read on 2026-12-24: the summary line of the log on main still counts open findings. Missing: each of them fixed or accepted, with its date.',
      },
    ],
  },
  {
    n: 13,
    id: 'audit-package',
    title: 'Audit-ready package',
    description: "What an auditor asks for before starting, in one place, in the shape SDF's Audit Bank expects.",
    results: [
      {
        id: 'audit-package-contents',
        title: 'Scope, STRIDE threat model with a data-flow diagram, invariants, test results, known limits',
        status: 'in-progress',
        evidence: [
          {
            label: 'Audit package',
            href: repoDir('soroban/audit/package'),
            kind: 'file',
            caption: 'The package directory, one file per part.',
          },
        ],
        note: 'Missing: the directory on main with every part in it. A package is preparation for an audit and is not an audit.',
      },
    ],
  },
  {
    n: 14,
    id: 'archive',
    title: 'Archive',
    description: 'Every transaction we cite is kept as a file, so the evidence outlives the nodes that forget it.',
    results: [
      {
        id: 'archive-mainnet',
        title: 'Transaction archive complete for the mainnet hashes',
        status: 'in-progress',
        evidence: [
          {
            label: 'Mainnet archive',
            href: repoDir('soroban/releases/tx-archive/stellar'),
            kind: 'file',
            caption: 'One JSON file per mainnet transaction we cite, named by its hash.',
          },
        ],
        note: 'Read on 2026-12-24: the archive on main holds 20 mainnet transactions, and the three rent extensions of item 1 are not among them. Missing: those three and every mainnet hash a report of this release cites.',
      },
      {
        id: 'archive-testnet',
        title: 'Testnet archive complete before the testnet reset',
        status: 'in-progress',
        evidence: [
          {
            label: 'Testnet archive',
            href: repoDir('soroban/releases/tx-archive/stellar-testnet'),
            kind: 'file',
            caption: 'One JSON file per testnet transaction we cite, named by its hash.',
          },
        ],
        note: 'The archive is on main. Missing: a recorded check that every testnet hash we cite from before the reset announced for 2026-12-16 is in it.',
      },
    ],
  },
  {
    n: 15,
    id: 'external-audit',
    title: 'External audit',
    description: 'A third party reviews the vault contract. This is the one item a 30-day sprint cannot deliver honestly.',
    results: [
      {
        id: 'external-audit-plan',
        title: 'Third-party audit of the vault contract',
        status: 'open',
        evidence: [],
        note: "Open, with its plan: apply for an SCF Build Award, then take the audit-ready package of item 13 through SDF's Audit Bank, which is available only to SCF-funded projects. Until then the contract is unaudited, and mainnet limits stay small.",
      },
    ],
  },
]

/** An item is done only when every result it names is done, and open only when none has started. */
export function itemStatus(item: ReadinessItem): ReadinessStatus {
  if (item.results.every((r) => r.status === 'done')) return 'done'
  if (item.results.every((r) => r.status === 'open')) return 'open'
  return 'in-progress'
}

export type ReadinessCounts = { done: number; inProgress: number; open: number; total: number }

function count(statuses: readonly ReadinessStatus[]): ReadinessCounts {
  return {
    done: statuses.filter((s) => s === 'done').length,
    inProgress: statuses.filter((s) => s === 'in-progress').length,
    open: statuses.filter((s) => s === 'open').length,
    total: statuses.length,
  }
}

/** The counts the page prints: per checklist item, and per result named inside the items. */
export function readinessCounts(items: readonly ReadinessItem[] = READINESS_ITEMS): {
  items: ReadinessCounts
  results: ReadinessCounts
} {
  return {
    items: count(items.map(itemStatus)),
    results: count(items.flatMap((i) => i.results.map((r) => r.status))),
  }
}

/** True when every item except the external audit is done, which is what SOW 3 asks of D3. */
export function checklistComplete(items: readonly ReadinessItem[] = READINESS_ITEMS): boolean {
  return items.filter((i) => i.id !== 'external-audit').every((i) => itemStatus(i) === 'done')
}

/**
 * The three SOW 3 deliverables as /proof/stellar shows them. D3 carries no status of its own:
 * the proof page derives it from the checklist above, so the two cannot disagree.
 */
export type Sow3Deliverable = {
  id: 'D1' | 'D2' | 'D3'
  title: string
  /** Ignored for D3, which is derived from the checklist. */
  status: ReadinessStatus
  /** What is true on the reviewed date, including what is missing. */
  caption: string
  links: ReadinessEvidence[]
}

export const SOW3_DELIVERABLES: readonly Sow3Deliverable[] = [
  {
    id: 'D1',
    title: 'One journey that works',
    status: 'in-progress',
    caption:
      'The reference journey: an owner creates a vault, the agent pays inside the limit, the ledger refuses a payment outside it, the owner freezes and withdraws. The reports are dated with the day they were written. Not delivered yet: a run on Stellar mainnet with a transaction for every step, and the run by a person outside the team. The SOW dates for the two reports (15.11.2026 and 06.12.2026) have passed.',
    links: [
      {
        label: 'Journey reports',
        href: repoDir('reports/stellar-journey'),
        kind: 'file',
        caption: 'The directory of dated journey reports, one row per step with pass or fail and its transaction link.',
      },
      {
        label: 'Cycle 1 report, 2026-12-24',
        href: repoFile('reports/stellar-journey/2026-12-24-cycle-1.md'),
        kind: 'file',
        caption: 'The first review cycle; each step says which network it ran on.',
      },
      {
        label: 'Broken list',
        href: repoFile('reports/stellar-journey/broken-list.md'),
        kind: 'file',
        caption: 'Everything found broken, confusing or unused, each with its fix or its removal.',
      },
      {
        label: 'Pivot decision record',
        href: repoFile('reports/stellar-journey/pivot-decision-record.md'),
        kind: 'file',
        caption: 'What was narrowed or removed, and the evidence behind it.',
      },
      {
        label: 'Testnet rehearsal, 2026-12-24',
        href: repoFile('reports/stellar-journey/rehearsals/testnet-2026-12-24.md'),
        kind: 'file',
        caption: 'The journey rehearsed on testnet. Testnet transactions do not count toward the mainnet journey.',
      },
    ],
  },
  {
    id: 'D2',
    title: 'A customer-ready paywall on Stellar',
    status: 'in-progress',
    caption:
      'The paywall kit a seller installs in front of an API to take USDC on Stellar: @a-identity/stellar-paywall, version 0.1.0, source in this repository. Not delivered yet: a paid call settled on Stellar mainnet through the released kit, with its receipt on this page. The SOW date (29.11.2026) has passed, and no outside seller has taken a paid call through the kit.',
    links: [
      {
        label: 'Kit source',
        href: repoDir('stellar-paywall'),
        kind: 'file',
        caption: 'The source of the kit in the public repository.',
      },
      {
        label: 'Package page',
        href: 'https://www.npmjs.com/package/@a-identity/stellar-paywall',
        kind: 'page',
        caption: 'The package on npm; the version shown there is the released version.',
      },
      {
        label: 'Release stellar-paywall-v0.1.0',
        href: `${REPO}/releases/tag/stellar-paywall-v0.1.0`,
        kind: 'page',
        caption: 'The release tag in the repository; its version equals the one on the package page.',
      },
      {
        label: 'Seller guide',
        href: `${DOCS}/chains/stellar-paywall`,
        kind: 'page',
        caption: 'The install guide, with the HTTP codes and retry rules.',
      },
      {
        label: 'Settlement log, live',
        href: `${BACKEND}/api/x402/stellar/proof`,
        kind: 'endpoint',
        caption: 'Every payment our Stellar rail has settled, read live; it is the source of the receipts on this page.',
      },
    ],
  },
  {
    id: 'D3',
    title: 'Mainnet ready, except the external audit',
    status: 'in-progress',
    caption:
      'One public checklist of 14 items and the external audit. A row is marked done only with a link to the result; the external audit stays open with its plan.',
    links: [
      {
        label: 'Mainnet Readiness Checklist',
        href: `${SITE}/stellar/readiness`,
        kind: 'page',
        caption: 'One row per item, each with its status, its links and what is still missing.',
      },
    ],
  },
]
