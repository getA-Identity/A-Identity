import '../styles/proof.css'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import ChainLogo from '../components/app/ChainLogo'
import PaymentTrack, { PaymentRow, type Payment } from '../components/proof/PaymentTrack'
import { Chip, EveryNetwork, Fact, ForDevelopers, OutLink, Stop, Waiting, linkClass, tapRow } from '../components/proof/parts'
import { bought, plainOf } from '../components/proof/words'
import SiteFooter from '../components/sections/SiteFooter'
import { Band, nth } from '../components/site/Band'
import { Figures } from '../components/site/Figures'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import StopsNav, { type PageStop } from '../components/site/StopsNav'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import { RollingNumber } from '../components/site/RollingNumber'
import { CHAIN_BY_ID } from '../lib/chains'
import { ago, short } from '../lib/format'
import { usePageMeta } from '../lib/head'
import { isList, isNum, isObj, isStr, maybe, readShape, useSteadyRead } from '../lib/shape'
import { cn } from '../lib/utils'

/**
 * /celo-proof: the Celo settlement log, verbatim, for judges who verify before they trust.
 *
 * Every value on this page is GET /api/celo/proof and GET /api/celo/status verbatim: the
 * x402 settlement log the backend keeps for its Celo rail, plus the configuration that
 * rail is actually running with. Nothing is projected, padded or invented. When nothing
 * has settled yet the counters show real zeros, and when the rail is not configured the
 * page says so and shows the backend's own reason instead of pretending.
 *
 * Internal and test traffic is not filtered out, it is labeled: rows the backend flags
 * as internal render with a visible badge, because a proof page that quietly hides its
 * own traffic is not a proof page. Judges doing manual sybil review are the audience.
 *
 * The page opens with three numbers on the rail, then whose money it was, as two lengths of one
 * line, then the log: the newest eight as tokens on a rail and the rest behind one line. These
 * floors are for a buyer and speak plainly. The configuration, the raw answers and how a row is
 * counted stand in the part for developers.
 *
 * While loading the numbers show placeholders. Every read ends within half a minute (lib/shape.ts),
 * and then each part of the page that has nothing says so in words instead of inventing numbers.
 * The next read, a minute later, takes those words away again. There is never more than one read
 * open, so a slow one can never overwrite a newer snapshot.
 */

type CeloStatus = {
  configured: boolean
  network?: string
  payTo?: string
  facilitator?: string
  reason?: string
  registry?: string
  resolver?: string
}

type CeloSettlement = {
  ts: string | number
  tool: string
  amountUsd: number
  payer?: string
  /** The settlement transaction the facilitator returned, when it returned one. */
  tx?: string
  internal?: boolean
}

type CeloProofData = {
  network?: string
  payTo?: string
  /** Where payments went before the current pay-to, newest first; an older backend omits it. */
  previousPayTo?: { address: string; until: string; note?: string }[]
  configured: boolean
  totalSettlements: number
  totalUsd: number
  /** Optional: an older backend that predates the split simply omits these. */
  internalSettlements?: number
  externalSettlements?: number
  internalUsd?: number
  externalUsd?: number
  /** The backend sends { count, usd } per tool; a bare count is the older shape. Reading the
   *  object as a number is what printed NaN on every chip here. */
  byTool: Record<string, number | { count: number; usd: number }>
  recent: CeloSettlement[]
}

const REFRESH_MS = 60_000
/** Derived from the generated registry mirror, never typed: the registry owns the host. */
const CELO_EXPLORER = CHAIN_BY_ID.celo.explorer
const toolCount = (v: number | { count: number }) => (typeof v === 'number' ? v : v.count)

const nf = new Intl.NumberFormat('en-US')
const usd = (n: number, maxFrac = 6) =>
  `$${n.toLocaleString('en-US', { maximumFractionDigits: maxFrac })}`

/** Normalize a backend timestamp (ISO string, epoch seconds or epoch ms) into a Date. */
const toDate = (ts: string | number) =>
  new Date(typeof ts === 'number' ? (ts < 1e12 ? ts * 1000 : ts) : ts)

