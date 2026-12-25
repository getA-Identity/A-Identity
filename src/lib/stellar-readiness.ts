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
const TESTNET_EXPLORER = CHAIN_BY_ID['stellar-testnet'].explorer ?? ''

const repoFile = (path: string) => `${REPO}/blob/main/${path}`
const repoDir = (path: string) => `${REPO}/tree/main/${path}`
const mainnetTx = (hash: string) => `${EXPLORER}/tx/${hash}`
const mainnetAccount = (id: string) => `${EXPLORER}/account/${id}`
/** A testnet transaction is never kind 'tx': that kind is kept for mainnet hashes. */
const testnetTx = (hash: string) => `${TESTNET_EXPLORER}/tx/${hash}`
const workflowRun = (id: string) => `${REPO}/actions/runs/${id}`
const issue = (n: number) => `${REPO}/issues/${n}`

/**
 * The three mainnet accounts our stellar.toml names. They are three different accounts: the
 * vault owner, the vault operator, and the x402 fee payer that sends the sale transactions.
 */
const OWNER_ACCOUNT = 'GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5'
const OPERATOR_ACCOUNT = 'GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S'
const FEE_PAYER_ACCOUNT = 'GAFVDEN6BC52WWPRPINOVENMXW3FU4LCSVVVA5C67RLPG4GAK6BE4SXY'

const JOURNEY_DIR: ReadinessEvidence = {
  label: 'Journey reports',
  href: repoDir('reports/stellar-journey'),
  kind: 'file',
  caption: 'The dated journey reports; the mainnet hashes of this result will be listed in the report of the run that produced them.',
}

/**
 * The mainnet reference journey of 2026-12-24, wallet owner path, run 1. The owner is the founder
 * with a browser wallet on the live vault page; the agent steps were signed by our operator
 * account through mcp/scripts/stellar-journey.mjs. Every hash below was read back from Horizon on
 * 2026-12-24: successful or not, ledger, source account and fee account.
 */
const JOURNEY_OWNER_ACCOUNT = 'GCX3NHMIXQPY2NEWS2HQB2I6CIEWDIEM65LZJ4OOYHRPLKAKGXWVGLAW'
const JOURNEY_VAULT = 'CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ'
const mainnetContract = (id: string) => `${EXPLORER}/contract/${id}`

const RUN1_REPORT: ReadinessEvidence = {
  label: 'Run 1 report, mainnet, 2026-12-24',
  href: repoFile('reports/stellar-journey/mainnet-runs/pubnet-2026-12-24-wallet-owner-run1.md'),
  kind: 'file',
  caption: 'The report the journey script wrote, verdict FAIL: one row per step with its result and transaction link. Step 6b has no transaction: the network rejected it before any ledger (txBadSeq). Where the reading guide of the report speaks of a Frozen refusal at 6b, that is the stock sentence of the script for the step, not something a ledger did.',
}
const RUN1_CREATE: ReadinessEvidence = {
  label: 'Run 1, step 2a: the owner creates its own vault',
  href: mainnetTx('fd93f7e375e3b06135df872f45bfb9d1ac45432b3f82a5c715af6624a6035778'),
  kind: 'tx',
  caption: 'SUCCESS, ledger 66168634: one operation that creates a contract. The source account and the fee account are both the owner account GCX3NHMI..., and the new vault CCDUKAAC... is created from the v0.1.3 code 554219a7...',
}
const RUN1_SET_ALLOWED: ReadinessEvidence = {
  label: 'Run 1, step 2c: the owner allows the one payee',
  href: mainnetTx('2f0475d810e8d922c4b1edce4a5073d49596148521316efa64a53b62a01075bb'),
  kind: 'tx',
  caption: 'SUCCESS, ledger 66168642: the owner account calls set_allowed on the vault for one payee, the receiving account of our Stellar rail GARC7OFB...',
}
const RUN1_SET_POLICY: ReadinessEvidence = {
  label: 'Run 1, step 2b: the owner sets the limits',
  href: mainnetTx('eeaace5ace7c6659004b45042833ab23c71bd0bad839e44eb26f1ee9af376d41'),
  kind: 'tx',
  caption: 'SUCCESS, ledger 66168645: the owner account calls set_policy on the vault: daily cap 0.01 USDC, 0.01 USDC per payment, allowlist on.',
}
const RUN1_DEPOSIT: ReadinessEvidence = {
  label: 'Run 1, step 2d: the owner deposits 0.05 USDC',
  href: mainnetTx('3687a3c0d52f098c231d6fa8993e789200ea3ae57b0d2757201ae167c714e0da'),
  kind: 'tx',
  caption: 'SUCCESS, ledger 66168652: the owner account deposits 0.05 USDC into the vault.',
}
const RUN1_PAY: ReadinessEvidence = {
  label: 'Run 1, step 4: the agent pays 0.001 USDC from the vault',
  href: mainnetTx('76fc2da947012385bfc4fa083f8939cfbc6ca4dbea2efed96b1228523e893f31'),
  kind: 'tx',
  caption: 'SUCCESS, ledger 66168672: the agent key (our operator account GDLAJM25...) calls pay on the vault, and 0.001 USDC goes from the vault to the payee. The same payment was then redeemed on our x402 rail for one verify_agent check (HTTP 200).',
}
const RUN1_REFUSAL: ReadinessEvidence = {
  label: 'Run 1, step 5: a payment over the daily cap, refused by the ledger',
  href: mainnetTx('78d2bcc2cea76d07fc156b850b62e0503f7f31e629d00a0cbecc2cdd0c232908'),
  kind: 'tx',
  caption: 'FAILED, ledger 66168674, and that is the evidence, not a bug: the ledger included the payment and the vault refused it with its typed error DailyCapExceeded. No USDC moved.',
}
const RUN1_FREEZE: ReadinessEvidence = {
  label: 'Run 1, step 6a: the owner freezes the vault',
  href: mainnetTx('ebfe29c07cff01308a5a73e33d73574531dc78e5cc6920056650ca191047d10f'),
  kind: 'tx',
  caption: 'SUCCESS, ledger 66168680: the owner account calls set_frozen(true) on the vault, signed in the browser wallet.',
}
const JOURNEY_VAULT_PAGE: ReadinessEvidence = {
  label: 'The vault of run 1',
  href: mainnetContract(JOURNEY_VAULT),
  kind: 'page',
  caption: 'The contract page of vault CCDUKAAC... on mainnet, the vault that run 1 created and used.',
}
const JOURNEY_OWNER_PAGE: ReadinessEvidence = {
  label: 'The owner account of run 1',
  href: mainnetAccount(JOURNEY_OWNER_ACCOUNT),
  kind: 'page',
  caption: 'The account GCX3NHMI... on mainnet, which created the vault, paid for it and signed the owner steps of run 1.',
}

/**
 * RUN 2 GOES HERE. No second mainnet run had been made when this file was last updated
 * (2026-12-24, 20:51 UTC: read on Horizon then, the last transaction of the owner account was the
 * freeze of run 1, so that account had made no unfreeze and no withdrawal), and nothing in this
 * file assumes that one will be made or how it ends. The script was started a second time that
 * day at 20:24 UTC and stopped by itself before submitting anything; its report is linked on the
 * D1 card as what it is, a start and not a run, and it is not an entry of JOURNEY_RUN2. When the
 * report of a run 2 is on main, add one entry per on-ledger step to JOURNEY_RUN2 (the report file
 * first, then each transaction, kind 'tx'); the D1 card shows them right after the run 1 links.
 * Add the owner's unfreeze and withdrawal, from whichever run produced them, to
 * OWNER_UNFREEZE_AND_WITHDRAW; the row wallet-owner-actions shows those. Then rewrite the D1
 * caption and the notes of wallet-owner-actions to say what the links show.
 */
const JOURNEY_RUN2: ReadinessEvidence[] = []
const OWNER_UNFREEZE_AND_WITHDRAW: ReadinessEvidence[] = []

/**
 * The second start of the journey script on mainnet, 2026-12-24, 20:24:58 to 20:24:59 UTC. It is
 * not a run 2: the script read the vault, found it frozen, and stopped before submitting anything,
 * so its report has no step and no transaction.
 */
