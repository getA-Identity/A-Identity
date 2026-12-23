/**
 * Deploy a vault you own, from your own wallet, in three transactions:
 *
 *   1. deploy AgentSpendPolicy with owner = the connected account and the operator the owner
 *      pastes (never preset: whose key the agent uses is the owner's decision),
 *   2. setSessionKeyExpiry(chain time + the lifetime chosen), signed by the owner, so the
 *      operator's authority is bounded in time before the vault holds anything,
 *   3. fund it with a USDC transfer.
 *
 * Funding comes last on purpose: money never sits in a vault whose key is unbounded. Between
 * steps 1 and 2 the page shows a loud banner. The setup is saved in this browser right BEFORE the
 * wallet is asked to deploy (with the address the deploy should create) and again after every
 * hash, so a reload, a closed tab or a phone wallet that approves late resumes where it stopped.
 * A-Identity signs none of it; each step is simulated as the owner, then signed in the owner's
 * wallet, and each counts only once its receipt carries what it should. Where the setup stands is
 * decided by setupStep (tx-rules.ts), where the live vault wins over a record that is only pending.
 * A deploy whose receipt names a contract is never called no vault, even when that contract does not
 * read back as asked: it stays in the setup with its banner and a link to its page.
 *
 * On Arc Mainnet the page also asks the server to count the vault on /proof/arc once its agent key has
 * an end date (useVaultCount), as the vault's own page does for an owner who left this view. No
 * signature, best effort, and nothing above depends on it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, Loader2, ShieldAlert } from 'lucide-react'
import type { Chain } from '../../../lib/chains'
import { track } from '../../../lib/analytics'
import { countableDeploy, endDateFromRead, setupStage, type Listing } from '../../../lib/arc/vault-count'
import { AFTER_SETUP, AGENT_KEY_CAN, AGENT_KEY_CANNOT, AGENT_KEY_FEES, CALL_FEE_ABOUT, CONFIRMATIONS, COUNTS_ONCE_END_DATE, DAILY_LIMIT_TWICE, FEES_LINE, GIVE_THE_AGENT, IF_A_STEP_FAILS, NO_HASH_LINE, OWNER_KEY_LINE, OWNER_PAYMENT_COUNTS, REVIEW_LINE, SAVE_LINK_LINE, USE_ANOTHER_ACCOUNT, WALLET_GONE, WALLET_MAY_REPRICE, WHAT_IS_A_VAULT, WRONG_ACCOUNT, WRONG_OWNER_WAY_OUT, networkPrompt } from '../../../lib/arc/deploy-copy'
import { walletChainName } from '../../../lib/evm-chain'
import { loadSetup, loadTx, saveTx, type SetupState, type TxRecord } from '../../../lib/arc/pending'
import { FUND_RISK } from '../../../lib/arc/ours'
import { deployReadback } from '../../../lib/arc/receipt'
import { deployEnd, fundAsked, fundSent, fundingInDoubt, fundingUnresolved, liveOf, pageTxOnStep3, predictedVault, readBeforeExpiry, readBeforeFunding, setupDrift, setupStep, stepMovedOn, vaultToLookFor, withRecord, type DeployBack } from '../../../lib/arc/tx-rules'
import { REREAD_MS, newerRead, rereadMs } from '../../../lib/arc/vault-reread'
import {
  ARC_CHAINS,
  addressUrl,
  arcChainFor,
  localTime,
  networkName,
  networkWord,
  READ_FAILURE_TITLE,
  readFailureNext,
  readUsdcFacts,
  readVault,
  usdcOf,
  type VaultSnapshot,
} from '../../../lib/arc/vault-read'
import {
  DEFAULT_AUTO_APPROVE,
  DEFAULT_DAILY_CAP,
  DEFAULT_FUNDING,
  DEFAULT_SESSION_SECONDS,
  SESSION_CHOICES,
  aboveSoftWarn,
  capsRefusal,
  capsWarning,
  formatUnitsExact,
  operatorRefusal,
  parseUnitsExact,
  sameAddress,
  sessionSecondsRefusal,
} from '../../../lib/arc/vault-rules'
import {
  STEP_LABEL,
  TxStop,
  failureOf,
  prepareDeploy,
  prepareOwnerCall,
  preparedStale,
  sendPrepared,
  type PreparedTx,
  type TxStep,
} from '../../../lib/arc/vault-write'
import { Fold, Folds } from '../../site/Fold'
import { RailSteps, type RailStep } from '../../site/RailSteps'
import { Button } from '../../ui/button'
import { Chip, CopyButton, Mono } from '../stellar/bits'
import { INPUT, INPUT_MONO, LABEL, LINK, NOTE, SAY, WELL } from '../stellar/look'
import FailureNotice from './FailureNotice'
import FundForm from './FundForm'
import PreparedView from './PreparedView'
import TxReceipt from './TxReceipt'
import VaultCountNotice from './VaultCountNotice'
import type { ArcSetupStore } from './useArcSetup'
import type { ArcWalletState } from './useArcWallet'
import { recordOf, useArcTx } from './useArcTx'
import { useVaultCount } from './useVaultCount'

const ABOUT = 'mt-2.5 max-w-[60ch] text-[15px] leading-relaxed text-foreground/75'
const PLAIN = 'max-w-[70ch] text-[15px] leading-relaxed text-foreground/75'
const SUB = 'text-[19px] font-semibold tracking-[-0.018em] text-foreground'

/** While a deploy has no hash, the address it should create is looked at this often. */
const LOOK_MS = 15_000
/** How long a wallet that has not answered is waited on before the page says what else it is doing. */
const WALLET_SLOW_MS = 30_000
/** After a failure with the setup kept: the failure's own "try again" is not on offer here. */
const SENDING_NEXT =
  "Check your wallet's activity. If this page finds the vault at its address it carries on from there. If your wallet shows nothing was sent, use the start again button below."
/** After a wallet failure at step 3 with the funding still open: "try again" could send the USDC twice. */
const FUND_ASKED_NEXT =
  "Do not send it again yet: your wallet may have sent it before it stopped. Check your wallet's activity, as the box above says. If the USDC left, this page sees it land and carries on."

/** What the last look at a deploy's address found. Only an answer can say a vault is not there. */
function lookedLine(l: { at: string; status: DeployBack['status']; why: string | null } | null): string {
  if (!l || l.status === 'ok') return ''
  const when = new Date(l.at).toLocaleTimeString()
  if (l.status === 'unreadable') return ` Last look at ${when}: the network did not answer, which says nothing about your vault. This page looks again by itself.`
  if (l.status === 'mismatch') return ` Last look at ${when}: a contract is there, but it does not read back as asked${l.why ? ` (${l.why})` : ''}.`
  return ` Last look at ${when}: no vault there yet.`
}