const isProof = (v: unknown) =>
  isObj(v) &&
  isNum(v.totalSettlements) &&
  isList(v.recent, (r) => isObj(r) && isStr(r.tool)) &&
  maybe(v.byTool, (b) => isObj(b) && Object.values(b).every((n) => isNum(n) || (isObj(n) && isNum(n.count) && isNum(n.usd)))) &&
  maybe(v.previousPayTo, (l) => isList(l, (a) => isObj(a) && isStr(a.address) && isStr(a.until)))
const isStatus = (v: unknown) => isObj(v) && typeof v.configured === 'boolean'

/** An address that opens on the Celo explorer, because "you can open it" is the whole page. */
function AddrLink({ addr }: { addr: string }) {
  if (!CELO_EXPLORER) return <span className="break-all font-mono">{addr}</span>
  return <OutLink href={`${CELO_EXPLORER}/address/${addr}`} className="inline-flex min-h-11 items-center sm:-my-3">{addr}</OutLink>
}

const isAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v)

/** Payments that stand on the rail before the rest of the log opens. */
const FIRST_ROWS = 8

const STOPS: PageStop[] = [
  { id: 'whose', label: 'Whose money' },
  { id: 'log', label: 'Latest payments' },
  { id: 'rail', label: 'Where the money goes' },
  { id: 'elsewhere', label: 'Check us elsewhere' },
  { id: 'developers', label: 'For developers' },
]

/** One row of the log. Our own rows say so in words: labeled, not hidden. */
function paymentOf(r: CeloSettlement, i: number): Payment {
  const d = toDate(r.ts)
  const when = Number.isNaN(d.getTime()) ? null : ago(d.toISOString())
  return {
    key: `${r.tx ?? r.ts}-${i}`,
    amount: `${usd(r.amountUsd ?? 0)} USDC`,
    what: `for ${bought(r.tool)}`,
    when,
    chips: (r.internal || r.payer) && (
      <>
        {r.payer && (
          <span>
            from <span className="font-mono">{short(r.payer, 4)}</span>
          </span>
        )}
        {r.internal && <Chip tone="warn">our own</Chip>}
      </>
    ),
    link:
      r.tx && CELO_EXPLORER ? (
        <OutLink href={`${CELO_EXPLORER}/tx/${r.tx}`} mono={false} className={tapRow} label={`Receipt: ${usd(r.amountUsd ?? 0)} for ${bought(r.tool)}${when ? `, ${when}` : ''}`}>Receipt</OutLink>
      ) : r.tx ? (
        <span className="font-mono">{short(r.tx, 4)}</span>
      ) : (
        'no receipt recorded'
      ),
    said: `${usd(r.amountUsd ?? 0)} for ${bought(r.tool)}${when ? `, ${when}` : ''}${r.internal ? ', our own' : ''}. Show its receipt.`,
  }
}

/** Another place that shows the same kind of record. */
function Elsewhere({ link, i = 0, children }: { link: ReactNode; i?: number; children: ReactNode }) {
  return (
    <li className="proof-row rise grid min-h-[84px] items-center gap-x-[var(--gap)] gap-y-1.5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" style={nth(i)}>
      <span className="text-body">{link}</span>
      <span className="text-small text-foreground/80">{children}</span>
    </li>
  )
}