const SECOND_START_REPORT: ReadinessEvidence = {
  label: 'Second start of the script on mainnet, 2026-12-24, 20:24 UTC: not a run 2',
  href: repoFile('reports/stellar-journey/mainnet-runs/pubnet-2026-12-24-wallet-owner-202458.md'),
  kind: 'file',
  caption: 'Not a run 2. The report of a second start of the journey script on mainnet: it started at 20:24:58 UTC and stopped by itself one second later. Nothing was submitted, so its table of steps is empty and it has no transaction. It records what the script read from the vault on the ledger: frozen, 0.049 USDC in it, 0.001 USDC spent that UTC day, daily cap and per-payment limit both 0.01 USDC. Its verdict line reads FAIL, and its heading says real USDC and XLM moved: that is the stock heading of the script for a mainnet report, and in this start nothing moved.',
}

/**
 * The kit's first paid call on Stellar mainnet, 2026-12-24, 20:24 UTC, in the order the D2 card
 * shows it: the transaction, the live receipt that names @a-identity/stellar-paywall@0.1.0 and
 * that transaction, the files of the run, and the archived copy of the transaction. The ledger,
 * the accounts, the amount and the fee were read from Horizon, and the receipt row from our
 * backend, on 2026-12-24 at 20:51 UTC. Both sides of the call are accounts of ours and the
 * seller ran on a machine of ours; no caption here may read as an outside buyer or seller.
 */
