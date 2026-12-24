/**
 * The dated SoW 2 section of /proof/stellar: each deliverable is one line with its date and state,
 * and opens to its links and transactions. What the evidence does not prove stands open.
 *
 * Everything here arrives from GET /api/proof/stellar (the `sow2` block and each network's
 * `accountsLinked`), which the backend builds from mcp/src/chains/provenance.ts. Nothing is
 * duplicated into the frontend on purpose: a second copy of a deliverable's status is a
 * second place for it to go stale, and the ledger is the one a test keeps honest.
 *
 * The cost of that choice is stated rather than hidden. The prerendered snapshot of this page
 * cannot reach the backend (production builds call the API same-origin, and the preview
 * server that renders the snapshot has no proxy), so the snapshot and a cold backend both
 * show the waiting state below instead of an empty section or invented rows.
 *
 * Order follows the question a reviewer of SoW 2 asks: what is delivered and when, which
 * accounts are ours and which are an owner's, who holds which authority, and what all of
 * this does not prove.
 */
import { Link } from 'react-router-dom'
import { CopyButton } from '../site/CopyButton'
import { Fold, Folds } from '../site/Fold'
import { Notice } from '../site/Notice'
import { Button } from '../ui/button'
import { Chip, OutLink, Stop, Waiting, linkClass } from './parts'

export type Sow2Status = 'live' | 'pending' | 'not-delivered'

export type Sow2ArtifactRef = {
  txHash: string
  label: string
  date: string | null
  onChain: string | null
  explorerUrl: string | null
}

export type Sow2Deliverable = {
  id: 'D1' | 'D2' | 'D3'
  title: string
  status: Sow2Status
  date: string | null
  caption: string
  links: { label: string; url: string }[]
  artifacts: string[]
  artifactsLinked?: Sow2ArtifactRef[]
}

export type Sow2Report = {
  sprintStart: string
  deliverables: Sow2Deliverable[]
  trustModel: string
  caveats: string[]
}

export type PublishedAccount = {
  role: string
  address: string
  network: string
  custody: string
  usedFor: string
  publishedAt: string
  explorerUrl: string | null
}

/** The slice of a proof network this section reads. */
export type Sow2Network = { chain: string; name: string; accountsLinked?: PublishedAccount[] }

type LoadState = 'loading' | 'unreachable' | 'ready'

const STATUS_LABEL: Record<Sow2Status, string> = {
  live: 'live',
  pending: 'pending',
  'not-delivered': 'not delivered',
}

const STATUS_TONE = { live: 'ok', pending: 'warn', 'not-delivered': 'danger' } as const

/**
 * Custody, toned by whose key it is. An owner's key we never hold reads as the good news it
 * is; a key of ours is marked, because holding it is a fact to publish, not a fault.
 */
function CustodyChip({ custody }: { custody: string }) {
  return <Chip tone={custody.startsWith('owner:') ? 'ok' : custody.startsWith('third party') ? 'muted' : 'warn'}>{custody}</Chip>
}

function SiteOrExternalLink({ label, url }: { label: string; url: string }) {
  if (url.startsWith('/')) {
    return (
      <Link to={url} className={linkClass}>
        {label}
      </Link>
    )
  }
  return (
    <OutLink href={url} mono={false}>
      {label}
    </OutLink>
  )
}