export default function CeloProof() {
  usePageMeta({
    title: 'Payments on Celo, one by one | A-Identity',
    description:
      'The payments for our checks on Celo: how much, when, whose money it was, and a receipt anyone can open. Our own are marked, not hidden.',
    canonical: 'https://a-identity.xyz/celo-proof',
  })

  const [status, setStatus] = useState<CeloStatus | null>(null)
  const [proof, setProof] = useState<CeloProofData | null>(null)
  // 'missing' means the backend answered but these endpoints are not deployed yet, which
  // deserves honest copy of its own rather than a generic "unreachable".
  const [failure, setFailure] = useState<null | 'unreachable' | 'missing'>(null)
  const [statusFailed, setStatusFailed] = useState(false)
  const [checkedAt, setCheckedAt] = useState<number | null>(null)
  // Read in an effect, never while rendering: the saved page carries no clock.
  const [now, setNow] = useState(0)

  const read = useCallback(
    (live: () => boolean) =>
      Promise.all([
        readShape<CeloProofData>('/api/celo/proof', isProof)
          .then((data) => {
            if (!live()) return
            setProof(data)
            setFailure(null)
            setCheckedAt(Date.now())
          })
          .catch((e: unknown) => {
            if (!live()) return
            // Keep the last good snapshot if there is one; the freshness caption stays
            // honest about how old it is. Only a page that never loaded shows the note.
            const code = (e as { status?: number }).status
            setFailure(code === 404 || code === 501 ? 'missing' : 'unreachable')
          }),
        readShape<CeloStatus>('/api/celo/status', isStatus)
          .then((data) => {
            if (!live()) return
            setStatus(data)
            setStatusFailed(false)
          })
          .catch(() => {
            if (live()) setStatusFailed(true)
          }),
      ]),
    [],
  )
  const load = useSteadyRead(read, REFRESH_MS)

  // The freshness caption ("checked Ns ago") needs a clock tick, not a data change.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000)
    return () => window.clearInterval(id)
  }, [])

  const st = status
  const p = proof
  const byTool = p ? Object.entries(p.byTool ?? {}) : []
  const recent = p && Array.isArray(p.recent) ? p.recent : []

  const split = p && typeof p.internalSettlements === 'number' ? { own: p.internalSettlements, others: p.externalSettlements ?? 0 } : null
  const ownShare = split && split.own + split.others > 0 ? split.own / (split.own + split.others) : 0
  const noAnswer = !p && failure ? 'No answer' : null
  const payments = recent.map(paymentOf)

  return (
    <ThemeScope className="min-h-screen">
      <main className="proof-page">
        <PageStage
          tone="ink"
          title="Celo payments, one by one."
          lede="The payments for our checks on Celo, read live. Our own are marked, not hidden, and a zero is a real zero."
          above={<EveryNetwork />}
          prop={{ object: 'record' }}
        >
          <p className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2 text-body">
            <ChainLogo id="celo" size={44} />
            <span className="font-semibold">{CHAIN_BY_ID.celo.name}</span>
          </p>
        </PageStage>
        <StopsNav stops={STOPS} />

        <Band stand label="The payments in numbers">
          {/* Shown only when no snapshot has ever arrived: a failed refresh keeps the last good read. */}
          {failure && !proof && (
            <Notice
              role="status"
              className="mb-[var(--head)]"
              action={
                <Button variant="secondary" onClick={load}>
                  Try again
                </Button>
              }
            >
              {failure === 'missing'
                ? 'Our service answered, but it does not offer this list yet. The page starts reading it as soon as it does. Nothing here is made up in the meantime.'
                : 'Our service could not be reached just now. It may be waking up, which can take up to a minute.'}
            </Notice>
          )}
          <Figures
            label="The payments in numbers"
            items={[
              { tone: 'accent', value: p ? nf.format(p.totalSettlements ?? 0) : noAnswer, label: 'payments', note: split ? `${nf.format(split.own)} from our own wallets, ${nf.format(split.others)} from other wallets` : undefined },
              { value: p ? usd(p.totalUsd ?? 0) : noAnswer, label: 'paid in all' },
              { value: p ? nf.format(byTool.length) : noAnswer, label: 'kinds of checks bought' },
            ]}
          />
        </Band>

        {/* The headline number without this floor would read as demand it is not. The split comes
            from the backend, which names our own buyer wallets. */}
        <Stop
          id="whose"
          tone="white"
          title={ownShare >= 0.9 ? 'Almost all of it is our own money.' : ownShare > 0.5 ? 'Most of it is our own money.' : 'Whose money this is.'}
          text={<p>We mark our own payments and leave them in. The money moved either way.</p>}
        >
          {split ? (
            <>
              {/* The same two numbers as lengths. The words under it carry them for everybody. */}
              <div aria-hidden="true" className="shares">
                <span className="draw-line bg-foreground" style={{ flexGrow: split.own }} />
                <span className="draw-line bg-action" style={{ ...nth(4), flexGrow: split.others }} />
              </div>
              <dl className="mt-10 grid gap-x-[var(--gap)] gap-y-8 sm:grid-cols-2">
                <div className="rise">
                  <dt className="flex items-center gap-3 text-figure font-semibold">
                    <span aria-hidden="true" className="h-4 w-4 rounded-full bg-foreground" />
                    <RollingNumber value={nf.format(split.own)} />
                  </dt>
                  <dd className="mt-4 text-body text-foreground/80">
                    are our own: real payments from our own wallets, made to test and to show that paying works. They are
                    not demand.
                  </dd>
                </div>
                <div className="rise" style={nth(1)}>
                  <dt className="flex items-center gap-3 text-figure font-semibold">
                    <span aria-hidden="true" className="h-4 w-4 rounded-full bg-action" />
                    <RollingNumber value={nf.format(split.others)} />
                  </dt>
                  <dd className="mt-4 text-body text-foreground/80">
                    came from wallets that are not ours{typeof p?.externalUsd === 'number' ? `, ${usd(p.externalUsd)} in all` : ''}.
                  </dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="text-lead">
              Real payments from our own wallets are in this list, and each one is marked as our own.
              {p ? ' Our service did not split the total this time, so look at the mark on each row.' : failure ? ' How many there are of each could not be read just now.' : ' How many there are of each is read live. One moment.'}
            </p>
          )}
        </Stop>

        <Band id="log" tone="ink">
          <PaymentTrack
            title="The latest payments, newest first."
            text={<p>Our own payments and tests are marked. Each row links to its receipt in the public record.</p>}
            payments={payments.slice(0, FIRST_ROWS)}
            empty={
              <Waiting>
                {p
                  ? 'No payment yet. The first one appears here within a minute of being paid.'
                  : noAnswer
                    ? 'The list of payments gave no answer just now. This page asks again every minute.'
                    : 'The payments are read live. One moment.'}
              </Waiting>
            }
          >
            {payments.length > FIRST_ROWS && (
              <Fold size="sm" title={`Show ${nf.format(payments.length - FIRST_ROWS)} more`} className="[&>div]:max-w-none [&>div]:pr-0">
                <ul>
                  {payments.slice(FIRST_ROWS).map((x) => (
                    <PaymentRow key={x.key} p={x} />
                  ))}
                </ul>
              </Fold>
            )}
            {p && p.totalSettlements > recent.length && recent.length > 0 && (
              <p className="mt-4 text-small text-foreground/75">
                This page shows the latest {nf.format(recent.length)}. The numbers above count all {nf.format(p.totalSettlements)}.
              </p>
            )}
            <p className="mt-4 max-w-[68ch] text-small text-foreground/80">
              A payment counts once the payment service that Celo runs says it is paid. We do not check that a second time on this page.{' '}
              <Link to="/celo-payment" className={linkClass}>
                The live page
              </Link>{' '}
              compares each payment from outside with the public record.
            </p>
          <Folds className="mt-10">
            <Fold size="sm" title="What was bought" aside={p && byTool.length > 0 ? String(byTool.length) : undefined} className="[&>div]:max-w-none [&>div]:pr-0">
              {byTool.length > 0 ? (
                <dl>
                  {byTool.map(([tool, count]) => (
                    <Fact key={tool} label={<span className="block first-letter:uppercase">{bought(tool)}</span>}>
                      {nf.format(toolCount(count))} paid{typeof count === 'number' ? '' : `, ${usd(count.usd)}`}
                    </Fact>
                  ))}
                </dl>
              ) : (
                <p>{p ? 'Nothing yet. It appears with the first payment.' : failure ? 'This could not be read just now. This page asks again every minute.' : 'This is read live. One moment.'}</p>
              )}
            </Fold>
          </Folds>
          </PaymentTrack>
        </Band>

        {/* Where the money goes now, and the old address nobody should pay any more. Read live, never typed. */}
        <Stop id="rail" tone="white" title="Where the money goes." text={<p>The wallet that is paid for our checks on Celo, read live from our service.</p>}>
          {!st ? (
            <Waiting>{statusFailed ? 'No answer just now. This page asks again every minute.' : 'This is read live. One moment.'}</Waiting>
          ) : (
            <>
              {!st.configured && (
                <Notice tone="careful" title="Nobody can pay us on Celo right now." className="mb-6">
                  The numbers stay at what they really are, a zero included. Nothing is made up to fill the gap.
                </Notice>
              )}
              <dl className="border-t border-border">
                <Fact label="Receiving address">{st.payTo ? <AddrLink addr={st.payTo} /> : 'not set'}</Fact>
                {p?.previousPayTo?.map((prev) => (
                  <Fact key={prev.address} label={`Old address, until ${prev.until.slice(0, 16).replace('T', ' ')} UTC`}>
                    <AddrLink addr={prev.address} />
                    {prev.note && <span className="mt-1.5 block leading-relaxed text-warn">{plainOf(prev.note).say} {plainOf(prev.note).more}</span>}
                  </Fact>
                ))}
              </dl>
              <p className="mt-6 text-small text-foreground/80">Payments made before that day went to the old address, all later ones to the current one.</p>
            </>
          )}
        </Stop>

        <Stop id="elsewhere" tone="lilac" title="Check us somewhere else." text={<p>A proof that lives only on its own page is not much of a proof.</p>}>
          <ul className="border-t border-border">
            <Elsewhere link={<OutLink href="https://a-identity-asp.onrender.com/proof" mono={false} className={tapRow}>Our payments on X Layer</OutLink>}>A closed list of our 120 payments on another network, each with its receipt.</Elsewhere>
            <Elsewhere i={1} link={<Link to="/explorer" className={cn(linkClass, tapRow)}>Look up any agent</Link>}>Who an agent is, how it has behaved and what speaks against it. No account needed, and nothing is made up.</Elsewhere>
            <Elsewhere i={2} link={<OutLink href="https://github.com/getA-Identity/A-Identity" mono={false} className={tapRow}>Our code on GitHub</OutLink>}>Every line of this page and of the service behind it, open to read.</Elsewhere>
          </ul>
          <p className="mt-8 text-small leading-relaxed text-foreground/75">
            {checkedAt ? `Read ${Math.max(0, Math.round((now - checkedAt) / 1000))}s ago. ` : failure ? 'No answer just now. ' : 'Waiting for the first answer. '}
            This page reads everything again every 60 seconds.
          </p>
        </Stop>

        {/* The configuration the backend actually runs with, how a row is counted, and where to make the same read. */}
        <ForDevelopers aside="How it is counted">
          <p>
            Counted from the settlement log, never estimated. A zero here is a real zero; the first paid call moves it. A row
            recorded before a pay-to switch was paid to the earlier address, with its end date; later rows to the
            current one. The other rows are read from GET /api/celo/status on every refresh; none of it is hardcoded into this page.
          </p>
          <dl className="mt-6 border-t border-border">
            {st && (
              <>
                <Fact label="State">{st.configured ? <Chip tone="ok">configured</Chip> : <Chip tone="warn">not configured yet</Chip>}</Fact>
                {!st.configured && <Fact label="Reason">{st.reason ?? 'The backend has not been given its Celo settlement credentials.'}</Fact>}
                <Fact label="Network">{st.network ?? 'unknown'}</Fact>
                <Fact label="Pay-to address">{st.payTo ? <AddrLink addr={st.payTo} /> : 'not set'}</Fact>
                <Fact label="Facilitator">{st.facilitator ?? 'not set'}</Fact>
                {typeof st.registry === 'string' && st.registry && <Fact label="Registry">{isAddress(st.registry) ? <AddrLink addr={st.registry} /> : st.registry}</Fact>}
                {typeof st.resolver === 'string' && st.resolver && <Fact label="Resolver">{isAddress(st.resolver) ? <AddrLink addr={st.resolver} /> : st.resolver}</Fact>}
              </>
            )}
            {p?.previousPayTo?.map((prev) => prev.note && <Fact key={prev.address} label="Note on the old pay-to">{prev.note}</Fact>)}
            {byTool.length > 0 && <Fact label="Tools">{byTool.map(([tool, count]) => `${tool} ${nf.format(toolCount(count))}`).join(', ')}</Fact>}
            <Fact label="The same as JSON">
              <OutLink href="https://a-identity.xyz/api/celo/proof">GET /api/celo/proof</OutLink> and{' '}
              <OutLink href="https://a-identity.xyz/api/celo/status">GET /api/celo/status</OutLink>
            </Fact>
          </dl>
        </ForDevelopers>
      </main>
      <SiteFooter call={{ title: 'Know who gets the money before you pay.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } }} />
    </ThemeScope>
  )
}