const KIT_PAID_CALL_TX = 'cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0'
const KIT_MAINNET_PAID_CALL: ReadinessEvidence[] = [
  {
    label: 'The first paid call through the kit, Stellar mainnet, 2026-12-24, 20:24 UTC',
    href: mainnetTx(KIT_PAID_CALL_TX),
    kind: 'tx',
    caption: 'SUCCESS, ledger 66170488, closed at 20:24:31 UTC: one contract call, a transfer of 0.01 USDC from our operator account GDLAJM25..., the buyer, to GARC7OFB..., the receiving account of our own Stellar rail. The source account and the fee account are both our x402 fee payer GAFVDEN6..., which paid the network fee of 0.0012104 XLM. All three accounts are ours: no outside buyer paid and no outside seller was paid.',
  },
  {
    label: 'The receipt of that call, live',
    href: `${BACKEND}/api/x402/stellar/receipts`,
    kind: 'endpoint',
    caption: 'The receipts of our Stellar rail as JSON, read live. Under "receipts", look for the row whose "tx" is cc367644...: it reads network stellar:pubnet, ledger 66170488, kit @a-identity/stellar-paywall@0.1.0, kind own-sale, tool facilitator, broadcaster self, amountUsd 0.01, payer GDLAJM25... with payerLabel internal, and payTo GARC7OFB... with seller ours. The kit label is what the sender of the settle call said about itself; our backend does not verify it. Read on 2026-12-24 at 20:51 UTC it was the newest of 17 rows, all 17 paid from our own accounts.',
  },
  {
    label: 'The files of that call',
    href: repoDir('reports/stellar-paywall/mainnet-paid-call-2026-12-24'),
    kind: 'file',
    caption: 'The directory of the run: a README, the log of the buyer with the HTTP 200 answer and the receipt the kit wrote (kit @a-identity/stellar-paywall 0.1.0, network stellar:pubnet, facilitator a-identity, settledAt 2026-12-24T20:24:32.486Z), the log of the seller, the record that the kit was installed from the public npm registry, the answer of the seller at its free route, the package file of the seller directory as it ran, and the script that ran it all. The seller was the example seller of the kit on a machine of ours at a localhost address, not on a public host, and it held no key.',
  },
  {
    label: 'The same transaction, kept as a file',
    href: repoFile(`soroban/releases/tx-archive/stellar/${KIT_PAID_CALL_TX}.json`),
    kind: 'file',
    caption: 'The archived copy of the transaction: its raw envelope, result and result meta, with ledger 66170488, status success, the source account and fee account GAFVDEN6... and the fee charged, 12104 stroops.',
  },
]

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
        note: 'Landed in ledger 66086370 and extended by 3110399 ledgers. This is the v0.1.0 code that our first mainnet vault, CB5LYXFK..., runs. The vault created on 2026-12-24 (item 4) runs v0.1.3, which is a different code entry (item 2).',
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
            label: 'Weekly job, first run of 2026-12-24, 17:33 UTC',
            href: workflowRun('51635301796'),
            kind: 'run',
            caption: 'The first run of the weekly job in its current form, started by hand. It ended red, and its two error notes name the checks: an entry within 45 days of archival, and a calendar row under its threshold. The log needs a sign-in.',
          },
          {
            label: 'Weekly job, second run of 2026-12-24, 19:57 UTC',
            href: workflowRun('51657186269'),
            kind: 'run',
            caption: 'The second run of that day, started by hand, and the first to read the entries of the run 1 vault CCDUKAAC... It ended red, and its two error notes name the same two checks. The log needs a sign-in, so the next link is that log as a file.',
          },
          {
            label: 'The output of the second run, as a file',
            href: repoFile('soroban/releases/watch-runs/2026-12-24-stellar-ops-51657186269.log'),
            kind: 'file',
            caption: 'The log of run 51657186269. In the step "Rent watch", under stellar:pubnet, the instance and the USDC balance of the receipt vault (pubnet-journey-vault-2026-12-24.json) CCDUKAAC... and the code 554219a7 each read about 119.9 days, and the instance and the code of the Ed25519 verifier read about 37.8 days with "WARNING: under 45 days". The last step prints archival=failure, allowlist=success, balance=success, calendar=failure.',
          },
          {
            label: 'What the watch read on 2026-12-24',
            href: `${DOCS}/chains/stellar-operations#what-the-watch-read-on-2026-12-24`,
            kind: 'page',
            caption: 'The read as a table: every entry the journey depends on with its live-until ledger, and the one entry inside the 45-day window marked.',
          },
        ],
        note: 'The watch is on main since 2026-12-24: the weekly workflow reads every entry the journey depends on and fails when one is under 45 days from archival. It ran twice that day, both times started by hand, and both runs ended red. The first (17:33 UTC) ended red on two checks, the rent watch and the calendar, with the allowlist and balance checks green. It did not read the entries of the vault created that day in item 4, CCDUKAAC..., which did not exist yet (it was created at 17:49 UTC). The second (run 51657186269, started at 19:57 UTC, after the release record soroban/releases/pubnet-journey-vault-2026-12-24.json had put that vault on the list) read them for the first time, at mainnet ledger 66170172: the vault instance is live until ledger 68242233, its USDC balance entry until ledger 68242251 and the v0.1.3 code 554219a7... until ledger 68241789, each about 119.9 days from archival (around 2027-04-23), and the calendar step read 0.049 USDC in the vault. Each of the three stands at the lifetime it was created with; we have extended none of them. That run ended red on the same two checks: the rent watch found two entries within 45 days of archival, the instance and the code of the Ed25519 verifier, a third-party entry our passkey path depends on (live until ledger 66824189, about 37.8 days), and the calendar marked the same two rows; the allowlist, balance and key role checks were green. The output of that run is now a file in the repository (soroban/releases/watch-runs/2026-12-24-stellar-ops-51657186269.log), because GitHub shows run logs only to signed-in readers and the run page shows only the two error notes; the output of the first run is not published. Missing before this row can be done: a run of the watch in its current form started by the schedule. Read with the GitHub command line on 2026-12-24 at 20:51 UTC, both runs of that day were started by hand, and the last run the schedule started (2026-12-21) was an older form of the watch; the schedule asks for one run a week, on Monday. Still true as well: the Ed25519 verifier is not extended yet. The alert is a failed-run email that GitHub sends to one account; there is no pager. A smart account is read only when it owns a published vault. The entries of a vault that only a release record names, as CCDUKAAC... is, are reported and never turn the job red.',
      },
      {
        id: 'rent-policy',
        title: 'Written extension policy for smart accounts',
        status: 'done',
        evidence: [
          {
            label: 'Rent policy, Stellar operations page',
            href: `${DOCS}/chains/stellar-operations#rent-policy`,
            kind: 'page',
            caption: 'The written policy: who extends, when, with which command, what it cost, and under "Smart accounts" whose each entry is and who pays to extend it.',
          },
          {
            label: 'Source of the page',
            href: repoFile('docs/chains/stellar-operations.mdx'),
            kind: 'file',
            caption: 'The same page in the repository, section "Rent policy".',
          },
        ],
        note: 'The policy is written; it has not been used on a smart-account entry yet. The page itself lists the Ed25519 verifier instance and code as inside the 45-day window and not extended on 2026-12-24. No user smart account exists on mainnet, and the watch reads a smart account only when it owns a published vault.',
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
        note: 'Testnet, test money, throwaway keys, run by script and not in a browser wallet. The report opens with a line saying the run counts for nothing in the success metric: that line is about the mainnet journey, which has its own rows; this row asks for exactly this testnet rehearsal before the mainnet upload. The refusal is a FAILED transaction with DailyCapExceeded, which is the expected result. Step 3 could not use the Stellar payee check (the backend of that hour answered 404), so only the on-ledger allowlist was checked.',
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
        evidence: [
          {
            label: 'The first vault on the attested code',
            href: mainnetContract(JOURNEY_VAULT),
            kind: 'page',
            caption: 'The contract page of vault CCDUKAAC... on mainnet; the row is done when this page names this repository and the commit the code was built from.',
          },
        ],
        note: 'The attested code is on mainnet since 2026-12-24 (ledger 66168190), and one vault runs it since the same day: CCDUKAAC..., created in ledger 66168634 (item 4). stellar.expert shows verification on the page of a contract. Missing: that page naming this repository and the commit the code was built from. It was not read for this review: a person has to open it, and nobody has recorded what it shows. The release workflow told stellar.expert about the build; whether stellar.expert accepts a build from a workflow other than its own is not known. If it does not, the fallback is a rebuild with its reusable workflow, which means new bytes, a new rehearsal and a new upload.',
      },
      {
        id: 'release-sdk-decision',
        title: 'Dated decision on the Soroban SDK and CLI versions',
        status: 'done',
        evidence: [
          {
            label: 'Decision of 2026-12-24: SDK, CLI and build path',
            href: repoFile('soroban/releases/sdk-cli-decision-2026-12-24.md'),
            kind: 'file',
            caption: 'The dated decision: soroban-sdk 30.0.0 and Stellar CLI 30.0.1 for protocol 30, with the reasons and what was left out.',
          },
          {
            label: 'Release soroban-v0.1.3',
            href: `${REPO}/releases/tag/soroban-v0.1.3`,
            kind: 'page',
            caption: 'The release built with the decided versions: its text names soroban-sdk =30.0.0 and stellar 30.0.1.',
          },
        ],
        note: 'The grant text names protocol 29; the decision is made for protocol 30, which both networks run. The file was written before the build ran, so its status lines still say the workflow has not run and the tag is proposed. Nothing newer than SDK 30.0.0 was evaluated, and CLI 30.1.0 was left out on purpose.',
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
        status: 'done',
        evidence: [
          {
            label: 'The first new mainnet vault, created from v0.1.3',
            href: mainnetTx('fd93f7e375e3b06135df872f45bfb9d1ac45432b3f82a5c715af6624a6035778'),
            kind: 'tx',
            caption: 'SUCCESS on 2026-12-24, ledger 66168634: one operation that creates a contract, vault CCDUKAAC..., from the code hash 554219a7..., which is v0.1.3. The source account is GCX3NHMI..., the account of the owner and not our operator account.',
          },
          {
            label: 'Passkey status, mainnet',
            href: `${BACKEND}/api/stellar/passkey/status?network=stellar:pubnet`,
            kind: 'endpoint',
            caption: 'The live status answer; "vault.wasmHash" reads 554219a7..., the code our server creates a new mainnet vault from.',
          },
          {
            label: 'Chain registry',
            href: repoFile('mcp/src/chains/registry.ts'),
            kind: 'file',
            caption: 'The registry on main: the Stellar mainnet entry names 554219a7... as the code a new vault is created from; the vault page and the server read that one entry.',
          },
        ],
        note: 'One vault shows the rule: every mainnet vault created since the v0.1.3 upload, which is this one vault, runs v0.1.3. The envelope of the transaction carries the code hash 554219a7... (read from Horizon on 2026-12-24). The vault was created on the live vault page by the founder as the owner (item 4); the transaction does not show which page built it. What the evidence does not show: a refusal. Our vault page and our journey script refuse v0.1.0 in their source, and no link here shows an attempt being refused. Our operations deploy script, a command-line tool for key holders, does not refuse an older build yet. The rule binds our own tools, not the ledger: anyone can create a contract from any uploaded code. The first vault, CB5LYXFK..., keeps v0.1.0, the code it was deployed with.',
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
        status: 'done',
        evidence: [
          {
            ...RUN1_CREATE,
            label: 'Vault deploy from the owner wallet, 2026-12-24',
          },
          JOURNEY_VAULT_PAGE,
          JOURNEY_OWNER_PAGE,
          RUN1_REPORT,
        ],
        note: 'Read from Horizon on 2026-12-24: successful, ledger 66168634, source account and fee account both GCX3NHMI..., fee charged 0.0985929 XLM, so the owner account deployed the vault and paid for it. It was signed with the Freighter wallet on the live vault page. What the evidence does not show: the wallet screens, which are not recorded, and a person outside the team. The owner here is the founder. The vault is CCDUKAAC..., created from the v0.1.3 code.',
      },
      {
        id: 'wallet-owner-actions',
        title: 'Freeze, unfreeze and withdraw signed in the browser',
        status: 'in-progress',
        evidence: [
          {
            ...RUN1_FREEZE,
            label: 'Freeze from the owner wallet, 2026-12-24',
          },
          ...OWNER_UNFREEZE_AND_WITHDRAW,
          RUN1_SET_ALLOWED,
          RUN1_SET_POLICY,
          RUN1_DEPOSIT,
          RUN1_REPORT,
        ],
        note: 'One of the three is on the ledger: the freeze of 2026-12-24 (ledger 66168680), signed by the owner in a browser wallet on the live vault page. The same owner signed the allowlist entry, the limits and the deposit there, which the row does not ask for and which are linked as context. Missing: the unfreeze and the withdrawal, each as a mainnet transaction signed in the wallet. Run 1 of the journey stopped before them, because of a bug in our own journey script and not in the vault or the site (see the run report), and it left the vault frozen with 0.049 USDC in it, which is the owner\'s. No second mainnet run exists: read on Horizon on 2026-12-24 at 20:51 UTC, the freeze of run 1 was still the last transaction of the owner account, so that account had made no unfreeze and no withdrawal. The journey script was started again that day at 20:24 UTC and stopped by itself before submitting anything, because the vault was still frozen; its report is on the D1 card of the proof page and has no transaction.',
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
        status: 'done',
        evidence: [
          {
            label: 'Passkey status, mainnet',
            href: `${BACKEND}/api/stellar/passkey/status?network=stellar:pubnet`,
            kind: 'endpoint',
            caption: 'The live status answer: "smartAccount.wasmHash" reads c514d35e..., and under "readiness.steps" the step "Account code current" is true with the ledger it was read at.',
          },
          {
            label: 'Testnet rehearsal record, 2026-12-24',
            href: repoFile('soroban/releases/testnet-passkey-rehearsal-v080-2026-12-24.json'),
            kind: 'file',
            caption: 'The receipt of the testnet rehearsal on account code c514d35e: eleven successful steps with their hashes, among them the account deploy, a freeze and a withdrawal authorized through the account.',
          },
          {
            label: 'Account code upload on mainnet, 2026-10-25',
            href: mainnetTx('d6c71a90b3104649bf7e1811224ef84100310afc5109c012a5944e426bc99f00'),
            kind: 'tx',
            caption: 'A successful mainnet transaction by the account of the smart-account-kit maintainers with one "upload contract wasm" operation, ledger 65131905: the v0.8.0 account code. Not our transaction.',
          },
          {
            label: 'Rehearsal freeze on testnet',
            href: testnetTx('5f46385832e343eb07b04f91477a0057c690bfe562a502bbfe4ac28101cad76f'),
            kind: 'page',
            caption: 'Testnet, ledger 6420564: set_frozen(true) on the rehearsal vault, authorized through a smart account on the v0.8.0 code. Signed by a software key, not a device.',
          },
        ],
        note: 'The rehearsal signed with software P-256 keys, not a device passkey, over direct RPC with our testnet operator paying the fees, not through the hosted relay, and its vault ran v0.1.2 code. No account of ours exists on mainnet from this code yet. The code is the build the smart-account-kit maintainers made of OpenZeppelin tag v0.8.0, third party: it carries the fix for advisory GHSA-jpg9-m7w4-c7wc, and the audit OpenZeppelin published covers v0.7.0, not these bytes. Read on 2026-12-24: the code entry on mainnet was live until ledger 68054447. A testnet reset removes the explorer page of the rehearsal freeze; its envelope is kept in the transaction archive.',
      },
      {
        id: 'passkey-readiness',
        title: 'Relay and operator configured, the readiness endpoint reports every step ready',
        status: 'done',
        evidence: [
          {
            label: 'Passkey status, mainnet',
            href: `${BACKEND}/api/stellar/passkey/status?network=stellar:pubnet`,
            kind: 'endpoint',
            caption: 'The live status answer: "readiness.everyStepReady" reads true, and under "readiness.steps" each of the five steps reads ready with its own sentence: relay key, operator key, account code current, verifier reachable, budget store persistent.',
          },
        ],
        note: 'Read on 2026-12-24 at 18:16 UTC: 5 of 5 steps ready, everyStepReady true. At 17:31 UTC the same read showed 3 of 5; the two host settings that were missing, the relay key X402_STELLAR_PUBNET_OZ_KEY and the operator key STELLAR_PUBNET_SIGNER_SECRET, were set at about 17:49 UTC, and the answer names the operator account GDLAJM25... What the evidence does not show: a passkey transaction on mainnet, which is the next row and has not been run. Ready here means configured and readable: the endpoint reports that the relay key is set, not that the relayer has accepted a request with it. The read is live, so it changes if a setting is removed or an entry it depends on expires.',
      },
      {
        id: 'passkey-mainnet-run',
        title: 'A passkey account deploy and a passkey-signed freeze, fee payer named',
        status: 'open',
        evidence: [JOURNEY_DIR],
        note: 'No passkey journey has been run on mainnet yet. The two host settings it needs are in place since 2026-12-24 (the row above). Needs a person with a device passkey on mainnet: one account deploy and one passkey-signed freeze, each with its transaction and the account that paid its fee. None is recorded here yet.',
      },
      {
        id: 'passkey-relay-budgets',
        title: 'Relay budgets that survive a restart',
        status: 'in-progress',
        evidence: [
          {
            label: 'Passkey status, mainnet',
            href: `${BACKEND}/api/stellar/passkey/status?network=stellar:pubnet`,
            kind: 'endpoint',
            caption: 'The live status answer; under "readiness.steps" the step "Budget store persistent" is true and says the counters are kept in Postgres, read at start and written after every change.',
          },
          {
            label: 'The restart test',
            href: repoFile('mcp/src/stellar-passkey-budgets.test.ts'),
            kind: 'file',
            caption: 'The test "RESTART: what one process counted, the next one starts from". It is source code and support only, not an observed restart.',
          },
        ],
        note: 'Since the release of 2026-12-24 the budgets are written to the database of the server after every change and read back at start, and the status endpoint reads Budget store persistent true (read on 2026-12-24 at 17:31 UTC). A test in the repository shows a second set of budgets starting from the counts of the first, with an in-memory stand-in for the database. Not shown yet: a recorded read of the live counters before and after a real restart; every live counter read 0 that day, on both networks. Limits: one server instance; a charge is written just after it is made, so a process killed in between loses that one charge.',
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
            label: 'Stellar custody record',
            href: `${DOCS}/chains/stellar-custody`,
            kind: 'page',
            caption: 'The custody record: role, weight and thresholds per signer as read from the ledger on 2026-12-24, public keys only. The device class column is not filled in yet.',
          },
          {
            label: 'Owner account',
            href: mainnetAccount(OWNER_ACCOUNT),
            kind: 'page',
            caption: 'The owner account on mainnet; its signers and thresholds show three signers of weight 1 and a threshold of 2.',
          },
        ],
        note: 'The record is live in the docs: role, weight and thresholds per signer, read from the ledger on 2026-12-24 (three signers of weight 1, every threshold 2). Missing: the device class of each key, which only the key holder can state. Read on 2026-12-24 at 18:16 UTC, our status endpoint reports the operator key as set on the host.',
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
        status: 'done',
        evidence: [
          {
            label: 'Rotation runbook (Runbook 3)',
            href: `${DOCS}/chains/stellar-runbooks#runbook-3-rotating-the-operator-and-the-fee-payer`,
            kind: 'page',
            caption: 'Runbook 3: the numbered steps to replace the vault operator (the owner calls set_operator) and the fee payer (new account, hosting setting, status check, one paid call), and what is written down for every rotation.',
          },
          {
            label: 'Rotation guidance in SECURITY.md',
            href: `${repoFile('SECURITY.md')}#rotation-guidance`,
            kind: 'file',
            caption: 'The older, shorter guidance for server keys: sweep, set the new key in hosting, redeploy, confirm a settlement. It does not cover replacing a vault operator.',
          },
        ],
        note: 'The runbook is written, and its commands were checked against the contract source and stellar CLI 30.0.1. It has not been carried out yet on any network: its own table of recorded rotations is empty, which is the next row. Its operator steps assume the operator key is a hosting setting; read on 2026-12-24 at 18:16 UTC, our status endpoint reports that key as set on the host.',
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
            label: 'Stellar operations page, the calendar',
            href: `${DOCS}/chains/stellar-operations#the-key-and-balance-calendar`,
            kind: 'page',
            caption: 'The calendar: agent key expiries, fee payer XLM, vault USDC and rent dates, with the alert thresholds and the values read on 2026-12-24.',
          },
          {
            label: 'Weekly job, run of 2026-12-24',
            href: workflowRun('51635301796'),
            kind: 'run',
            caption: 'The first run of the weekly job with the calendar step. It ended red, and one of its two error notes is the calendar check: a row under its threshold or unreadable. The table needs a sign-in.',
          },
          {
            label: 'The calendar table of the second run of 2026-12-24, as a file',
            href: repoFile('soroban/releases/watch-runs/2026-12-24-stellar-ops-51657186269.log'),
            kind: 'file',
            caption: 'The log of the second run of that day (run 51657186269, 19:57 UTC). Its step "Key and balance calendar" prints the table as read at 19:58 UTC and ends with: rows 64: alerting 2, unreadable 0, past a threshold but report-only 11. The two alerting rows are the instance and the code of the Ed25519 verifier on mainnet.',
          },
          {
            label: 'Test alert issue',
            href: issue(133),
            kind: 'page',
            caption: 'The issue the alert job opened for the test alert, labeled stellar-alert and test: the same path a real alert takes.',
          },
        ],
        note: 'The calendar and its thresholds are live in the docs, and both jobs are on the default branch since 2026-12-24. The weekly job ran twice with the calendar step that day (17:33 and 19:57 UTC), both times started by hand and both times red on the calendar check, and one test alert is recorded. The calendar table of the second run is in the log of that run, which is a file in the repository since that evening, because GitHub shows a run summary only to signed-in readers; the table of the first run is not published. Missing: the figures on the docs page read again after the mainnet upload of that day. No vault has an agent key expiry set on chain, so there is no key date on the calendar today, and top-ups have no dates: they follow the balance thresholds. Alerts reach people through GitHub only; there is no pager.',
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
            label: 'Alert run of 2026-12-24, 17:28 UTC',
            href: workflowRun('51634596633'),
            kind: 'run',
            caption: 'The first run of the alert job on main, started by hand: it read both networks and opened five alerts. It is red on purpose; a red run is a run that raised an alert.',
          },
          {
            label: 'Alert: set_frozen',
            href: issue(129),
            kind: 'page',
            caption: 'The issue the job opened for a set_frozen call on a testnet rehearsal vault, with its transaction, ledger and time.',
          },
          {
            label: 'Alert: withdraw',
            href: issue(131),
            kind: 'page',
            caption: 'The issue the job opened for a withdraw call on the same vault, with its transaction.',
          },
          {
            label: 'Alert: set_policy',
            href: issue(128),
            kind: 'page',
            caption: 'The issue the job opened for a set_policy call on the same vault, with its transaction.',
          },
          {
            label: 'Alert run of 2026-12-24, 19:57 UTC: the mainnet vault',
            href: workflowRun('51657182095'),
            kind: 'run',
            caption: 'The third run of the alert job, started by hand: it read both networks and opened two alerts, the first alerts for a mainnet vault. It is red on purpose; a red run is a run that raised an alert. The log needs a sign-in, so it is linked as a file below.',
          },
          {
            label: 'Alert: set_policy on the mainnet vault',
            href: issue(137),
            kind: 'page',
            caption: 'The issue the job opened at 19:58 UTC, labeled stellar-alert, for the set_policy call of run 1 on the mainnet vault CCDUKAAC...: network stellar:pubnet, transaction eeaace5a..., ledger 66168645, closed at 17:50:54 UTC.',
          },
          {
            label: 'Alert: set_frozen on the mainnet vault',
            href: issue(138),
            kind: 'page',
            caption: 'The issue the job opened at 19:58 UTC, labeled stellar-alert, for the freeze of run 1 on the same vault: network stellar:pubnet, transaction ebfe29c0..., ledger 66168680, closed at 17:53:49 UTC, event data frozen true.',
          },
          {
            label: 'The output of that alert run, as a file',
            href: repoFile('soroban/releases/watch-runs/2026-12-24-stellar-alerts-51657182095.log'),
            kind: 'file',
            caption: 'The log of run 51657182095. Its step "Read events and raise alerts" prints the mainnet ledgers it read (66168401 to 66170173, cursor 66168413), two lines "ALERT opened" that name the issues 137 and 138, and the line "RED ON PURPOSE: an alert was raised."',
          },
          {
            label: 'What is watched and the thresholds',
            href: `${DOCS}/chains/stellar-operations#what-is-monitored`,
            kind: 'page',
            caption: 'The table of checks: what is watched, by which job, and when each goes red, with the thresholds below it.',
          },
          {
            label: 'Release record of the run 1 vault',
            href: repoFile('soroban/releases/pubnet-journey-vault-2026-12-24.json'),
            kind: 'file',
            caption: 'The record that names the mainnet vault CCDUKAAC... of run 1, written by hand from ledger reads. A vault named by a record in this directory is a published vault, which is what puts it on the watch list. The record shows that the vault is on the list; the alerts raised for it are the two mainnet issues linked above.',
          },
        ],
        note: 'Missing: a run started by the schedule. Read with the GitHub command line on 2026-12-24 at 20:51 UTC, the alert job had run three times (17:28, 17:31 and 19:57 UTC), and a person started all three by hand; no scheduled run of it existed yet, so an alert that reaches us without anyone looking is not shown. Done when the first scheduled run is linked here. The alerts of the first run are real set_frozen, withdraw and set_policy events on a testnet rehearsal vault; the second run raised the test alert of the next row. The one mainnet vault on the watch list at the time of those two runs, CB5LYXFK..., had emitted no event in the seven days the network keeps when they read it. The vault created on 2026-12-24 in item 4, CCDUKAAC..., did not exist yet when those two runs read the network (it was created at 17:49 UTC), and neither the chain registry nor a release record named it until a record was added that evening, so its set_policy call (17:50 UTC) and its freeze (17:53 UTC) raised no alert when they happened. The third run (51657182095, started by hand at 19:57 UTC, after that record was on the default branch) read on from the last ledger the job had read, 66168413, which is before both calls. It read both calls and opened one issue for each at 19:58 UTC, about two hours after the calls: #137 for set_policy and #138 for set_frozen. They are the first alerts for a mainnet vault. That run ended red on purpose, which is what the job does when it raises an alert, and its log is now a file in the repository (soroban/releases/watch-runs/2026-12-24-stellar-alerts-51657182095.log). From here on the job watches that vault for set_frozen, withdraw, set_policy, set_operator and set_session_key_expiry calls and is built to open an issue for each in its next run. Shown so far: set_policy and set_frozen on this vault, and withdraw on a testnet vault only, each from a run a person started; set_operator and set_session_key_expiry have not been seen in a live event yet. No large-payment or low fee-payer alert has fired for real. The schedule asks for a run every 30 minutes; GitHub has been starting the scheduled jobs of this repository four to eight hours apart (read 2026-12-24), so an alert can arrive hours late. Nothing is lost in between, because the job resumes from the last ledger it read. Alerts are GitHub issues, seen by whoever watches the repository, and a failed-run email that GitHub sends to one account. There is no pager, and only published vaults are watched.',
      },
      {
        id: 'monitoring-test-alert',
        title: 'One test alert recorded',
        status: 'done',
        evidence: [
          {
            label: 'The test alert issue',
            href: issue(133),
            kind: 'page',
            caption: 'One issue titled "TEST alert, not a real event", labeled stellar-alert and test, opened by the alert job through the same code as a real alert.',
          },
          {
            label: 'The run that raised it',
            href: workflowRun('51634994369'),
            kind: 'run',
            caption: 'The manual run of 2026-12-24 with test_alert set; it ends red on purpose, which is what sends the failed-run email.',
          },
        ],
        note: 'The test shows the path from the job to a labeled issue and a red run. The failed-run email is the second channel; GitHub sends it to one account and it cannot be shown by a public link. The log of the run needs a GitHub sign-in; the run page and the issue do not. A test alert is not a real event.',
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
            caption: 'Read live when the page opens, each value with its read time: backend reachable, commit and running since, and per payment rail reachable, selling and last settlement.',
          },
        ],
        note: 'The status page is live and reads the service each time it is opened. Missing: uptime monitoring. The only outside checks are two GitHub scheduled jobs that start four to eight hours apart (read 2026-12-24), so no uptime is measured and a short outage between two runs is not recorded. Done when a monitor that checks at a fixed short interval publishes its history at a public link.',
      },
      {
        id: 'hosting-paid',
        title: 'Paid hosting, so the service does not sleep',
        status: 'in-progress',
        evidence: [
          {
            label: 'Backend health',
            href: `${BACKEND}/health`,
            kind: 'endpoint',
            caption:
              'Answers at once with status "ok", the commit it runs and "startedAt", the time the running process started. Every release restarts the process, so startedAt is the time of the latest release.',
          },
        ],
        note: 'Not marked done, because no public link shows the plan: the invoice is not public, and the hosting file in the repository still names the free plan (broken list, B-15). On a paid plan since 2026-12-15 by our own statement, later than the first sprint week the SOW named. The link is uptime evidence, not an invoice: it shows that the backend answers at once, which commit it runs and when the running process started. It does not show the plan. Every release restarts the process, so a recent start time there is a release, not a sleep. This row is about the backend at the link.',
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
            label: 'Broadcast paths and the risk acceptance',
            href: `${DOCS}/chains/stellar-operations#broadcast-paths`,
            kind: 'page',
            caption: 'The two broadcasters and, in the warning box, the risk acceptance dated 2026-12-24: the second path is not tested end to end on mainnet, and why that is accepted for now.',
          },
          {
            label: 'Which broadcaster runs now',
            href: `${BACKEND}/api/x402/stellar/status`,
            kind: 'endpoint',
            caption: 'Live: under networks, each network shows broadcaster self and the fee payer account that sends its transactions.',
          },
        ],
        note: 'A written risk acceptance dated 2026-12-24 is live in the docs: the second broadcaster (OpenZeppelin Channels) has unit tests only and has settled no mainnet sale, and there is no failover inside one sale. Missing: the risk acceptance does not yet cover the single RPC host that every transaction is sent through, and one reason it gives, that the fee payer balance is watched every 30 minutes, is not what the schedule delivers. This is a written acceptance, not a test.',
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
        status: 'done',
        evidence: [
          {
            label: 'Stellar runbooks',
            href: `${DOCS}/chains/stellar-runbooks`,
            kind: 'page',
            caption: 'Four runbooks: incident with freeze first (command line, Stellar Lab or 2-of-3 co-signing, none of which uses our site or backend), key compromise, key rotation, rent.',
          },
          {
            label: 'The runbooks as a file on main',
            href: repoFile('docs/chains/stellar-runbooks.mdx'),
            kind: 'file',
            caption: 'The source of the runbooks page.',
          },
          {
            label: 'The freeze the runbook uses as its example',
            href: mainnetTx('c003e3fed6d39d820da51ea281b6d17fc910961bee88163ef8fb6fa084e059cf'),
            kind: 'tx',
            caption: 'Successful on 2026-08-24: one call to set_frozen on the mainnet vault from the owner account.',
          },
        ],
        note: 'The runbooks are written, and their commands were checked against the contract source and the stellar command line tool on 2026-12-24; they were not each run on mainnet that day. The examples are the freeze of 2026-08-24 and the two-signature unfreeze of 2026-08-25. A freeze through Stellar Lab has not been recorded, and the table of recorded rotations is empty.',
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
            caption: 'The vault operator account on mainnet; the row is done when its home domain reads a-identity.xyz.',
          },
          {
            label: 'Fee payer account',
            href: mainnetAccount(FEE_PAYER_ACCOUNT),
            kind: 'page',
            caption: 'The x402 fee payer account on mainnet, a different account from the operator; the row is done when its home domain reads a-identity.xyz.',
          },
        ],
        note: 'Read from Horizon on 2026-12-24: none of the three accounts in our stellar.toml (owner, operator, x402 fee payer) has a home domain. Needs one set_options transaction per account on mainnet; the owner one needs two of its three signers. A fourth mainnet account of ours, the identity key GD6YPJKG... kept for the Stellar-8004 registration, is not in stellar.toml and has no home domain either; it needs the same transaction.',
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
            caption: 'Everything found broken, confusing or stale in the review of 2026-12-24, each row with its fix link and its status.',
          },
        ],
        note: 'The list is on main and the link opens. Missing: fixes for the rows about public copy that are still open on it (B-08 who paid on /proof/stellar, B-09 the rent extensions and the sale count on /proof/stellar, B-15 the hosting plan in render.yaml, B-23 one price source, B-29 the two counts of open findings); a status pass over the list itself, which still describes main before this release and shows B-11, B-12 and B-14 as in progress although those pages are live; and the caveat on /proof/stellar that says no Soroban identity registry exists.',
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
        status: 'done',
        evidence: [
          {
            label: 'Terms',
            href: `${SITE}/terms`,
            kind: 'page',
            caption: 'The terms page. The risk disclosure at the top says the vault contract has had no third-party audit, a vault owner can never be changed and Circle can freeze USDC.',
          },
          {
            label: 'Privacy',
            href: `${SITE}/privacy`,
            kind: 'page',
            caption: 'The privacy page: what we keep, who else sees it and how to have it deleted.',
          },
        ],
        note: 'Written by the team. Each page says at the top that the team wrote it and that it is not legal advice. No lawyer has reviewed the pages; the pages do not say that in words. Still open, and marked as open on the pages: the legal name of the company (both pages), which law and courts apply (terms), a postal address and the legal ground for each transfer of data abroad (privacy).',
      },
      {
        id: 'legal-tr',
        title: 'Terms and privacy in Turkish, with the KVKK data notice',
        status: 'done',
        evidence: [
          {
            label: 'Terms, Turkish',
            href: `${SITE}/tr/terms`,
            kind: 'page',
            caption: 'The Turkish terms page, with the same risk disclosure at the top.',
          },
          {
            label: 'Privacy, Turkish',
            href: `${SITE}/tr/privacy`,
            kind: 'page',
            caption: 'The Turkish privacy page.',
          },
          {
            label: 'KVKK data notice, Turkish',
            href: `${SITE}/tr/privacy#kvkk`,
            kind: 'page',
            caption: 'The data notice under Turkish law no. 6698, on the Turkish privacy page.',
          },
        ],
        note: 'Written by the team, with no review by a lawyer; each page says at the top that it is not legal advice. The KVKK notice is published but not complete, and says so: it does not yet name the legal entity of the data controller or a postal address, and it does not say which article 9 condition covers each transfer abroad. The Turkish terms page leaves the same items open as the English one: the legal name, and which law and courts apply.',
      },
      {
        id: 'legal-pilot-consent',
        title: 'Pilot consent in both languages',
        status: 'done',
        evidence: [
          {
            label: 'Pilot consent',
            href: `${SITE}/terms#pilot-consent`,
            kind: 'page',
            caption: 'The pilot consent section of the terms page: seven rows on what a participant agrees to.',
          },
          {
            label: 'Pilot consent, Turkish',
            href: `${SITE}/tr/terms#pilot-consent`,
            kind: 'page',
            caption: 'The same section on the Turkish terms page.',
          },
        ],
        note: 'The consent is a section of the terms pages, not a page of its own, and taking part counts as agreeing: nothing records the consent of a participant. The mainnet gate on /stellar links the terms page; the wallet vault page does not.',
      },
      {
        id: 'legal-regulatory-position',
        title: 'Regulatory position page',
        status: 'done',
        evidence: [
          {
            label: 'Regulatory position',
            href: `${DOCS}/chains/stellar-regulatory-position`,
            kind: 'page',
            caption: 'The position in the docs: owner keys are user-held, the server never holds an owner key and cannot withdraw, no fiat, not an anchor, and what Circle can do to USDC.',
          },
        ],
        note: 'Our own statement, dated 2026-12-24, for Stellar only. It is not legal advice and no lawyer or regulator has reviewed it. It also says what the server can hold: a limited agent key that the owner can freeze or replace.',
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
        status: 'done',
        evidence: [
          {
            label: 'Assurance results, 2026-12-24',
            href: repoFile('soroban/audit/package/results.md'),
            kind: 'file',
            caption: 'The summary table: 107 tests pass, 99.70% line coverage, 137 mutants with none missed, 41,496 fuzz executions, each with its date and exact command.',
          },
          {
            label: 'Mutation run, raw output',
            href: repoFile('soroban/audit/2026-12-24/cargo-mutants.txt'),
            kind: 'file',
            caption: 'The last line of the tool: 137 mutants tested, 125 caught, 11 unviable, 1 timeout. The results file says how the one timeout was re-run alone and caught.',
          },
          {
            label: 'Coverage, raw output',
            href: repoFile('soroban/audit/2026-12-24/cargo-llvm-cov.txt'),
            kind: 'file',
            caption: 'The TOTAL row: 99.82% regions, 98.18% functions, 99.70% lines.',
          },
          {
            label: 'Fuzz run, raw output',
            href: repoFile('soroban/audit/2026-12-24/cargo-fuzz.txt'),
            kind: 'file',
            caption: 'Three attempts, all kept: the second crashed at start-up (SIGSEGV) before it ran any input; the third ends with: Done 41496 runs in 241 second(s).',
          },
          {
            label: 'Contract checks on main',
            href: workflowRun('51631717340'),
            kind: 'run',
            caption: 'The Soroban workflow on merge commit 1b5a0c4, green on a Linux runner: unit tests, clippy, the wasm drift gate and the negative controls.',
          },
        ],
        note: 'Measured on 2026-12-24 on the source (crate 0.1.1, soroban-sdk 30.0.0, commit 1339c9c) that the attested v0.1.3 build was made from, on one macOS arm64 machine. The results file names the hash of the build that machine made itself (6bb24241...), not the attested release (554219a7...). Coverage, mutation and fuzz were not run on Linux and are not CI gates. One mutant timed out in the full run and was caught when re-run alone. The fuzz run was time-boxed to four minutes: 41,496 executions, about twice the August run and still shallow, with no seed corpus committed. An earlier attempt on an older nightly toolchain crashed at start-up (SIGSEGV) before it ran any input; its cause was not traced further. None of this is an audit.',
      },
      {
        id: 'assurance-static-analysis',
        title: 'Free static analysis, each finding fixed or answered',
        status: 'in-progress',
        evidence: [
          {
            label: 'Why neither Soroban analyzer ran',
            href: `${repoFile('soroban/audit/package/results.md')}#7-coinfabrik-scout-could-not-run`,
            kind: 'file',
            caption: 'Sections 7 to 9: the stated reason for each tool, and the answer to each finding of the tools that did run.',
          },
          {
            label: 'CoinFabrik Scout, raw output',
            href: repoFile('soroban/audit/2026-12-24/scout-audit.txt'),
            kind: 'file',
            caption: 'Two attempts with Scout 0.3.16: Failed to build detector library, then Failed to build detector-helper, exit 1 both times. No detector ran.',
          },
          {
            label: 'OpenZeppelin Soroban scanner, raw output',
            href: repoFile('soroban/audit/2026-12-24/openzeppelin-soroban-scanner.txt'),
            kind: 'file',
            caption: 'The scanner builds, then panics with Invalid UTF-8 sequence before it reads the contract, exit 101.',
          },
          {
            label: 'Clippy security lint set, raw output',
            href: repoFile('soroban/audit/2026-12-24/clippy-security-lints.txt'),
            kind: 'file',
            caption: 'The 4 unwrap() errors at storage.rs lines 144, 152, 160 and 168, answered in the results file as finding A6-03.',
          },
        ],
        note: 'Missing: a run of the current CoinFabrik Scout. The run of 2026-12-24 used Scout 0.3.16, which could not build its own driver, so no detector ran; the tool itself reported that 0.3.19 exists, and that version was not tried. The OpenZeppelin scanner was built from its latest upstream commit and panics in its own bundled code before it reads the contract; that stated reason is in the package. So no Soroban-aware analyzer has produced a finding yet. What did run: clippy, cargo audit, cargo deny and cargo geiger, on one macOS arm64 machine. The 4 unwrap() findings are answered (A6-03, accepted), not fixed.',
      },
      {
        id: 'assurance-findings',
        title: 'Open internal findings moved to fixed or accepted, with dates',
        status: 'in-progress',
        evidence: [
          {
            label: 'Remediation log, 2026-12-24',
            href: repoFile('soroban/audit/package/remediation-log.md'),
            kind: 'file',
            caption: 'The count table: 28 fixed, 14 accepted and 20 open on 2026-12-24, plus one new finding; section 3 names what closes each open one.',
          },
          {
            label: 'Design decisions',
            href: repoFile('audit/DESIGN-DECISIONS.md'),
            kind: 'file',
            caption: 'Where the maintainer records each decision with its reason and date; A4-01 and A7-01 are in it and still open.',
          },
        ],
        note: 'Read on 2026-12-24: of 62 internal findings, 28 are fixed, 14 accepted and 20 open, and one new finding was added the same day. None of the open ones is High or Critical; 2 are Medium. Missing: a dated decision by the maintainer for the 9 that need only a decision, wording and test fixes in the contract crate for 8, and 4 small fixes outside the contract, one of them a recorded redeploy rehearsal on testnet. The older register audit/REMEDIATION_LOG.md still counts 25 open; the log in the audit package is the current count.',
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
        status: 'done',
        evidence: [
          {
            label: 'Scope',
            href: repoFile('soroban/audit/package/README.md'),
            kind: 'file',
            caption: 'One contract, the exact commit and files in scope, the build command, the wasm hashes up to v0.1.2, and what is out of scope.',
          },
          {
            label: 'Threat model',
            href: repoFile('soroban/audit/package/threat-model.md'),
            kind: 'file',
            caption: 'Assets, actors, a data-flow diagram with trust boundaries, then STRIDE per actor and per entrypoint.',
          },
          {
            label: 'Invariants',
            href: repoFile('soroban/audit/package/invariants.md'),
            kind: 'file',
            caption: 'The 22 invariants the contract must hold, mapped by name to the tests that hold them; two (INV-12, INV-21) have no committed test.',
          },
          {
            label: 'Test results',
            href: repoFile('soroban/audit/package/results.md'),
            kind: 'file',
            caption: 'Tests, coverage, mutation, fuzz and static analysis: numbers, dates and exact commands, with what is still missing.',
          },
          {
            label: 'Known limits',
            href: repoFile('soroban/audit/package/known-limits.md'),
            kind: 'file',
            caption: 'Eleven limits stated up front: no external audit, no upgrade, a permanent owner, Circle can freeze the USDC, and more.',
          },
          {
            label: 'Remediation log',
            href: repoFile('soroban/audit/package/remediation-log.md'),
            kind: 'file',
            caption: 'Every internal finding with its status on 2026-12-24: 28 fixed, 14 accepted, 20 open.',
          },
        ],
        note: 'A package is preparation for an audit and is not an audit: no auditor has seen it, and it was not checked against the intake list of the Audit Bank. It describes the source at commit 1339c9c. Its hash table stops at v0.1.2 and its text still says the source under review is on testnet only: the attested v0.1.3 build of the same source (554219a7...) was uploaded to mainnet on 2026-12-24, after the package was written, and is recorded in the release record of item 2, not in the package. Two of the 22 invariants (INV-12, INV-21) have no committed test. 20 internal findings are still open (item 12), and all numbers come from one macOS arm64 machine.',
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
        status: 'done',
        evidence: [
          {
            label: 'Archive index',
            href: repoFile('soroban/releases/tx-archive/INDEX.md'),
            kind: 'file',
            caption: 'The table of mainnet transactions kept: hash, ledger, close time, status, what each file stores and where it came from.',
          },
          {
            label: 'Mainnet archive',
            href: repoDir('soroban/releases/tx-archive/stellar'),
            kind: 'file',
            caption: 'One JSON file per mainnet transaction we cite, named by its hash, with the raw envelope and result.',
          },
        ],
        note: 'Read on 2026-12-24 in the evening, after journey run 1 and a walk of every explorer transaction link in the reports, the docs pages, the release records, the paywall kit and this checklist, the archive held 40 mainnet transactions, among them the three rent extensions of item 1, the upload of the v0.1.3 code, the seven transactions of journey run 1 (item 4), the four funding transactions of the spend record and the account code upload of 2026-10-25 by a third party that item 5 cites. No mainnet transaction that walk found is without its file. One file was added after the walk: the paid call of the paywall kit of 20:24 UTC that day (cc367644..., between two accounts of ours and 25 days after the SOW date for that item, 29.11.2026; linked on the D2 card of the proof page), archived with its result meta. The walk itself was not run again, so it does not cover a link added to a page after it. Counted on 2026-12-24 at 20:51 UTC, the archive holds 41 mainnet transactions. Five of the 41 files hold the envelope and result without the result meta, because no free source still served it when the file was written; the index says which. The walk is a one-off: a mainnet transaction made or cited after it is covered only once its own file is added.',
      },
      {
        id: 'archive-testnet',
        title: 'Testnet archive complete before the testnet reset',
        status: 'done',
        evidence: [
          {
            label: 'Archive index',
            href: repoFile('soroban/releases/tx-archive/INDEX.md'),
            kind: 'file',
            caption: 'The dated notes record the check of 2026-12-24 and that the announced reset did not happen; the table lists every testnet transaction kept.',
          },
          {
            label: 'Testnet archive',
            href: repoDir('soroban/releases/tx-archive/stellar-testnet'),
            kind: 'file',
            caption: 'One JSON file per testnet transaction we cite, named by its hash, with the raw envelope, result and result meta.',
          },
        ],
        note: 'The archive holds 175 testnet transactions, each with its result meta, and the index records the check of 2026-12-24 and that the reset announced for 2026-12-16 had not happened. The 77 testnet transactions that the rehearsal reports of this release (reports/stellar-journey/rehearsals) and the paywall kit README cite were added on 2026-12-24, the day they were made: 67 after a walk of every explorer transaction link in the repository found them missing, and the 10 of the wallet owner rehearsal of 19:11 UTC right after that run. That walk is a one-off: a testnet transaction cited after it is covered only once its own file is added, and it has to be added within about a week of its ledger, while the result meta is still served. Testnet transactions are test money and count toward no mainnet result.',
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
        evidence: [
          {
            label: 'The plan, in the audit package',
            href: `${repoFile('soroban/audit/package/known-limits.md')}#1-no-external-audit`,
            kind: 'file',
            caption: 'Section 1: the contract has had an internal review only, and the planned path is an SCF Build Award application and then the Audit Bank of SDF.',
          },
          {
            label: 'What the auditor will receive',
            href: repoFile('soroban/audit/package/README.md'),
            kind: 'file',
            caption: 'The audit-ready package of item 13; its first lines say it is not an audit and claims none.',
          },
        ],
        note: "Open, with its plan: apply for an SCF Build Award, then take the audit-ready package of item 13 through SDF's Audit Bank, which is available only to SCF-funded projects. The application has not been submitted yet and no round or date is set. Until then the contract is unaudited, and the limits of our own mainnet vault stay small: vault CB5LYXFK... had a 1 USDC daily cap and a 0.25 USDC ceiling per payment when read on 2026-12-24.",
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
      'The reference journey: an owner creates a vault, the agent pays inside the limit, the ledger refuses a payment outside it, the owner freezes and withdraws. Run 1 on Stellar mainnet, 2026-12-24: the founder as the owner, with a browser wallet on the live vault page, and our journey script as the agent. Seven transactions are on the ledger and linked below: the vault created by the owner account, the payee allowed, the limits set, 0.05 USDC deposited, 0.001 USDC paid from the vault for one check, a payment over the daily cap refused by the ledger (a FAILED transaction with DailyCapExceeded, which is the evidence), and the freeze. Step 3, the payee check, is a read and has no transaction. Run 1 then stopped at step 6b with verdict FAIL, because of a bug in our own journey script, not in the vault and not in the site: the agent payment held back for after the freeze was built on a sequence number that the refused payment of step 5 had already used, so the network rejected it (txBadSeq) and it never reached a ledger. Not evidenced yet: the refusal of the agent after the freeze, the unfreeze and the withdrawal. The script is fixed: the held payment is now built on the sequence number the run has reached. The corrected line sits only in the wallet owner mode of the script, and that mode passed a testnet rehearsal on 2026-12-24 at 19:11 UTC, with a throwaway key of ours as the owner and not a person in a wallet, in which the payment held back for after the freeze reached a ledger and was refused there with Frozen. That rehearsal is test money and counts for nothing toward the mainnet journey. No second mainnet run exists: read on Horizon on 2026-12-24 at 20:51 UTC, the last transaction of the owner account was still the freeze of run 1 (17:53 UTC), so that account has made no unfreeze and no withdrawal. The script was started again that day at 20:24 UTC and stopped by itself one second later, before submitting anything: the vault was still frozen, and a payment at the per-payment limit (0.01 USDC) no longer fit the daily cap of 0.01 USDC after the 0.001 USDC spent that UTC day, so the refused payment of step 5 could not be built. The report of that start is linked below; it is not a run 2 and has no transaction. Not done: the recorded run by a person outside the team, and the second review cycle. The SOW dates for the two reports (15.11.2026 and 06.12.2026) have passed.',
    links: [
      RUN1_REPORT,
      RUN1_CREATE,
      RUN1_SET_ALLOWED,
      RUN1_SET_POLICY,
      RUN1_DEPOSIT,
      RUN1_PAY,
      {
        label: 'Run 1, step 4: the same payment in the settlement log',
        href: `${BACKEND}/api/x402/stellar/proof?network=stellar:pubnet`,
        kind: 'endpoint',
        caption: 'The live settlement log of our Stellar rail, which lists the latest 25 payments of both networks: the entry with transaction 76fc2da9... is on stellar:pubnet and names the vault CCDUKAAC... as the payer, the tool verify_agent and the outcome settled. That payer is the vault of the founder from run 1, so this is a payment by our own team and not by an outside buyer.',
      },
      RUN1_REFUSAL,
      RUN1_FREEZE,
      JOURNEY_VAULT_PAGE,
      // A run 2, when there is one: its report and its transactions go here, see JOURNEY_RUN2 above.
      ...JOURNEY_RUN2,
      // The second start of 20:24 UTC, which submitted nothing: a report, never an entry of a run 2.
      SECOND_START_REPORT,
      {
        label: 'Testnet rehearsal of the fixed wallet owner mode, 2026-12-24, 19:11 UTC',
        href: repoFile('reports/stellar-journey/rehearsals/testnet-2026-12-24-wallet-owner-191145.md'),
        kind: 'file',
        caption: 'The corrected line of the script, run on testnet: wallet owner mode, with the fixed script as the agent and a throwaway testnet key of our own playing the owner from outside the script. Verdict PASS. Step 5 was refused by the ledger with DailyCapExceeded, the owner key froze the vault, and the payment of step 6b, built before the freeze, reached a ledger and was refused there with Frozen; the unfreeze and the withdrawal followed. Where the report says the owner signed in a browser wallet, that is the stock sentence of this mode: in this rehearsal a key of ours signed the owner steps, not a person in a wallet. A rehearsal in test money: it counts for nothing toward the mainnet journey.',
      },
      {
        label: 'Testnet rehearsal of the hardened script, 2026-12-24',
        href: repoFile('reports/stellar-journey/rehearsals/testnet-2026-12-24-hardened-script.md'),
        kind: 'file',
        caption: 'The journey script after its retry hardening, verdict PASS on testnet through all seven steps, in the other mode of the script: throwaway keys, with the script signing the owner steps too. This mode does not run the corrected line of step 6b, which sits only in wallet owner mode, so this report is not the test of that fix. A rehearsal in test money: it counts for nothing toward the mainnet journey.',
      },
      {
        label: 'Journey script',
        href: repoFile('mcp/scripts/stellar-journey.mjs'),
        kind: 'file',
        caption: 'The script that plays the agent and writes the reports; in wallet owner mode it signs the agent steps only and reads the owner steps back from the ledger.',
      },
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
        caption: 'Everything found broken, confusing or unused, with the fix or the removal of each row that has one: of the 35 rows found on 2026-12-24, 16 are fixed, 6 are fixed in one half, 1 is by design and 12 are open.',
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
    status: 'done',
    caption:
      'The paywall kit a seller installs in front of an API to take USDC on Stellar. Done here means that the two results the success metric of this item asks for exist and the links below open them: the released kit, and one paid call settled through it on Stellar mainnet. It does not mean the SOW date was met. Released on 2026-12-24: @a-identity/stellar-paywall 0.1.0 is on npm (published at 17:49 UTC), its source is under the release tag stellar-paywall-v0.1.0 with the registry tarball attached, and the guide and a runnable example seller are public. The install line is: npm install @a-identity/stellar-paywall express. The package was published by hand with a one-time password, so it carries no npm provenance statement; the tarball hashes on the release page are how to check it. In CI on main the kit passes its own tests, and a buyer made of only the stock @x402 packages is run against a testnet route of our own rail, which is not a seller built with the kit. The first paid call through the released kit settled on Stellar mainnet on 2026-12-24 at 20:24 UTC: 0.01 USDC for one GET /weather of the example seller of the kit, with the kit installed from the public npm registry. Its transaction and its receipt are linked below. Both sides of that call are accounts of ours: our operator account paid, and the receiving account of our own Stellar rail was paid. The seller ran on a machine of ours and not on a public host, and our own facilitator settled the payment. Late: the SOW date for this item was 29.11.2026, so the release and the call are both 25 days after it, and whether they count is the call of the reviewer. Not delivered: a paid call at an API run by a team outside ours (SOW item 2b). No integration session was held, so the integration log the SOW names in its place does not exist either. We have used only one of the two facilitator choices of the kit on mainnet, our own: we have settled no mainnet payment through the kit with OpenZeppelin Channels.',
    links: [
      {
        label: 'Package on npm, registry record',
        href: 'https://registry.npmjs.org/@a-identity/stellar-paywall/0.1.0',
        kind: 'endpoint',
        caption: 'The registry record of version 0.1.0 as JSON: the name, the version, and under "dist" the tarball link with the shasum 36aa132b30165ebec4c7150140dcfc216b8b065d.',
      },
      {
        label: 'Package page on npm',
        href: 'https://www.npmjs.com/package/@a-identity/stellar-paywall/v/0.1.0',
        kind: 'page',
        caption: 'The same version on the npm website, for people: the readme and the install line. It opens in a browser; the website refuses scripted reads, which is why the registry record is linked too.',
      },
      {
        label: 'Release stellar-paywall-v0.1.0',
        href: `${REPO}/releases/tag/stellar-paywall-v0.1.0`,
        kind: 'page',
        caption: 'The release in the repository: the source under the tag, and attached the tarball the registry serves, sha256 3282db577c4e75dbdf797c738eddf3039782decab56f80db9819a3d5884b873f.',
      },
      // The kit's first mainnet paid call: its transaction, its live receipt, the files of the run and the archived copy, see KIT_MAINNET_PAID_CALL above.
      ...KIT_MAINNET_PAID_CALL,
      {
        label: 'Kit source',
        href: repoDir('stellar-paywall'),
        kind: 'file',
        caption: 'The source of the kit in the public repository.',
      },
      {
        label: 'Example seller',
        href: repoDir('stellar-paywall/examples/seller'),
        kind: 'file',
        caption: 'A runnable seller: server.mjs puts the kit in front of one route, and pay.mjs is a buyer that pays it.',
      },
      {
        label: 'Seller guide',
        href: `${DOCS}/chains/stellar-paywall`,
        kind: 'page',
        caption: 'The install guide, with the HTTP codes and retry rules.',
      },
      {
        label: 'CI on main: the kit passes its own tests',
        href: workflowRun('51635045108'),
        kind: 'run',
        caption: 'A green CI run on main of 2026-12-24; its job build-and-test has the step "stellar-paywall\'s own tests", which installs the kit and runs its tests. The log needs a sign-in.',
      },
      {
        label: 'CI on main: a stock @x402 buyer against our testnet route',
        href: workflowRun('51637548610'),
        kind: 'run',
        caption: 'A green run of the job "Stock @x402 client pays our testnet route": a buyer made of only the stock @x402 packages against a route of our own rail, on testnet. The seller is not built with the kit. This run paid, and the next link is the payment; the log of the run needs a sign-in.',
      },
      {
        label: 'The payment that CI run made, on testnet',
        href: testnetTx('579993a47cce29be3d08e7a9e3e90488e8c5efce84d643813217e20be496b2a1'),
        kind: 'page',
        caption: 'Testnet, 2026-12-24: the transaction the stock @x402 buyer of that run signed and our rail settled, after which the route answered HTTP 200. Test money; it counts toward no mainnet result.',
      },
      {
        label: 'Buyer side: trust-guard 0.6.0, registry record',
        href: 'https://registry.npmjs.org/@a-identity/trust-guard/0.6.0',
        kind: 'endpoint',
        caption: 'The registry record of @a-identity/trust-guard 0.6.0, published the same day: the version that carries the Stellar payment path for a buyer.',
      },
      {
        label: 'Settlement log, live',
        href: `${BACKEND}/api/x402/stellar/proof`,
        kind: 'endpoint',
        caption: 'The payments the log of our Stellar rail holds, mainnet and testnet together, read live; it is the source of the receipts on this page. One older mainnet sale (2026-08-27, f213371c...) is on the ledger and not in this log.',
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
      {
        label: 'Actual spend on mainnet, with hashes',
        href: repoFile('soroban/releases/sow3-spend-2026-12-24.md'),
        kind: 'file',
        caption: 'Every mainnet transaction made for this work with the fee the network charged for it, and the total in XLM. The hosting invoice is not public and is not in it.',
      },
    ],
  },
]
