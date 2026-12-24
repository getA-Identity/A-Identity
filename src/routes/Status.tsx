import { useCallback, useEffect, useRef, useState } from 'react'
import { ForDevelopers, Stop } from '../components/proof/parts'
import SiteFooter from '../components/sections/SiteFooter'
import { Notice } from '../components/site/Notice'
import { type OwlPose } from '../components/site/Owl'
import PageStage from '../components/site/PageStage'
import PastChecks from '../components/status/PastChecks'
import PayLines from '../components/status/PayLines'
import ServiceLines from '../components/status/ServiceLines'
import StatusDevelopers from '../components/status/StatusDevelopers'
import VaultLines from '../components/status/VaultLines'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import { apiFetch } from '../lib/api'
import { CHAINS } from '../lib/chains'
import { usePageMeta } from '../lib/head'
import { SETTLEMENT_LOGS } from '../lib/settlement-logs'
import {
  passkeyPath,
  railsOf,
  readGuardrail,
  readJson,
  readRail,
  summaryOf,
  HEALTH_PATH,
  LOADING,
  ONE_READ,
  type Get,
  type Guardrail,
  type Health,
  type Passkey,
  type Rail,
  type RailReads,
  type Read,
  type Summary,
} from '../lib/status'
import { STATUS_META, STATUS_WORDS, summaryLine } from '../lib/status-words'

/**
 * /status: what answers right now, read while the page is open.
 *
 * A visitor may land here while something is wrong, so the page is one line at the top and then
 * four short lists: our service, the ways to pay, the vault path on Stellar, and where the
 * record of past checks is. What is asked and how an answer is read is in lib/status.ts, the
 * words are in lib/status-words.ts, and this file only holds the reads and lays them out.
 *
 * One read when the page opens and one each time the reader asks. There is no timer: the
 * unpaid request is rate limited per caller, and a page left open should not spend that. The
 * first render is "reading" for everybody, so the saved page carries no answer of its own.
 */
const get: Get = (path) => apiFetch(path, ONE_READ)

const RAILS = railsOf(SETTLEMENT_LOGS)
const STELLAR_NETWORKS = CHAINS.filter((c) => c.ecosystem === 'stellar')

/** The owl waits while the page asks, looks down when our service gave no answer, and is at ease otherwise. */
const POSE: Record<Summary['kind'], OwlPose> = { reading: 'thinking', 'no-answer': 'down', 'limits-down': 'down', 'limits-unread': 'neutral', answering: 'neutral' }

export default function Status() {
  usePageMeta(STATUS_META)

  const [health, setHealth] = useState<Read<Health>>(LOADING)
  const [guardrail, setGuardrail] = useState<Read<Guardrail>>(LOADING)
  const [rails, setRails] = useState<Partial<Record<Rail['key'], RailReads>>>({})
  const [passkey, setPasskey] = useState<Record<string, Read<Passkey>>>({})
  const [busy, setBusy] = useState(true)
  const turn = useRef(0)

  /** Asks every question once. It touches the page only when an answer arrives. */
  const ask = useCallback(() => {
    const mine = turn.current + 1
    turn.current = mine
    const current = () => mine === turn.current
    const jobs: Promise<void>[] = [
      readJson<Health>(get, HEALTH_PATH).then((r) => {
        if (current()) setHealth(r)
      }),
      readGuardrail(get).then((r) => {
        if (current()) setGuardrail(r)
      }),
      ...RAILS.map((rail) =>
        readRail(get, rail).then((r) => {
          if (current()) setRails((prev) => ({ ...prev, [rail.key]: r }))
        }),
      ),
      ...STELLAR_NETWORKS.map((c) =>
        readJson<Passkey>(get, passkeyPath(c.caip2)).then((r) => {
          if (current()) setPasskey((prev) => ({ ...prev, [c.caip2]: r }))
        }),
      ),
    ]
    void Promise.all(jobs).then(() => {
      if (current()) setBusy(false)
    })
  }, [])

  /** The button: every line goes back to "reading" first, so no old answer stands beside a new one. */
  const again = () => {
    setBusy(true)
    setHealth(LOADING)
    setGuardrail(LOADING)
    setRails({})
    setPasskey({})
    ask()
  }

  // One read when the page opens and one each time the reader asks. The build stores a copy of
  // this page for readers without scripts. That copy is taken with no backend behind it, so a
  // read made there fails and would be stored as "read failed": the stored copy makes no read
  // and keeps every line on "reading" (scripts/prerender.mjs sets the flag).
  useEffect(() => {
    if ((window as unknown as { __A_IDENTITY_SNAPSHOT__?: boolean }).__A_IDENTITY_SNAPSHOT__ === true) return
    ask()
    return () => {
      turn.current += 1
    }
  }, [ask])

  const summary = summaryOf(health, guardrail, RAILS.flatMap((r) => rails[r.key] ?? []))
  const line = summaryLine(summary)

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage tone="ink" title={STATUS_WORDS.title} lede={STATUS_WORDS.lede} prop={{ owl: POSE[summary.kind] }}>
          <Notice role="status" tone={line.tone} className="max-w-[560px]">
            {line.text}
          </Notice>
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button variant="secondary" onClick={again} disabled={busy}>
              {busy ? STATUS_WORDS.reading : STATUS_WORDS.again}
            </Button>
            <p className="max-w-[40ch] text-small text-foreground/80">{STATUS_WORDS.once}</p>
          </div>
        </PageStage>

        <Stop id="service" title={STATUS_WORDS.service.title} text={<p>{STATUS_WORDS.service.text}</p>}>
          <ServiceLines health={health} guardrail={guardrail} />
        </Stop>

        <Stop id="paying" tone="lilac" title={STATUS_WORDS.pay.title} text={<p>{STATUS_WORDS.pay.text}</p>}>
          <PayLines rails={RAILS} reads={rails} />
        </Stop>

        <Stop id="vault" tone="white" title={STATUS_WORDS.vault.title} text={<p>{STATUS_WORDS.vault.text}</p>}>
          <VaultLines networks={STELLAR_NETWORKS} reads={passkey} />
        </Stop>

        <Stop id="past" tone="ink" title={STATUS_WORDS.past.title} text={<p>{STATUS_WORDS.past.text}</p>}>
          <PastChecks />
        </Stop>

        <ForDevelopers aside="What was asked">
          <StatusDevelopers health={health} guardrail={guardrail} rails={RAILS} railReads={rails} networks={STELLAR_NETWORKS} passkey={passkey} />
        </ForDevelopers>
      </main>
      <SiteFooter call={{ title: 'Know who gets the money before you pay.', to: '/contact', label: 'Talk to us', second: { href: '/proof', label: 'See every payment' } }} />
    </ThemeScope>
  )
}
