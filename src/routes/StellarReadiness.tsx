import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import ReadinessItem from '../components/proof/ReadinessItem'
import { StatusTag } from '../components/proof/ReadinessParts'
import { Stop, linkClass } from '../components/proof/parts'
import SiteFooter from '../components/sections/SiteFooter'
import { Band, type Tone } from '../components/site/Band'
import { Figures } from '../components/site/Figures'
import { Notice } from '../components/site/Notice'
import PageStage from '../components/site/PageStage'
import StopsNav, { type PageStop } from '../components/site/StopsNav'
import ThemeScope from '../components/ThemeScope'
import { useHashOpen } from '../hooks/useHashOpen'
import { usePageMeta } from '../lib/head'
import { LAST_REVIEWED, readinessCounts } from '../lib/stellar-readiness'
import { READINESS_GROUPS, READINESS_PAGE, STATUS_ORDER, STATUS_WORDS, groupItems, longDate, readinessFigures } from '../lib/stellar-readiness-words'

/**
 * /stellar/readiness: the Mainnet Readiness Checklist of SOW 3, deliverable D3.
 *
 * The page renders lib/stellar-readiness.ts and adds no claim of its own: every status, link
 * and note comes from that file, and a test holds the file to "done only with a link to the
 * result". Its own sentences are lib/stellar-readiness-words.ts. Nothing here is fetched, so the
 * page reads the same with our service down, and it needs no wallet and no sign-in.
 *
 * Each item says in plain words what "ready" means and how far it is. The results the plan
 * names, with their links, stand under it in the part for developers.
 */

const HOW_TO_READ = 'how-to-read'

const STOPS: readonly PageStop[] = [{ id: HOW_TO_READ, label: READINESS_PAGE.readStop }, ...READINESS_GROUPS.map((g) => ({ id: g.id, label: g.stop }))]

/** Cream and white in turn, for reading. The audit by someone else stands where things are checked. */
const toneOf = (at: number, last: boolean): Tone => (last ? 'lilac' : at % 2 ? 'white' : 'cream')

export default function StellarReadiness() {
  usePageMeta(READINESS_PAGE.meta)

  // A report or the proof page links to an item or to one result by its id.
  useHashOpen()

  const counts = readinessCounts()
  const figures = readinessFigures(counts)

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage
          tone="ink"
          title={<span data-names>{READINESS_PAGE.title}</span>}
          lede={READINESS_PAGE.lede}
          above={
            <Link
              to={READINESS_PAGE.back.to}
              className="group -ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-small text-foreground/80 transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft size={17} aria-hidden="true" className="transition-transform duration-200 ease-[var(--ease-enter)] group-hover:-translate-x-1 motion-reduce:transition-none" />
              {READINESS_PAGE.back.label}
            </Link>
          }
          prop={{ object: 'record' }}
        >
          <p className="max-w-[52ch] text-small text-foreground/80">
            Last reviewed <time dateTime={LAST_REVIEWED}>{longDate(LAST_REVIEWED)}</time>. {READINESS_PAGE.byHand}
          </p>
        </PageStage>
        <StopsNav stops={STOPS} />

        <Band stand label={READINESS_PAGE.figures}>
          <Figures label={READINESS_PAGE.figures} items={figures.map((f, i) => (i === 0 ? { ...f, tone: 'accent' as const } : f))} />
        </Band>

        <Stop
          id={HOW_TO_READ}
          tone="white"
          title={READINESS_PAGE.readTitle}
          text={
            <>
              <p>{READINESS_PAGE.readRule}</p>
              <p>{READINESS_PAGE.readLinks}</p>
            </>
          }
        >
          <dl className="border-t border-border">
            {STATUS_ORDER.map((s) => (
              <div key={s} className="rise grid gap-x-6 gap-y-2 border-b border-border py-6 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <dt>
                  <StatusTag status={s} />
                </dt>
                <dd className="max-w-[60ch] text-body text-foreground/80">{STATUS_WORDS[s].rule}</dd>
              </div>
            ))}
          </dl>
          <Notice tone="careful" className="mt-8">
            {READINESS_PAGE.noAudit}{' '}
            <Link to={READINESS_PAGE.proofLink.to} className={linkClass}>
              {READINESS_PAGE.proofLink.label}
            </Link>
          </Notice>
        </Stop>

        {READINESS_GROUPS.map((group, at) => {
          // The external audit is the last floor. Its one row is its plan, so it stands open.
          const last = at === READINESS_GROUPS.length - 1
          return (
            <Stop key={group.id} id={group.id} tone={toneOf(at, last)} title={group.title} text={<p>{group.lede}</p>}>
              <div className="border-t border-border pt-8">
                {groupItems(group).map((item) => (
                  <ReadinessItem key={item.id} item={item} open={last || undefined} />
                ))}
              </div>
            </Stop>
          )
        })}
      </main>
      <SiteFooter call={READINESS_PAGE.call} />
    </ThemeScope>
  )
}