export default function StellarSow2Evidence({
  sow2,
  networks,
  state,
  onRetry,
}: {
  sow2: Sow2Report | null | undefined
  networks: Sow2Network[]
  state: LoadState
  onRetry?: () => void
}) {
  const accounts = networks.flatMap((n) => (n.accountsLinked ?? []).map((a) => ({ ...a, networkName: n.name })))

  return (
    <Stop
      id="delivered"
      title="What was delivered."
      text={
        <>
          <p>
            {sow2
              ? `The SoW 2 evidence. The sprint started ${sow2.sprintStart}. Each deliverable says whether it is live, with its date, or what will appear here when it is.`
              : 'Each SoW 2 deliverable, dated, with the accounts we publish and what the evidence does not prove.'}
          </p>
        </>
      }
      aside={
        <Button asChild variant="secondary">
          <Link to="/app/vault/stellar">Open the live vault panel</Link>
        </Button>
      }
    >
      {/* The older address of this section. It was sent out in a report, so it still leads here. */}
      <span id="sow2-evidence" className="block scroll-mt-40" />
      {!sow2 && state === 'loading' && <Waiting>The evidence loads live from GET /api/proof/stellar.</Waiting>}
      {!sow2 && state !== 'loading' && (
        <Notice
          action={
            state === 'unreachable' && onRetry ? (
              <Button variant="secondary" onClick={onRetry}>
                Try again
              </Button>
            ) : undefined
          }
        >
          {state === 'ready'
            ? 'The backend answered without a SoW 2 section, so it is running an older build. Nothing is shown rather than a copy that could be stale.'
            : 'The evidence loads from the live backend, which may take up to a minute to answer. Nothing here is cached in the page, so until it answers this section stays empty rather than showing old numbers.'}
        </Notice>
      )}

      {sow2 && (
        <Folds>
          {/* Deliverables: date and status on the line; caption, links and transactions inside. */}
          {sow2.deliverables.map((d) => (
            <Fold
              key={d.id}
              title={
                <>
                  <span className="block [text-wrap:pretty]">
                    {d.id}. {d.title}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small font-normal text-foreground/75">
                    <Chip tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</Chip>
                    {d.date ?? 'not yet'}
                  </span>
                </>
              }
            >
              <p>{d.caption}</p>
              {d.links.length > 0 && (
                <ul className="mt-4 grid gap-2.5">
                  {d.links.map((l) => (
                    <li key={l.url}>
                      <SiteOrExternalLink label={l.label} url={l.url} />
                    </li>
                  ))}
                </ul>
              )}
              {(d.artifactsLinked ?? []).length > 0 && (
                <ul className="mt-5 border-t border-border text-small">
                  {(d.artifactsLinked ?? []).map((a) => (
                    <li key={a.txHash} className="border-b border-border py-3.5 leading-snug last:border-0">
                      <span className="block text-foreground">{a.label}</span>
                      <span className="mt-1 block">
                        {a.date && `${a.date} `}
                        {a.explorerUrl ? <OutLink href={a.explorerUrl}>{a.txHash}</OutLink> : <span className="break-all font-mono">{a.txHash}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Fold>
          ))}

          {/* Accounts: every key we hold and every owner we do not, side by side. */}
          <Fold title="Accounts we publish" aside={accounts.length > 0 ? String(accounts.length) : undefined}>
            <p>
              The backend and owner accounts on both Stellar networks. An owner action is evidence that we did not sign it
              only if every key we do hold is listed here to compare against.
            </p>
            {accounts.length === 0 ? (
              <p className="mt-3">The backend published no accounts with this answer.</p>
            ) : (
              <ul className="mt-4 border-t border-border text-small">
                {accounts.map((a) => (
                  <li key={`${a.network}-${a.address}`} className="border-b border-border py-5 last:border-0">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="text-body font-medium text-foreground">{a.role}</span>
                      <CustodyChip custody={a.custody} />
                    </span>
                    <span className="mt-1 block">
                      {a.networkName}, published {a.publishedAt}
                    </span>
                    <span className="mt-1.5 block">{a.explorerUrl ? <OutLink href={a.explorerUrl}>{a.address}</OutLink> : <span className="break-all font-mono">{a.address}</span>}</span>
                    <p className="mt-1.5 leading-relaxed">{a.usedFor}</p>
                    <CopyButton value={a.address} label="Copy address" what={a.role} className="-ml-4" />
                  </li>
                ))}
              </ul>
            )}
          </Fold>

          <Fold title="Who holds which authority">
            <p>{sow2.trustModel}</p>
          </Fold>

          <Fold title="What this evidence does not prove" open>
            <ul className="flex list-disc flex-col gap-3 pl-5">
              {sow2.caveats.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </Fold>
        </Folds>
      )}
    </Stop>
  )
}