const STEPS: { key: string; label: string }[] = CONFIRMATIONS.map((c, i) => ({ key: String(i + 1), label: `${i + 1}. ${c.title}` }))

/** Why nothing can be signed right now, and what to do. Shown wherever a step needs the wallet. */
function WalletGap({ wrongAccount }: { wrongAccount?: boolean }) {
  return (
    <p role="alert" className={NOTE.careful}>
      {wrongAccount ? WRONG_ACCOUNT : WALLET_GONE}
    </p>
  )
}

export default function DeployFlow({
  chain: pageChain,
  onChainChange,
  wallet,
  store,
  listing,
  onReadListAgain,
  onOpenVault,
  onClose,
}: {
  chain: Chain
  onChainChange: (caip2: string) => void
  wallet: ArcWalletState
  /** The browser's one setup slot, shared with the vault page and every tab. */
  store: ArcSetupStore
  /** What the server's list says of this setup's vault. */
  listing: Listing
  onReadListAgain: () => void
  onOpenVault: (network: string, address: string) => void
  onClose: () => void
}) {
  const { setup, patch: storePatch, start: storeStart, forget: storeForget } = store
  const setupChain = setup ? arcChainFor(setup.network) : null
  const chain = setupChain ?? pageChain
  const usdc = usdcOf(chain)
  const decimals = usdc?.decimals ?? 6
  const [operator, setOperator] = useState('')
  const [cap, setCap] = useState(DEFAULT_DAILY_CAP)
  const [ceiling, setCeiling] = useState(DEFAULT_AUTO_APPROVE)
  const [seconds, setSeconds] = useState(DEFAULT_SESSION_SECONDS)
  const [funding, setFunding] = useState(DEFAULT_FUNDING)
  const [invalid, setInvalid] = useState<string | null>(null)
  const [prepared, setPrepared] = useState<PreparedTx | null>(null)
  const [snapshot, setSnapshot] = useState<VaultSnapshot | null>(null)
  const [snapshotNote, setSnapshotNote] = useState<string | null>(null)
  const [looked, setLooked] = useState<{ at: string; status: DeployBack['status']; why: string | null } | null>(null)
  // This tab asked the wallet for the funding and has not heard back: its form stays up, waiting.
  const [fundAsking, setFundAsking] = useState(false)
  // The latest transaction the vault's own page sent, which holds step 3 as a setup transaction holds that page.
  const [pageTx, setPageTx] = useState<TxRecord | null>(null)
  const [refundConfirmed, setRefundConfirmed] = useState(false)
  const { busy, step: txStep, failure, setFailure, run, release } = useArcTx()
  // A wallet that never answers: its promise can stay open for good, so the wait says so.
  const [walletSlow, setWalletSlow] = useState(false)

  // A review is only ever of the network now shown: one prepared on another network (the select
  // changed, or the link did) is dropped rather than signed under this network's banner.
  const review = prepared && prepared.chain.caip2 === chain.caip2 ? prepared : null
  useEffect(() => {
    if (prepared && prepared.chain.caip2 !== chain.caip2) setPrepared(null)
  }, [prepared, chain.caip2])

  const step = setupStep(setup, review !== null, snapshot)
  const deployHash = countableDeploy(chain.testnet, setup)
  const vaultCount = useVaultCount({ hash: deployHash, stage: setupStage(deployHash, step), listing, onReadListAgain })
  // Where the setup stands now, for a wallet that answers long after the step has moved on.
  const stepNow = useRef(step)
  stepNow.current = step
  const account = wallet.account
  const provider = wallet.wallet?.provider ?? null
  const walletGone = !provider || !account
  const ownerMismatch = Boolean(setup && account && !sameAddress(account, setup.owner))
  const startedAt = setup?.startedAt ?? null
  // Only ever the current setup's own vault: a read of a vault another tab has since moved on from
  // must not be what an expiry or a funding is built from.
  const liveVault = setup ? liveOf(setup, snapshot) : null
  // A wallet that was open a few seconds collapses the review under it, so a decline would leave
  // "Nothing was sent" far below the fold. Bring it into view whenever a new failure appears.
  const failureRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!failure) return
    const el = failureRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [failure])
  // How a deploy ended with no vault to continue with. A contract its receipt named is kept in the
  // setup, and is never offered a clean slate: it belongs to the owner and has no expiry yet.
  const ended = deployEnd(setup)
  const created = ended?.kind === 'contract' ? ended.address : null

  const patch = useCallback(
    (change: (s: SetupState) => SetupState) => {
      if (startedAt) storePatch(startedAt, change)
    },
    [storePatch, startedAt],
  )

  // A setup is known by its startedAt. Whatever was read for the last one is not about this one.
  useEffect(() => {
    setSnapshot(null)
    setSnapshotNote(null)
    setRefundConfirmed(false)
    setFundAsking(false)
  }, [startedAt])

  /**
   * The setup on screen, checked against what the browser holds right now. Null when they agree.
   * A disagreement is said here, not by the form: catching this tab up unmounts that form.
   */
  const driftNow = useCallback(() => {
    const drift = setupDrift(setup, loadSetup(), snapshot)
    if (drift) {
      setInvalid(drift)
      // Catch this tab up even if the other tab's storage event has not arrived.
      if (startedAt) storePatch(startedAt, (s) => s)
    }
    return drift
  }, [setup, snapshot, startedAt, storePatch])

  // A wallet that came back makes "your wallet is not connected" untrue.
  useEffect(() => {
    if (!walletGone) setInvalid((v) => (v === WALLET_GONE ? null : v))
  }, [walletGone])

  // The vault, read back whenever the setup has one and is between steps.
  const readAddress = setup?.vault ?? created
  const readBack = useCallback(async () => {
    if (!readAddress) return
    const r = await readVault(chain, readAddress)
    if (r.ok) {
      // A host a block behind the last one answered never takes the page back in time.
      setSnapshot((held) => newerRead(held, r.data))
      setSnapshotNote(null)
    } else if (r.failure.kind === 'unreachable') {
      setSnapshotNote(`The network did not answer just now, which says nothing about your vault. This page reads it again every ${REREAD_MS / 1000} seconds.`)
    } else if (r.failure.kind === 'blocked') {
      // The way through depends on what the wallet did on this read; the flow reads again by itself.
      setSnapshotNote(`${READ_FAILURE_TITLE.blocked}, which says nothing about your vault. ${readFailureNext(r.failure, `wait: this page reads it again by itself every ${REREAD_MS / 1000} seconds`)}`)
    } else {
      setSnapshotNote(`The vault could not be read just now (${r.failure.reason}). Its state is shown once a read succeeds.`)
    }
  }, [chain, readAddress])

  const fundedReadBehind = setup ? readBeforeFunding(setup, snapshot) : false
  const expiryReadBehind = setup ? readBeforeExpiry(setup, snapshot) : false
  const readBehind = fundedReadBehind || expiryReadBehind
  const haveRead = liveVault !== null

  useEffect(() => {
    if (step !== 'expiry' && step !== 'expiry-pending' && step !== 'fund' && step !== 'fund-pending' && step !== 'done' && !created) return
    void readBack()
    // Steps 2 and 3 are decided by the chain as much as by their receipts: a transaction that will
    // never land must not hold the setup, a value set by any other means counts, one failed read
    // must not leave the step stuck, a wallet error can leave a transaction on its way with no hash
    // here to follow, and USDC is never offered again on a balance read once, long ago. The last
    // screen must not leave a value from before its write standing either, or no value at all. A
    // read this page will never use is not made while the tab is hidden.
    const every = rereadMs(step, readBehind, haveRead)
    if (every === null) return
    const t = setInterval(() => {
      if (!document.hidden) void readBack()
    }, every)
    return () => clearInterval(t)
  }, [step, created, readBack, readBehind, haveRead])

  // An expiry that landed while the wallet's promise never settled (a phone browser suspended while
  // the wallet app was open): the vault says it is done, so the page moves on rather than wait on it.
  useEffect(() => {
    if (busy === 'expiry' && step !== 'expiry' && step !== 'expiry-pending') release('expiry')
  }, [busy, step, release])

  // Leaving step 3 ends this tab's wait on the wallet: the vault read shows the USDC has arrived.
  useEffect(() => {
    if (step !== 'fund') setFundAsking(false)
  }, [step])

  // A failure belongs to the step it happened on, and the chain has since moved past that step.
  const lastStep = useRef(step)
  useEffect(() => {
    if (stepMovedOn(lastStep.current, step)) setFailure(null)
    lastStep.current = step
  }, [step, setFailure])

  const pageTxVault = setup?.vault ?? null
  const setupNetwork = setup?.network ?? null
  useEffect(() => {
    setPageTx(setupNetwork && pageTxVault ? loadTx(setupNetwork, pageTxVault) : null)
  }, [setupNetwork, pageTxVault, step])

  // A deploy with no hash back, or one no longer tracked, can still create the vault: look for it
  // where it should be, and take it only if it reads back exactly as this setup asked.
  const target = useMemo(() => vaultToLookFor(setup), [setup])
  const lookForVault = useCallback(async () => {
    if (!target) return
    const back = await deployReadback(chain, target.predicted, target.deployArgs)
    setLooked({ at: new Date().toISOString(), status: back.status, why: back.why })
    if (back.status === 'ok') {
      patch((s) => (vaultToLookFor(s)?.predicted === target.predicted ? { ...s, vault: target.predicted } : s))
      // The wallet's promise may never settle (a phone browser suspended while the wallet app was
      // open), and the vault is here, so the page moves on rather than wait on it.
      release('deploy')
      setFailure(null)
      setPrepared(null)
      track('arc_vault_deploy', { network: networkWord(chain), outcome: 'found_without_receipt' })
    }
  }, [chain, patch, target, release, setFailure])

  // From the moment the wallet is asked: `target` exists only once the setup holds that intent, and
  // the hash may never come back to this page while the vault lands.
  useEffect(() => {
    if (!target) return
    void lookForVault()
    const t = setInterval(() => void lookForVault(), LOOK_MS)
    return () => clearInterval(t)
  }, [target, lookForVault])

  const waitingOnWallet = (busy === 'deploy' && target !== null) || busy === 'expiry' || fundAsking
  useEffect(() => {
    setWalletSlow(false)
    if (!waitingOnWallet) return
    const t = setTimeout(() => setWalletSlow(true), WALLET_SLOW_MS)
    return () => clearTimeout(t)
  }, [waitingOnWallet])

  const updateRecord = useCallback(
    (field: 'deploy' | 'expiryTx' | 'fundTx', r: TxRecord) => patch((s) => withRecord(s, field, r)),
    [patch],
  )

  const onFinal = useCallback(
    (field: 'deploy' | 'expiryTx' | 'fundTx', r: TxRecord) => {
      if (field === 'deploy') track('arc_vault_deploy', { network: networkWord(chain), outcome: r.outcome })
      else track('arc_vault_owner_action', { network: networkWord(chain), action: field === 'expiryTx' ? 'expiry' : 'fund', outcome: r.outcome })
      void readBack()
    },
    [chain, readBack],
  )

  const parsed = useMemo(() => {
    const c = parseUnitsExact(cap, decimals)
    const a = parseUnitsExact(ceiling, decimals)
    const f = funding.trim() === '' ? 0n : parseUnitsExact(funding, decimals)
    return { c, a, f }
  }, [cap, ceiling, funding, decimals])

  const submitReview = (e: FormEvent) => {
    e.preventDefault()
    setFailure(null)
    if (!account || !provider) {
      setInvalid('Connect your wallet in the strip above first: the connected account becomes the vault owner.')
      return
    }
    if (!usdc) {
      setInvalid(`${chain.name} has no USDC in the registry.`)
      return
    }
    const bad =
      operatorRefusal(operator, { owner: account, usdc: usdc.address }) ??
      capsRefusal(parsed.c, parsed.a, decimals) ??
      sessionSecondsRefusal(seconds) ??
      (parsed.f === null ? `Enter the funding as an amount with at most ${decimals} decimal places, or 0 to fund later.` : null)
    if (bad || parsed.c === null || parsed.a === null || parsed.f === null) {
      setInvalid(bad ?? 'Check the form.')
      return
    }
    setInvalid(null)
    const input = { owner: account, operator: operator.trim(), dailyCap: parsed.c, autoApproveMax: parsed.a, funding: parsed.f }
    const on = chain
    void run('prepare', async (onStep) => {
      onStep('checking')
      const facts = await readUsdcFacts(on)
      // A rate limit says nothing about the values typed, so it never asks to change them.
      if (!facts.ok) throw new TxStop({ code: facts.noAnswer ? (facts.blocked ? 'rpc_blocked' : 'rpc_unreachable') : 'refused', message: facts.reason, wallet: facts.wallet })
      onStep('simulating')
      const p = await prepareDeploy(on, input)
      setPrepared(p)
      return p
    })
  }

  const confirmDeploy = () => {
    if (!review) return
    if (!provider || !account) {
      setInvalid(WALLET_GONE)
      return
    }
    if (parsed.c === null || parsed.a === null || parsed.f === null) {
      setPrepared(null)
      setInvalid('The amounts in the form are no longer valid. Check them, then review the deploy again.')
      return
    }
    // The owner is the one the review showed. A wallet that changed account since then gets the
    // review again rather than a deploy for an owner nobody looked at.
    if (!sameAddress(account, review.from)) {
      setPrepared(null)
      setInvalid(`Your wallet's account changed since the review (it was ${review.from}). Review the deploy again.`)
      return
    }
    // One setup per browser: a second one is never started over an unfinished one (another tab's included).
    if (setup) {
      setInvalid('This browser already holds a vault setup. Finish it, or forget it below, before deploying another vault.')
      return
    }
    // Everything about the deploy comes from the review, its network above all: the page's
    // network select may have moved since, and a deploy is tracked on the network it was sent to.
    const on = review.chain
    const onUsdc = usdcOf(on)
    if (!onUsdc) {
      setInvalid(`${on.name} has no USDC in the registry, so no vault is deployed there.`)
      return
    }
    setInvalid(null)
    const input = { owner: review.from, operator: operator.trim(), dailyCap: parsed.c, autoApproveMax: parsed.a, funding: parsed.f }
    const deployArgs = { owner: review.from, operator: input.operator, usdc: onUsdc.address, dailyCap: input.dailyCap, autoApproveMax: input.autoApproveMax }
    void run('deploy', async (onStep) => {
      let p = review
      if (preparedStale(p)) {
        onStep('simulating')
        p = await prepareDeploy(on, input)
      }
      if (p.nonce === undefined || !p.predicted) throw new TxStop({ code: 'refused', message: 'The prepared deploy has no predicted address. Nothing was sent; review it again.' })
      const now = new Date().toISOString()
      const base: SetupState = {
        v: 1,
        network: on.caip2,
        owner: p.from,
        operator: input.operator,
        dailyCap: input.dailyCap,
        autoApproveMax: input.autoApproveMax,
        sessionSeconds: seconds,
        funding: input.funding,
        startedAt: now,
        intent: { from: p.from, nonce: p.nonce, predicted: p.predicted, deployArgs, at: now },
      }
      // Saved right before the wallet is asked, so a hash that never comes back still leaves the
      // address to look at. Refused (and nothing sent) if another tab started a setup meanwhile.
      let handedOff = false
      const handOff = (s: TxStep) => {
        if (s === 'wallet') {
          if (!storeStart(base))
            throw new TxStop({ code: 'refused', message: 'Another vault setup was started in this browser. Nothing was sent; finish or forget that one first.' })
          handedOff = true
        }
        onStep(s)
      }
      let hash: Awaited<ReturnType<typeof sendPrepared>>
      try {
        hash = await sendPrepared(provider, p, handOff)
      } catch (e) {
        // Declined in the wallet: nothing was sent, so nothing is kept. Any other stop after the
        // hand-off keeps the setup: the wallet may still send it, and the page looks for the vault.
        if (handedOff && failureOf(e).code === 'rejected') storeForget(base.startedAt)
        throw e
      }
      const record: TxRecord = { ...recordOf(p, hash, null), deployArgs }
      // The hash is what must never be lost: if the slot no longer holds this setup (forgotten in
      // another tab while the wallet was open), it is started again with the hash in it.
      if (!storePatch(base.startedAt, (s) => ({ ...s, deploy: record }))) storeStart({ ...base, deploy: record })
      setPrepared(null)
      track('arc_vault_deploy', { network: networkWord(on), outcome: 'submitted' })
      return hash
    })
  }

  const setExpiry = () => {
    if (!setup) return
    if (!provider) {
      setInvalid(WALLET_GONE)
      return
    }
    setFailure(null)
    // Read the slot before anything is prepared: this tab may be showing a setup that has moved on.
    if (driftNow() || !liveVault) return
    setInvalid(null)
    const vault = liveVault
    void run('expiry', async (onStep) => {
      onStep('simulating')
      const p = await prepareOwnerCall(chain, vault, { fn: 'extend', seconds: setup.sessionSeconds })
      // Preparing takes a moment, and the other tab keeps running.
      if (driftNow()) return null
      const hash = await sendPrepared(provider, p, onStep)
      const record: TxRecord = { ...recordOf(p, hash, vault.address), action: 'expiry' }
      patch((s) => ({ ...s, expiryTx: record }))
      track('arc_vault_owner_action', { network: networkWord(chain), action: 'expiry', outcome: 'submitted' })
      return hash
    })
  }

  const forget = () => {
    if (startedAt) storeForget(startedAt)
    if (busy) release(busy)
    setPrepared(null)
    setSnapshot(null)
    setLooked(null)
    setRefundConfirmed(false)
    setFailure(null)
    setInvalid(null)
  }

  const stepIndex =
    step === 'form' || step === 'review' || step === 'sending' || step === 'deploying' || step === 'deploy-failed'
      ? 0
      : step === 'expiry' || step === 'expiry-pending'
        ? 1
        : step === 'done'
          ? 3
          : 2
  const label = busy ? `${txStep ? STEP_LABEL[txStep] : 'Working'}...` : null
  const predicted = setup ? predictedVault(setup) : null
  const doubtedFund = fundingUnresolved(setup?.fundTx) ? setup?.fundTx : pageTx

  /** What stopped the last press, said at the stop it happened on and beside the button it is about. */
  const stopped = (invalid || failure) && (
    <>
      {invalid && (
        <p role="alert" className="max-w-[70ch] text-[16px] font-medium leading-relaxed text-danger">
          {invalid}
        </p>
      )}
      {failure && (
        <div ref={failureRef}>
          <FailureNotice failure={failure} next={step === 'sending' ? SENDING_NEXT : step === 'fund' && setup?.fundIntent ? FUND_ASKED_NEXT : undefined} />
        </div>
      )}
    </>
  )
  /** The stop's own line, what it holds, and what went wrong there if anything did. */
  const stop = (i: number, holds: ReactNode) => (
    <div className="space-y-5">
      {i >= stepIndex && i < CONFIRMATIONS.length && (
        <p className="max-w-[62ch] text-[16px] leading-relaxed text-foreground/80">
          {CONFIRMATIONS[i].does} <span className="font-medium text-foreground">{CONFIRMATIONS[i].cost}</span>
        </p>
      )}
      {holds}
      {i === stepIndex && stopped}
    </div>
  )
  const stateOf = (i: number) => (i < stepIndex ? 'done' : i === stepIndex ? 'now' : 'next') as RailStep['state']

  const first = (
    <>
      {/* Step 1: the form, then the review. */}
      {step === 'form' && (
        <form onSubmit={submitReview}>
          <div className="divide-y divide-foreground/10 border-y border-foreground/10">
            <Setting id="deploy-network" label="Network" about={chain.testnet ? 'A practice run with free test USDC.' : 'Real USDC. To practise first, choose Arc testnet.'}>
              <select
                id="deploy-network"
                value={chain.caip2}
                onChange={(e) => onChainChange(e.target.value)}
                disabled={busy !== null}
                className={INPUT}
              >
                {ARC_CHAINS.map((c) => (
                  <option key={c.caip2} value={c.caip2}>
                    {c.testnet ? 'Arc testnet: free test USDC, for a practice run' : 'Arc Mainnet: real USDC (the default)'}
                  </option>
                ))}
              </select>
            </Setting>
            <div className="py-6">
              <div className={LABEL}>Owner</div>
              {account ? (
                <>
                  <div className="mt-1.5">
                    <Mono>{account}</Mono>
                  </div>
                  <p className={ABOUT}>
                    Your connected account: the only one that can freeze the vault, change its limits, take USDC out or replace the agent key.{' '}
                    {WRONG_OWNER_WAY_OUT}
                  </p>
                </>
              ) : (
                <p className="mt-1.5 max-w-[60ch] text-[16px] leading-relaxed text-foreground/80">
                  Connect your wallet at the top of this page. The account you connect becomes the owner.
                </p>
              )}
            </div>
            <div className="py-6">
              <label htmlFor="deploy-operator" className={LABEL}>
                Agent key address (the contract calls it the operator)
              </label>
              <input
                id="deploy-operator"
                type="text"
                spellCheck={false}
                autoComplete="off"
                value={operator}
                onChange={(e) => setOperator(e.target.value)}
                placeholder="0x..."
                aria-describedby="deploy-operator-about"
                className={INPUT_MONO}
              />
              <p id="deploy-operator-about" className={ABOUT}>
                Get this from whoever runs your agent. It is an address, not a secret, and it must not be your owner account. Never paste a private key here.
              </p>
            </div>
            <Setting
              id="deploy-cap"
              label="Daily limit (USDC, above 0)"
              about={
                <>
                  The most the agent can spend in one UTC day. It applies again every day, so it is not a total. The day resets at 00:00 UTC. {DAILY_LIMIT_TWICE}{' '}
                  {OWNER_PAYMENT_COUNTS}
                </>
              }
            >
              <input id="deploy-cap" inputMode="decimal" autoComplete="off" value={cap} onChange={(e) => setCap(e.target.value)} aria-describedby="deploy-cap-about" className={INPUT} />
            </Setting>
            <Setting
              id="deploy-ceiling"
              label="Largest single payment (USDC, above 0)"
              about="The contract refuses any agent payment above this. Your agent can ask you to approve more on the vault's page, or you can withdraw to that address yourself."
            >
              <input id="deploy-ceiling" inputMode="decimal" autoComplete="off" value={ceiling} onChange={(e) => setCeiling(e.target.value)} aria-describedby="deploy-ceiling-about" className={INPUT} />
            </Setting>
            <Setting id="deploy-session" label="The agent's key ends after (counted from step 2)" about="You can extend it or end it early later, from the vault's page.">
              <select id="deploy-session" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} aria-describedby="deploy-session-about" className={INPUT}>
                {SESSION_CHOICES.map((c) => (
                  <option key={c.seconds} value={c.seconds}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Setting>
            <Setting id="deploy-funding" label="USDC to put in at step 3 (0 to add it later)" about="Only you can take it back out. Your agent can spend it within your limits.">
              <input id="deploy-funding" inputMode="decimal" autoComplete="off" value={funding} onChange={(e) => setFunding(e.target.value)} aria-describedby="deploy-funding-about" className={INPUT} />
            </Setting>
          </div>
          {parsed.c !== null && parsed.a !== null && parsed.c > 0n && parsed.a > 0n && capsWarning(parsed.c, parsed.a) && (
            <p className={`mt-5 ${NOTE.careful}`}>{capsWarning(parsed.c, parsed.a)}</p>
          )}
          {parsed.f !== null && aboveSoftWarn(parsed.f, decimals) && (
            <p className={`mt-5 font-medium ${NOTE.careful}`}>
              More than 10 USDC. The limits cap what the agent can spend per day, not what the vault holds. Put in only what you are ready to
              lose to a bug in a contract with no outside audit.
            </p>
          )}
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
            <Button type="submit" size="lg" disabled={busy !== null}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {label ?? 'Review the deploy'}
            </Button>
            <span className="max-w-[46ch] text-[15px] leading-relaxed text-foreground/75">
              A free practice run. It also checks you have enough USDC for the fees. Nothing is signed or sent.
            </span>
          </div>
        </form>
      )}

      {step === 'review' && review && (
        <div className="space-y-4">
          <PreparedView p={review} decimals={decimals} title="Review: create your vault (confirmation 1 of 3)" />
          <div className={`${WELL} text-[16px] leading-relaxed text-foreground/80`}>
            <h4 className={SUB}>Then, once your vault exists</h4>
            <ul className="mt-2 list-disc space-y-2 pl-5">
              <li>
                Confirmation 2: the agent's key ends about {SESSION_CHOICES.find((c) => c.seconds === seconds)?.label ?? `${seconds} seconds`} after your wallet asks for this step.
                Until it lands, the agent's key has no time bound, and the page says so.
              </li>
              <li>
                Confirmation 3: {parsed.f && parsed.f > 0n ? `${formatUnitsExact(parsed.f, decimals)} USDC goes from your account into the vault.` : 'none, because you chose to add USDC later.'}
              </li>
              <li>
                Each of those costs {CALL_FEE_ABOUT} in network fees while Arc's fee is at its usual level. Your balance was checked to cover all
                three, plus the USDC you put in.
              </li>
            </ul>
          </div>
          <div className={WELL}>
            <h4 className={SUB}>Who holds which key</h4>
            <div className="mt-3">
              <Keys />
            </div>
          </div>
          {walletGone && <WalletGap />}
          {!walletGone && wallet.chainId !== chain.chainId && <p className={PLAIN}>{networkPrompt(walletChainName(chain), chain.chainId)}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={confirmDeploy} disabled={busy !== null || ownerMismatch || walletGone}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
              {label ?? 'Deploy from my wallet'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setPrepared(null)
                setFailure(null)
              }}
              disabled={busy !== null}
            >
              <ArrowLeft size={16} aria-hidden="true" /> Edit
            </Button>
          </div>
        </div>
      )}

      {/* Step 1, handed to the wallet with no hash back yet. */}
      {step === 'sending' && setup?.intent && (
        <div role="status" className={NOTE.careful}>
          {busy === 'deploy' ? (
            <>
              <div className="flex items-center gap-2 font-semibold">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Waiting for you to confirm in your wallet.
              </div>
              {walletSlow && (
                <>
                  <div className="mt-1 text-[15px] text-foreground/80">
                    A phone wallet can send it and never tell this page. This page looks for your vault at <Mono>{setup.intent.predicted}</Mono> every{' '}
                    {LOOK_MS / 1000} seconds and carries on when it is there. Reloading this page is safe: the setup is kept in this browser.
                    {lookedLine(looked)}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button variant="secondary" onClick={() => void lookForVault()}>
                      Look again now
                    </Button>
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <div className="font-semibold">Your wallet was asked to create this vault, and this page has not heard back.</div>
              <div className="mt-1 text-[15px] text-foreground/80">
                If your wallet sent it (a phone wallet can approve after this tab closed), the vault appears at <Mono>{setup.intent.predicted}</Mono>,
                the address your account's next transaction creates, and this page picks it up from there. It looks every {LOOK_MS / 1000} seconds.
                {lookedLine(looked)}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={() => void lookForVault()}>
                  Look again now
                </Button>
                <Button variant="secondary" onClick={forget}>
                  My wallet shows nothing was sent: start again
                </Button>
              </div>
              <div className="mt-2 text-[15px] text-foreground/75">
                Use that only if your wallet's activity shows no such transaction, pending included. One still in its queue can land later and create a vault
                whose key has no time bound.
              </div>
            </>
          )}
        </div>
      )}

      {/* Step 1, in flight or stopped. */}
      {setup?.deploy && (step === 'deploying' || step === 'deploy-failed') && (
        <TxReceipt record={setup.deploy} onUpdate={(r) => updateRecord('deploy', r)} onSettled={(r) => onFinal('deploy', r)} />
      )}
      {step === 'deploy-failed' && setup?.deploy && created && (
        <div className="space-y-4">
          {snapshot && sameAddress(snapshot.address, created) && snapshot.sessionKeyExpiry !== 0n ? (
            <p className={NOTE.careful}>
              <span className="font-semibold text-foreground">A contract came out of this deploy, and it reads a session key expiry.</span> Contract{' '}
              <Mono>{created}</Mono>. It could not be confirmed as what this setup asked, so the setup stops here. Its page shows what it really is.
            </p>
          ) : (
            <div role="alert" className={NOTE.stop}>
              <div className="flex items-start gap-2">
                <ShieldAlert size={20} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold text-foreground">A contract came out of this deploy, and its agent key has no time bound yet.</div>
                  <div className="mt-1 text-foreground/80">
                    Contract <Mono>{created}</Mono>. It could not be confirmed as what this setup asked, so the setup stops here and funds nothing. Its
                    page shows what it really is: if it runs this page's build and you own it, set an expiry there, and send it no USDC before you
                    have looked.
                  </div>
                  {snapshotNote && <div className="mt-1 text-[15px] text-foreground/75">{snapshotNote}</div>}
                </div>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => onOpenVault(setup.network, created)}>
              Open its vault page
            </Button>
            <Button variant="secondary" onClick={forget}>
              Forget this setup
            </Button>
          </div>
          <p className={PLAIN}>Forgetting the setup leaves the contract on chain, and this browser stops warning about it.</p>
        </div>
      )}
      {step === 'deploy-failed' && setup?.deploy && !created && (
        <div className="space-y-4">
          {ended?.kind === 'untracked' ? (
            <p className={PLAIN}>
              This page stopped tracking the deploy without seeing a receipt. If it lands later, it creates a vault
              {predicted ? (
                <>
                  {' '}
                  at <Mono>{predicted}</Mono>
                </>
              ) : null}{' '}
              whose agent key has no time bound until you set one. While this view is open it looks there every {LOOK_MS / 1000} seconds, and
              picks the vault up at step 2 if it appears. Look at that address before you deploy again.
            </p>
          ) : ended?.kind === 'replaced' ? (
            <p className={PLAIN}>
              This transaction can no longer land, and no vault that reads back as asked came from it. This page cannot tell what replaced it:
              check your wallet's activity before you deploy again.
            </p>
          ) : (
            <p className={PLAIN}>No vault came out of this deploy, so there is nothing to bound or fund. Start again when ready.</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {(ended?.kind === 'untracked' || ended?.kind === 'replaced') && predicted && (
              <Button variant="secondary" onClick={() => onOpenVault(setup.network, predicted)}>
                Look at that address
              </Button>
            )}
            <Button variant="secondary" onClick={forget}>
              Start again
            </Button>
          </div>
        </div>
      )}

      {setup?.vault && setup.deploy && (step === 'expiry' || step === 'expiry-pending') && (
        <TxReceipt record={setup.deploy} onUpdate={(r) => updateRecord('deploy', r)} />
      )}
    </>
  )

  const second = (
    <>
      {/* Step 2. The loud part: the vault exists and its key has no time bound until this lands. */}
      {setup?.vault && (step === 'expiry' || step === 'expiry-pending') && (
        <div className="space-y-4">
          <div role="alert" className={NOTE.stop}>
            <div className="flex items-start gap-2">
              <ShieldAlert size={20} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-semibold text-foreground">Your vault exists, but its agent key has no time bound yet.</div>
                <div className="mt-1 text-foreground/80">
                  Vault <Mono>{setup.vault}</Mono>. Until confirmation 2 lands, the agent's key can pay within your limits with no end date. Set the
                  end date now. No USDC goes in before it. This moves no USDC and costs {CALL_FEE_ABOUT} in network fees. {COUNTS_ONCE_END_DATE}
                </div>
              </div>
            </div>
          </div>
          {setup.expiryTx && (
            <TxReceipt record={setup.expiryTx} onUpdate={(r) => updateRecord('expiryTx', r)} onSettled={(r) => onFinal('expiryTx', r)} />
          )}
          {step === 'expiry-pending' && (
            <p className={PLAIN}>
              The vault is read again every {REREAD_MS / 1000} seconds as well: once its expiry reads set, this step is done, whatever the receipt
              above says.
            </p>
          )}
          {step === 'expiry' && (
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={setExpiry} disabled={busy !== null || !liveVault || ownerMismatch || walletGone}>
                {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                {label ??
                  `Set it now: valid for ${SESSION_CHOICES.find((c) => c.seconds === setup.sessionSeconds)?.label ?? `${setup.sessionSeconds} seconds`}`}
              </Button>
              {!liveVault && <span className={PLAIN}>{snapshotNote ?? 'Reading the new vault back...'}</span>}
              {!liveVault && (
                <Button variant="secondary" onClick={() => void readBack()}>
                  Read again
                </Button>
              )}
              {busy === 'expiry' && walletSlow && (
                <div className="basis-full"><p className={PLAIN}>
                  Your wallet has not answered. A phone wallet can send it and never tell this page. This page reads the vault every {REREAD_MS / 1000} seconds and carries on once
                  the end date reads set. Reloading this page is safe: the setup is kept in this browser.
                </p></div>
              )}
              {(walletGone || ownerMismatch) && <div className="w-full"><WalletGap wrongAccount={!walletGone} /></div>}
              <div className="basis-full"><p className={PLAIN}>{WALLET_MAY_REPRICE}</p></div>
            </div>
          )}
        </div>
      )}

      {setup?.vault && setup.expiryTx && (step === 'fund' || step === 'fund-pending') && (
        <TxReceipt record={setup.expiryTx} onUpdate={(r) => updateRecord('expiryTx', r)} />
      )}
    </>
  )

  const third = (
    <>
      {/* Step 3. */}
      {setup?.vault && (step === 'fund' || step === 'fund-pending') && (
        <div className="space-y-4">
          {setup.fundTx && (
            <TxReceipt record={setup.fundTx} onUpdate={(r) => updateRecord('fundTx', r)} onSettled={(r) => onFinal('fundTx', r)} />
          )}
          {step === 'fund-pending' && (
            <p className={PLAIN}>
              The vault is read again every {REREAD_MS / 1000} seconds as well: once its balance holds the funding, this step is done, whatever
              the receipt above says.
            </p>
          )}
          {step === 'fund' && pageTx && pageTxOnStep3(pageTx) && (
            <TxReceipt
              record={pageTx}
              onUpdate={(r) => {
                saveTx(r)
                setPageTx(r)
              }}
              onSettled={() => void readBack()}
            />
          )}
          {step === 'fund' && liveVault && (
            <p className={PLAIN}>
              The vault holds {formatUnitsExact(liveVault.balance, decimals)} USDC, read at {localTime(liveVault.readAt)}. This page reads it again every {REREAD_MS / 1000} seconds.
              {snapshotNote && ` The last read failed: ${snapshotNote} Nothing new can be sent until a read comes back.`}
            </p>
          )}
          {step === 'fund' && fundingInDoubt(setup, pageTx) && !fundAsking && !refundConfirmed && (
            <div role="alert" className={NOTE.careful}>
              <div className="font-semibold text-foreground">
                {setup.fundIntent ? 'Your wallet was asked to send USDC, and this page never heard back.' : 'This page does not know what happened to the first USDC transfer.'}
              </div>
              <div className="mt-1">
                {setup.fundIntent
                  ? `It may have sent ${formatUnitsExact(setup.fundIntent.amount, decimals)} USDC: if it did, this page sees it land in the vault and carries on.`
                  : doubtedFund?.outcome === 'replaced' || doubtedFund?.likelyReplaced
                    ? 'Your wallet appears to have sent another transaction in its place: if that was a speed-up, the USDC may already be in the vault.'
                    : 'You stopped tracking it with no receipt seen: it may still land.'}{' '}
                Check your wallet's activity before sending USDC again.
              </div>
              <Button
                variant="secondary"
                className="mt-2"
                onClick={() => {
                  patch((s) => ({ ...s, fundIntent: undefined }))
                  setRefundConfirmed(true)
                  setFailure(null)
                }}
              >
                I checked: send USDC again
              </Button>
            </div>
          )}
          {step === 'fund' && liveVault && liveVault.balance > 0n && (
            <p role="status" className={NOTE.careful}>
              The vault already holds {formatUnitsExact(liveVault.balance, decimals)} USDC, less than the {formatUnitsExact(setup.funding, decimals)} USDC you
              planned. Check your wallet's activity before you send more.
            </p>
          )}
          {step === 'fund' && liveVault && provider && account && !ownerMismatch && (!fundingInDoubt(setup, pageTx) || fundAsking || refundConfirmed) && (
            <div className={WELL}>
              <h4 className={SUB}>Confirmation 3 of 3: put USDC in the vault</h4>
              <p className="mt-1.5 max-w-[70ch] text-[15px] leading-relaxed text-foreground/75">
                This sends USDC from your account to <Mono>{setup.vault}</Mono>, plus a network fee of {CALL_FEE_ABOUT}. The agent's key has an end
                date now. {FUND_RISK} {REVIEW_LINE}
              </p>
              <div className="mt-3">
                <FundForm
                  key={`${setup.startedAt}:${setup.vault}`}
                  chain={chain}
                  vault={liveVault}
                  provider={provider}
                  account={account}
                  held={pageTx?.outcome === 'pending' || snapshotNote !== null}
                  initial={formatUnitsExact(setup.funding, decimals)}
                  stillCurrent={() => !driftNow()}
                  onHandOff={(amount) => {
                    setFundAsking(true)
                    setRefundConfirmed(false)
                    setFailure(null)
                    patch((s) => fundAsked(s, amount, new Date().toISOString()))
                  }}
                  onHandOffEnded={(f) => {
                    setFundAsking(false)
                    // Declined: nothing was sent. Any other stop may have left the wallet sending it.
                    // A stop heard after the step has moved on says nothing: the USDC has arrived.
                    if (f.code === 'rejected') patch((s) => ({ ...s, fundIntent: undefined }))
                    else if (stepNow.current === 'fund') setFailure(f)
                  }}
                  onSubmitted={(r) => {
                    setFundAsking(false)
                    setRefundConfirmed(false)
                    setFailure(null)
                    patch((s) => fundSent(s, r))
                  }}
                />
              </div>
            </div>
          )}
          {step === 'fund' && fundAsking && walletSlow && (
            <p className={PLAIN}>
              Your wallet has not answered. A phone wallet can send it and never tell this page. This page reads the vault every {REREAD_MS / 1000} seconds and carries on once the USDC
              is there. Reloading this page is safe: the setup is kept in this browser, and it remembers your wallet was asked.
            </p>
          )}
          {step === 'fund' && (walletGone || ownerMismatch) && <WalletGap wrongAccount={!walletGone} />}
          {step === 'fund' && !liveVault && (
            <div className="flex flex-wrap items-center gap-2 text-[15px] text-foreground/75">
              {snapshotNote ?? 'Reading the vault back...'}
              <Button variant="secondary" onClick={() => void readBack()}>
                Read again
              </Button>
            </div>
          )}
          {/* Needs no wallet and sends nothing, so it stays on offer whatever else is missing, but
              not while the wallet has been asked: USDC on its way is not a skip. */}
          {step === 'fund' && !fundAsking && !setup.fundIntent && (
            <button
              type="button"
              onClick={() => patch((s) => ({ ...s, fundSkipped: true }))}
              className={`${LINK} min-h-11 text-left text-[15px]`}
            >
              Skip this for now: add USDC later from the vault's page
            </button>
          )}
        </div>
      )}

      {setup?.vault && setup.fundTx && step === 'done' && (
        <TxReceipt record={setup.fundTx} onUpdate={(r) => updateRecord('fundTx', r)} />
      )}
    </>
  )

  const setUp = 'Your vault is set up.'
  const last = setup?.vault && step === 'done' && (
    <>
      <p className={SAY}>
        <Mono>{setup.vault}</Mono> on {networkName(chain)}, owned by <Mono>{setup.owner}</Mono>
        {liveVault ? (
          <>
            , agent key {expiryReadBehind ? 'with its end date still being read' : liveVault.sessionKeyExpiry === 0n ? <Chip tone="danger">no time bound</Chip> : 'with an end date'}
            {fundedReadBehind ? ', its balance still being read.' : `, balance ${formatUnitsExact(liveVault.balance, decimals)} USDC.`}
          </>
        ) : (
          '.'
        )}
        {setup.fundSkipped && ' You skipped putting USDC in: send it to the vault from its page when ready.'}
      </p>
      {setup.deploy?.outcome === 'settled' ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-foreground/80">
          <span>Created by transaction</span>
          <Mono>{setup.deploy.hash}</Mono>
          <CopyButton text={setup.deploy.hash} label="Copy hash" />
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-foreground/80">
          {NO_HASH_LINE}
          {addressUrl(chain, setup.vault) && (
            <a href={addressUrl(chain, setup.vault) as string} target="_blank" rel="noopener noreferrer" className={LINK}>
              Open its explorer page
            </a>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-foreground/80">
        {SAVE_LINK_LINE}
        <CopyButton text={`${window.location.origin}${window.location.pathname}?network=${encodeURIComponent(setup.network)}&contract=${setup.vault}`} label="Copy link" />
      </div>
      <p className={SAY}>{GIVE_THE_AGENT}</p>
      <p className={SAY}>{AFTER_SETUP}</p>
      <VaultCountNotice testnet={chain.testnet} networkName={networkName(chain)} count={vaultCount.count} onRetry={vaultCount.retry} endDate={endDateFromRead(liveVault, expiryReadBehind)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => onOpenVault(setup.network, setup.vault as string)}>
          Open the vault
        </Button>
        <Button variant="secondary" onClick={forget}>
          Set up another vault
        </Button>
      </div>
    </>
  )

  const steps: RailStep[] = [first, second, third].map((holds, i) => ({
    id: `deploy-step-${STEPS[i].key}`,
    title: STEPS[i].label,
    state: stateOf(i),
    children: stop(i, holds),
  }))
  if (step === 'done') steps.push({ id: 'deploy-done', title: setUp, state: 'now', children: stop(3, last) })

  return (
    <section aria-label="Deploy a vault you own" className="space-y-7">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="text-[clamp(1.375rem,1.2rem+0.7vw,1.75rem)] font-semibold leading-tight tracking-[-0.026em]">Deploy a vault you own</h2>
            {chain.testnet ? <Chip tone="muted">Test USDC: rehearsal</Chip> : <Chip tone="warn">Real USDC</Chip>}
          </div>
          <p className="mt-2 max-w-[62ch] text-[17px] leading-relaxed text-foreground/80">{WHAT_IS_A_VAULT}</p>
        </div>
        <Button variant="secondary" onClick={onClose}>
          <ArrowLeft size={16} aria-hidden="true" /> Back to vaults
        </Button>
      </div>

      {setup && !setupChain && (
        <p role="alert" className={NOTE.stop}>
          The setup saved in this browser names the network "{setup.network}", which this page does not know. Forget it below to start again.
        </p>
      )}

      {!chain.testnet ? (
        <p className={NOTE.careful}>
          <span className="font-semibold">{networkName(chain)}: real USDC.</span> {REVIEW_LINE} Start small: the defaults are a 1
          USDC daily limit and a 0.25 USDC largest payment on purpose.
        </p>
      ) : (
        <p className={NOTE.plain}>
          <span className="font-semibold">{networkName(chain)}: a practice run.</span> It uses free test USDC, from
          faucet.circle.com, so nothing here costs real money. A vault here is not an Arc Mainnet vault and does not count for anything. {REVIEW_LINE}
        </p>
      )}

      {ownerMismatch && setup && (
        <p role="alert" className={NOTE.stop}>
          This setup belongs to <Mono>{setup.owner}</Mono>, but your wallet is on <Mono>{account}</Mono>. Pick the owner account in your wallet
          to continue; if your wallet will not switch here, press {USE_ANOTHER_ACCOUNT} at the top of this page. Nothing is sent from any other account.
        </p>
      )}

      {step !== 'done' && <h3 className={SUB}>Your wallet will ask you to confirm up to three transactions</h3>}
      <RailSteps name="arc-deploy" steps={steps} className="max-sm:[--stop:40px] max-sm:[--rail-w:12px]" />

      <Folds className="mt-12">
        {(step === 'form' || step === 'review') && (
          <>
            {step === 'form' && (
              <Fold size="sm" title="Who holds which key, and what happens if one is lost">
                <Keys />
              </Fold>
            )}
            <Fold size="sm" title="What your wallet shows first, and the USDC you need for fees">
              <p>{networkPrompt(walletChainName(chain), chain.chainId)}</p>
              <p className="mt-3">{FEES_LINE}</p>
            </Fold>
          </>
        )}
        <Fold size="sm" title="What to do if a step fails">
          <dl className="space-y-3">
            {IF_A_STEP_FAILS.map((f) => (
              <div key={f.when}>
                <dt className="font-semibold text-foreground">{f.when}</dt>
                <dd>{f.then}</dd>
              </div>
            ))}
          </dl>
        </Fold>
      </Folds>

      {setup && step !== 'done' && step !== 'deploy-failed' && (
        <p className="max-w-[75ch] text-[15px] leading-relaxed text-foreground/75">
          This setup is saved in this browser and shared by its tabs, so a reload resumes it. Forgetting it cancels nothing in your wallet
          {predicted ? (
            <>
              {' '}and leaves anything already on chain where it is
              {setup.vault ? (
                <>
                  : the vault at <Mono>{predicted}</Mono> stays, and if its key has no time bound, set one from its page
                </>
              ) : (
                <>
                  : a deploy still in your wallet's queue can land later and create a vault at <Mono>{predicted}</Mono> whose key has no time bound
                </>
              )}
            </>
          ) : null}
          .{' '}
          <button type="button" onClick={forget} disabled={busy !== null && !walletSlow} className={`${LINK} disabled:opacity-50`}>
            Forget this setup
          </button>
        </p>
      )}
    </section>
  )
}

/** One thing the owner decides: its field, and beside it what that number does. */
function Setting({ id, label, about, children }: { id: string; label: string; about: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-x-10 py-6 xl:grid-cols-[360px_minmax(0,1fr)]">
      <div className="max-w-[420px]">
        <label htmlFor={id} className={LABEL}>
          {label}
        </label>
        {children}
      </div>
      <p id={`${id}-about`} className={`${ABOUT} xl:mt-[41px]`}>
        {about}
      </p>
    </div>
  )
}

/** Whose key does what. Folded beside the form, and in full on the review, before anything is signed. */
function Keys() {
  return (
    <div className="grid gap-x-10 gap-y-5 text-[16px] leading-relaxed text-foreground/80 xl:grid-cols-2">
      <p>
        <span className="font-semibold text-foreground">You: </span>
        {OWNER_KEY_LINE}
      </p>
      <p>
        <span className="font-semibold text-foreground">Your agent: </span>
        {AGENT_KEY_CAN} {AGENT_KEY_CANNOT} {AGENT_KEY_FEES}
      </p>
    </div>
  )
}
