import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, CircleAlert, Loader2 } from 'lucide-react'
import Plainly from '../components/network/Plainly'
import SiteFooter from '../components/sections/SiteFooter'
import { Band, BandHead, nth, Split } from '../components/site/Band'
import { Fold, Folds } from '../components/site/Fold'
import { Notice } from '../components/site/Notice'
import { StandingObject } from '../components/site/ObjectPicture'
import { OwlOnDisc, OwlSwitch, type OwlPose } from '../components/site/Owl'
import PageStage from '../components/site/PageStage'
import { Rail } from '../components/site/Rail'
import { RailSteps, type RailStep } from '../components/site/RailSteps'
import StopsNav, { type PageStop } from '../components/site/StopsNav'
import ThemeScope from '../components/ThemeScope'
import { Button } from '../components/ui/button'
import AddDevice from '../components/stellar/AddDevice'
import { AddressLink, BTN, BTN_QUIET, Chip, INPUT, LABEL, TxLink, WELL } from '../components/stellar/bits'
import { money, shortId } from '../components/stellar/format'
import DeviceSummary from '../components/stellar/DeviceSummary'
import NetworkSwitch from '../components/stellar/NetworkSwitch'
import OwnerActions from '../components/stellar/OwnerActions'
import ReadyList from '../components/stellar/ReadyList'
import { RealMoneyHold, RealMoneyNotice } from '../components/stellar/RealMoneyNotice'
import { RECOVERY_FIRST_SENTENCE, RecoveryBadge, RecoveryNotice } from '../components/stellar/RecoveryState'
import TxResult from '../components/stellar/TxResult'
import { usePageMeta } from '../lib/head'
import { useAwake } from '../lib/useAwake'
import { cn } from '../lib/utils'
import {
  PASSKEY_STEP_LABEL,
  SMART_ACCOUNT_KIT_VERSION,
  contractUrl,
  createPasskeyAccount,
  deployPendingPasskey,
  disconnectPasskey,
  hasPasskeySession,
  ownerSetAllowed,
  ownerSetPolicy,
  passkeyErrorMessage,
  passkeyNetworkFrom,
  passkeyNetworkInfo,
  passkeyNetworkParam,
  passkeysSupported,
  relyingPartyRefusal,
  restorePasskeyAccount,
  signInWithPasskey,
  txUrl,
  vaultSays,
  type ChainWrite,
  type DeviceMeta,
  type PasskeyAccount,
  type PasskeyNetwork,
  type PasskeyStep,
} from '../lib/stellar/passkey'
import {
  agentPay,
  defaultsFor,
  deployPasskeyVault,
  planAllowlist,
  readPasskeyStatus,
  readPasskeyVault,
  type AgentPay,
  type AllowlistPlan,
  type Decision,
  type FeePayerNamed,
  type PasskeyStatus,
  type SeedResult,
} from '../lib/stellar/passkey-api'
import { REAL_MONEY_HOLD, realMoneyHeld } from '../lib/stellar/passkey-readiness'

/**
 * The vault this browser deployed for a smart account, remembered per network and account.
 *
 * A vault lives on the ledger, but the page only learns its id from the deploy answer, so
 * without this a reload (or a redeploy of the site between the vault deploy and the first
 * owner action, which is exactly the order the evidence needs: publish the owner, then act)
 * leaves the owner with no way back to their own vault. The record is a hint, never the
 * truth: on restore the vault's owner() is read live and the vault is used only when it is
 * this account. Storage can be missing or throw (private mode), so every access is guarded.
 */
const VAULT_RECORD = (net: PasskeyNetwork, account: string) => `a-identity:stellar-passkey-vault:${net}:${account}`

function rememberVault(net: PasskeyNetwork, account: string, contract: string): void {
  try {
    window.localStorage.setItem(VAULT_RECORD(net, account), JSON.stringify({ contract, savedAt: new Date().toISOString() }))
  } catch {
    /* no storage: the vault still works in this tab, it just is not remembered */
  }
}

function rememberedVault(net: PasskeyNetwork, account: string): string | null {
  try {
    const raw = window.localStorage.getItem(VAULT_RECORD(net, account))
    const c = raw ? (JSON.parse(raw) as { contract?: unknown }).contract : null
    return typeof c === 'string' && /^C[A-Z2-7]{55}$/.test(c) ? c : null
  } catch {
    return null
  }
}

/**
 * /stellar: the passkey vault demo, end to end, on the Stellar network the visitor picks.
 *
 * Mainnet by default, with every amount dust and capped by the backend; testnet at
 * ?network=testnet, which is where the SOW 2 D3 evidence is produced with a real device
 * passkey. The switch is in the open, each side says what it costs, and everything under the
 * head of the page remounts on a switch, so nothing from one network is ever shown on the other.
 *
 * With real money the floor before the steps also holds what is ready, read live from the
 * status answer, and the real-money statement with its box. Every button that sends something
 * waits for that box, for a returning owner too (lib/stellar/passkey-readiness.ts). With test
 * money neither is shown and nothing waits.
 *
 * The page is a rail with eight stops, and the token waits at the one whose turn it is. Every
 * step can be opened and read from the start; its controls work once the steps before it are done.
 *
 * The steps run in the order a person needs them: a passkey becomes an OpenZeppelin smart
 * account (and the page names the device it lives on), the recovery position is stated and
 * acknowledged, that account owns a fresh spend vault and signs its limit, the risk engine
 * answers ALLOW / WARN / DENY and the passkey signs the write that verdict implies, the
 * agent is refused paying an untrusted payee and settles paying a trusted one, the owner
 * freezes and withdraws, and a second device is added on its own rule.
 *
 * Every write ends in its full hash, who paid its fee, and, for a passkey-signed write,
 * what was signed. The one step with no hash of its own says so out loud: a payment the
 * vault refuses is rejected in simulation, so nothing reaches a ledger.
 *
 * Every network-specific value (caps and defaults, explorer links, contract ids, payees)
 * comes from GET /api/stellar/passkey/status or the generated chain descriptor. The kit is
 * imported lazily inside lib/stellar/passkey.ts, so nothing here reaches WebAuthn or the
 * Stellar SDK until a visitor asks, and the prerender snapshot is the idle mainnet page.
 */

/** Testnet accounts from earlier releases. Testnet only: they are never offered on mainnet. */
const TESTNET_PAYEES = {
  /** A testnet account with a USDC trustline that earlier releases paid. */
  trusted: 'GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI',
  /** The account the vault refused, both in simulation and on the ledger below. */
  untrusted: 'GDSEJCFLEBVEJ5GGDNCPRPKCRFH64CIHA3H3C3ILO5C5VTQMTSLUHQ7N',
}

/**
 * A testnet pay() the vault refused ON the ledger, recorded 2026-09-19 (the payee was
 * revoked while the agent's transaction was in flight, so it landed and reverted with
 * PayeeNotAllowed). Testnet only, linked to the testnet explorer, and part of the
 * software-key rehearsal, so it is shown as what a refusal looks like and nothing more.
 */
const RECORDED_TESTNET_REFUSAL = '22b33018c807946df066365bde2a72293372bf7768ab96688acb623c290357a0'

type Receipt = { key: string; label: string; txHash: string; explorerUrl: string }

type Status = 'locked' | 'ready' | 'busy' | 'done' | 'stopped'

const isAddress = (v: string) => /^[GC][A-Z2-7]{55}$/.test(v.trim())

/** What the line of a step says about it, next to the token that says the same without words. */
const SAYS: Record<Exclude<Status, 'locked'>, string> = { ready: 'Your turn', busy: 'Working', done: 'Done', stopped: 'Refused, as it should be' }

/**
 * The part of a step that opens. It is a native <details>, so its words are in the page and can
 * be read before it is anybody's turn. It opens by itself when the token arrives and stays open
 * once there is something to read in it; a visitor who opens or closes it is obeyed until the
 * step changes. While a step is locked its controls are off for a pointer and a keyboard alike,
 * and its links still work.
 */
function StepCard({
  lede,
  status,
  chip,
  turn,
  waits,
  children,
}: {
  lede: React.ReactNode
  status: Status
  chip?: React.ReactNode
  /** The token stands here. */
  turn: boolean
  /** What has to happen first, for a locked step. */
  waits?: string
  children: React.ReactNode
}) {
  const [wish, setWish] = useState<{ status: Status; open: boolean } | null>(null)
  const open = wish?.status === status ? wish.open : turn || (status !== 'locked' && status !== 'ready')
  return (
    <>
      <p className="max-w-[66ch]">{lede}</p>
      <details
        open={open}
        onToggle={(e) => {
          const now = e.currentTarget.open
          if (now !== open) setWish({ status, open: now })
        }}
        className={cn(
          'fold group mt-5 rounded-panel border bg-card text-foreground transition-colors duration-150',
          status === 'done' ? 'border-ok/35' : status === 'stopped' ? 'border-warn/35' : status === 'locked' ? 'border-border' : 'border-accent/35',
        )}
      >
        <summary className="flex min-h-[60px] cursor-pointer list-none items-center gap-3 rounded-panel py-2 pl-5 pr-3 text-body font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:pl-8 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1 text-foreground/80">{status === 'locked' ? waits : status === 'ready' && !turn ? 'Ready when you are' : SAYS[status]}</span>
          {chip}
          <span aria-hidden="true" className="relative grid h-10 w-10 shrink-0 place-items-center rounded-full bg-foreground/[0.07] transition-colors duration-150 group-hover:bg-foreground/[0.12]">
            <span className="absolute h-[2px] w-3.5 rounded bg-current" />
            <span className="absolute h-3.5 w-[2px] rounded bg-current transition-transform duration-300 ease-[var(--ease-enter)] group-open:rotate-90 motion-reduce:transition-none" />
          </span>
        </summary>
        {/* The backend's own reasons are small in the markup; here they take the site's small size. */}
        <fieldset disabled={status === 'locked'} className="min-w-0 px-5 pb-6 pt-2 text-body sm:px-8 sm:pb-8 [&_.text-xs]:text-small">
          {children}
        </fieldset>
      </details>
    </>
  )
}

/** The owl beside the steps says what our own check answered, and nothing about anybody's payment. */
const DECISION_OWL: Record<Decision, OwlPose> = { ALLOW: 'ok', WARN: 'careful', DENY: 'stop' }
const STEP_OWLS: readonly OwlPose[] = ['neutral', 'down', 'ok', 'careful', 'stop']

const STOPS: readonly PageStop[] = [
  { id: 'before', label: 'Before you start' },
  { id: 'steps', label: 'The eight steps' },
  { id: 'receipts', label: 'Your receipts' },
  { id: 'plainly', label: 'Good to know' },
]

const DECISION_TONE: Record<Decision, 'ok' | 'warn' | 'danger'> = { ALLOW: 'ok', WARN: 'warn', DENY: 'danger' }
/** The three answers in the words the whole site uses. */
const ANSWER: Record<Decision, string> = { ALLOW: 'OK to pay', WARN: 'Be careful', DENY: "Don't pay" }

/** Nobody has shown us whose address this is. The server says so in words for a developer; this is the same in plain ones. */
const NOBODY_BEHIND_IT = 'Nobody has proved to us that this address is theirs, and you named no agent, so there is nothing we can check it against. That does not mean it is bad, and it does not mean it is clean.'

export default function Stellar() {
  const [params, setParams] = useSearchParams()
  const awake = useAwake()
  const net = passkeyNetworkFrom(awake ? params.get('network') : null)
  /** One of the steps is at work, so the network cannot be changed under it. */
  const [working, setWorking] = useState(false)
  usePageMeta({
    title: 'A spending limit only you can move, on Stellar | A-Identity',
    description:
      'A working demo in eight steps. Your fingerprint or face guards a small vault: you set what an agent may spend, see a payment refused and a payment arrive, and take the money back. Test money, or tiny amounts of real money.',
    canonical: 'https://a-identity.xyz/stellar',
  })

  const switchTo = (next: PasskeyNetwork) => {
    const p = new URLSearchParams(params)
    const v = passkeyNetworkParam(next)
    if (v) p.set('network', v)
    else p.delete('network')
    setParams(p)
  }

  return (
    <ThemeScope className="min-h-screen">
      <main>
        <PageStage
          tone="ink"
          above={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
              {/* The mark is black, so on ink it stands on a pale plate, unchanged. */}
              <img src="/chains/stellar.svg" width={28} height={28} alt="" aria-hidden="true" className="h-7 w-7 rounded-lg bg-foreground p-0.5" />
              Stellar
              <span className="font-normal text-foreground/75">a working demo, made by us</span>
            </span>
          }
          title="A spending limit only you can move."
          lede="Your fingerprint or face guards a small vault. You set what an agent may spend, you can stop it, and you can take the money back."
          prop={{ object: 'safe' }}
        >
          <NetworkSwitch value={net} onChange={switchTo} disabled={working} />
        </PageStage>
        {/* Keyed by network: switching remounts all of it, so no state crosses networks. The head
            above holds none, and it stays: the switch keeps the keyboard, and nothing on screen blinks. */}
        <StellarDemo key={net} net={net} onSwitch={switchTo} onWorking={setWorking} />
      </main>
      <SiteFooter
        call={{
          title: 'Want limits like this in your product?',
          text: 'Tell us how your agents pay. We show you where the check fits.',
          to: '/contact',
          label: 'Talk to us',
          second: { href: '/how-it-works', label: 'See how it works' },
        }}
      />
    </ThemeScope>
  )
}

function StellarDemo({ net, onSwitch, onWorking }: { net: PasskeyNetwork; onSwitch: (n: PasskeyNetwork) => void; onWorking: (now: boolean) => void }) {
  const info = passkeyNetworkInfo(net)
  const testnet = net === 'stellar:testnet'
  const usdcWord = testnet ? 'test USDC' : 'USDC'
  const side = testnet ? 'test money' : 'real money'

  // What this deployment serves on this network.
  const [status, setStatus] = useState<PasskeyStatus | null>(null)
  const [statusRead, setStatusRead] = useState(false)

  // Who is signing, and what the passkey controls.
  const [account, setAccount] = useState<PasskeyAccount | null>(null)
  const [pending, setPending] = useState<{ credentialId: string; contractId: string; device: DeviceMeta | null } | null>(null)
  // The account deploy was submitted under this hash and was not in a ledger when the kit
  // stopped waiting: pending, not failed, and said that way.
  const [accountUnconfirmed, setAccountUnconfirmed] = useState<string | null>(null)
  const [deviceLabel, setDeviceLabel] = useState('')
  const [restoring, setRestoring] = useState(false)
  const [supported, setSupported] = useState(true)
  const [hostRefusal, setHostRefusal] = useState<string | null>(null)
  const [accepted, setAccepted] = useState(false)
  // The real-money box, ticked before anything is sent with real money. It is never asked with
  // test money, and it is not stored: a new visit reads the statement again. A vault this
  // browser gets back does not tick it, so a returning owner reads it too.
  const [moneyAck, setMoneyAck] = useState(false)
  const held = realMoneyHeld(info.realMoney, moneyAck)
  const [signerRefresh, setSignerRefresh] = useState(0)

  // The vault and its policy. Defaults arrive with the status, sized to its caps.
  const [dailyCap, setDailyCap] = useState('')
  const [ceiling, setCeiling] = useState('')
  const [vault, setVault] = useState<{ contract: string; explorerUrl: string; ownerReadBack: { owner: string | null; matches: boolean | null; read: string } } | null>(null)
  const [deployWrite, setDeployWrite] = useState<{ write: ChainWrite; feePayer: FeePayerNamed | null } | null>(null)
  // A vault deploy the server submitted and could not confirm in time (202 pending). It may
  // still land, so the deploy button stays off rather than invite a second vault.
  const [vaultUnconfirmed, setVaultUnconfirmed] = useState<{ reason: string; txHash: string | null } | null>(null)
  const [seed, setSeed] = useState<SeedResult | null>(null)
  const [policyWrite, setPolicyWrite] = useState<ChainWrite | null>(null)
  // A restored vault whose allowlist is already on, read live: the limit was signed in an
  // earlier session, so the agent steps need not wait for a new signature.
  const [restoredAllowlistOn, setRestoredAllowlistOn] = useState(false)

  // The trust check and the write it implies.
  const [payee, setPayee] = useState('')
  const [agentId, setAgentId] = useState('')
  const [plan, setPlan] = useState<(AllowlistPlan & { payee: string }) | null>(null)
  const [allowWrite, setAllowWrite] = useState<ChainWrite | null>(null)
  const [allowedPayee, setAllowedPayee] = useState<string | null>(null)

  // The two payments.
  const [untrusted, setUntrusted] = useState(testnet ? TESTNET_PAYEES.untrusted : '')
  const [refusal, setRefusal] = useState<AgentPay | null>(null)
  const [payment, setPayment] = useState<AgentPay | null>(null)

  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const working = busy !== null
  useEffect(() => {
    onWorking(working)
    return () => onWorking(false)
  }, [working, onWorking])
  const [step, setStep] = useState<PasskeyStep | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const caps = status?.caps ?? null
  const defaults = useMemo(() => (caps ? defaultsFor(caps) : null), [caps])
  const sponsor = status?.relayer.configured ?? null

  const addReceipt = useCallback((r: Receipt) => {
    setReceipts((prev) => (prev.some((p) => p.txHash === r.txHash) ? prev : [...prev, r]))
  }, [])

  const fail = (card: string, message: string) => setErrors((e) => ({ ...e, [card]: message }))

  /** Every action goes through here, so exactly one is in flight and each says where it is. */
  const run = useCallback(async (card: string, fn: () => Promise<void>) => {
    setBusy(card)
    setErrors((e) => ({ ...e, [card]: '' }))
    try {
      await fn()
    } catch (e) {
      setErrors((err) => ({ ...err, [card]: passkeyErrorMessage(e) }))
    } finally {
      setBusy(null)
      setStep(null)
    }
  }, [])

  /**
   * Everything that sends something goes through here. With real money it waits for the box:
   * the buttons are off until then, and this is the same answer for a call that got past one.
   * Signing in, signing out and a check send nothing, so they use run.
   */
  const send = (card: string, fn: () => Promise<void>) => {
    if (held) {
      fail(card, REAL_MONEY_HOLD)
      return Promise.resolve()
    }
    return run(card, fn)
  }
  /** The line beside a button that waits for the box. */
  const hold = held ? <RealMoneyHold /> : null

  // On load: whether this browser and host can do passkeys at all, how the deployment is
  // configured for this network, and a silent restore of a returning visitor's account on
  // THIS network. The kit is only imported when there is a session to restore.
  useEffect(() => {
    setSupported(passkeysSupported())
    setHostRefusal(relyingPartyRefusal())
    let alive = true
    void readPasskeyStatus(net).then((s) => {
      if (!alive) return
      setStatus(s)
      setStatusRead(true)
    })
    if (!hasPasskeySession(net) || relyingPartyRefusal()) {
      return () => {
        alive = false
      }
    }
    setRestoring(true)
    void restorePasskeyAccount(net)
      .then((a) => {
        if (alive && a) setAccount(a)
      })
      .catch(() => {
        /* a stale session is not an error worth showing: the sign-in button is right there */
      })
      .finally(() => {
        if (alive) setRestoring(false)
      })
    return () => {
      alive = false
    }
  }, [net])

  // The inputs start from the caps the backend enforces here, never from a constant that
  // could exceed them. A value the visitor typed is left alone.
  useEffect(() => {
    if (!defaults) return
    setDailyCap((v) => v || String(defaults.dailyCapUsd))
    setCeiling((v) => v || String(defaults.autoApproveUsd))
    // The payee check starts on a known-good payee: testnet's paid account, or on mainnet
    // the visitor's own smart account once it exists.
    setPayee((v) => v || (testnet ? TESTNET_PAYEES.trusted : (account?.contractId ?? '')))
  }, [defaults, testnet, account])

  // A returning owner gets their vault back: the id remembered for this account is read
  // live, and it is used only when its owner() is this smart account. Anything else (a vault
  // a testnet reset deleted, a record from another account) is dropped silently.
  useEffect(() => {
    if (!account || vault) return
    const remembered = rememberedVault(net, account.contractId)
    if (!remembered) return
    let alive = true
    void readPasskeyVault(net, remembered).then((v) => {
      if (!alive || !v || v.owner !== account.contractId) return
      setVault({
        contract: remembered,
        explorerUrl: contractUrl(net, remembered),
        // 'live', because it was: readPasskeyVault read owner() off the vault a moment ago, and
        // the line above keeps the vault only when that owner is this account. Any other word
        // here makes the card say the owner could not be read, which is the opposite of true.
        ownerReadBack: { owner: v.owner, matches: true, read: 'live' },
      })
      setRestoredAllowlistOn(v.allowlistEnabled)
      // This browser deployed it, and the deploy is gated on the recovery acknowledgement,
      // so the acknowledgement was given; asking again would lock the vault card for nothing.
      setAccepted(true)
    })
    return () => {
      alive = false
    }
  }, [account, vault, net])

  const label = (card: string, idle: string) => (busy === card ? `${step ? PASSKEY_STEP_LABEL[step] : 'Working'}...` : idle)
  const spin = (card: string) => busy === card && <Loader2 size={15} className="animate-spin" />
  const blocked = !supported || Boolean(hostRefusal)

  // ── 1. the passkey and its smart account ────────────────────────────────────────
  const onCreated = (p: { contractId: string; credentialId: string; device: DeviceMeta | null }) => setPending(p)

  const createAccount = () =>
    send('account', async () => {
      setAccountUnconfirmed(null)
      const r = await createPasskeyAccount(net, { label: deviceLabel.trim() || null, onStep: setStep, onCreated })
      if (r.ok) {
        setAccount(r.account)
        setPending(null)
        addReceipt({ key: 'account', label: 'Your account is set up', txHash: r.write.txHash, explorerUrl: r.write.explorerUrl })
        return
      }
      setPending({ credentialId: r.credentialId, contractId: r.contractId, device: r.device })
      if (r.write.outcome === 'pending') setAccountUnconfirmed(r.write.txHash)
      else fail('account', writeMessage(r.write, 'Your account was not set up'))
    })

  const retryDeploy = () =>
    send('account', async () => {
      if (!pending) return
      setAccountUnconfirmed(null)
      const r = await deployPendingPasskey(net, pending.credentialId, setStep)
      if (r.ok) {
        // The name typed in this session, when the device record could not keep it.
        setAccount({ ...r.account, label: r.account.label ?? (deviceLabel.trim() || null) })
        setPending(null)
        addReceipt({ key: 'account', label: 'Your account is set up', txHash: r.write.txHash, explorerUrl: r.write.explorerUrl })
        return
      }
      if (r.write.outcome === 'pending') setAccountUnconfirmed(r.write.txHash)
      else fail('account', writeMessage(r.write, 'Your account was not set up'))
    })

  const signIn = () =>
    run('account', async () => {
      setStep('passkey')
      setAccount(await signInWithPasskey(net))
      setPending(null)
      setAccountUnconfirmed(null)
    })

  const signOut = () =>
    run('account', async () => {
      await disconnectPasskey(net)
      setAccount(null)
      setPending(null)
      setAccountUnconfirmed(null)
    })

  // ── 3. the vault, and its limit signed by the passkey ───────────────────────────
  const deployVault = () =>
    send('vault', async () => {
      if (!account || !defaults) return
      if (!account.publicKeyHex) {
        fail('vault', 'This browser does not have what we compare with your account before we set up a vault. Sign out, then sign in again on your device.')
        return
      }
      const r = await deployPasskeyVault(net, {
        owner: account.contractId,
        ownerPublicKey: account.publicKeyHex,
        dailyCapUsd: Number(dailyCap),
        autoApproveUsd: Number(ceiling),
        seedUsd: defaults.seedUsd,
      })
      if (r.outcome === 'pending') {
        setVaultUnconfirmed({ reason: r.reason, txHash: r.txHash ?? null })
        return
      }
      if (r.outcome !== 'settled') {
        fail('vault', r.outcome === 'prepared' ? `${r.reason} Nothing was sent.` : r.reason)
        return
      }
      setVault({ contract: r.vault, explorerUrl: r.vaultUrl || contractUrl(net, r.vault), ownerReadBack: r.ownerReadBack })
      rememberVault(net, account.contractId, r.vault)
      setDeployWrite({ write: { outcome: 'settled', txHash: r.txHash, ledger: r.ledger, explorerUrl: r.explorerUrl }, feePayer: r.feePayer })
      addReceipt({ key: 'vault', label: 'Your vault is set up', txHash: r.txHash, explorerUrl: r.explorerUrl })
      // The seed is a separate transaction and it is allowed not to happen. An empty
      // vault is exactly why a later payment would fail, so a skipped seed is said, not hidden.
      if (r.seed?.txHash) {
        addReceipt({
          key: 'seed',
          label: `${money(r.seed.amountUsd)} ${usdcWord} put in the vault`,
          txHash: r.seed.txHash,
          explorerUrl: r.seed.explorerUrl ?? txUrl(net, r.seed.txHash),
        })
      }
      setSeed(r.seed ?? null)
    })

  const setLimit = () =>
    send('policy', async () => {
      if (!vault) return
      const w = await ownerSetPolicy(net, vault.contract, { dailyCapUsd: Number(dailyCap), autoApproveUsd: Number(ceiling), allowlistEnabled: true }, setStep)
      setPolicyWrite(w)
      if (w.outcome === 'settled') addReceipt({ key: 'policy', label: 'You signed the limit', txHash: w.txHash, explorerUrl: w.explorerUrl })
    })

  // ── 4. the trust check, and the one write it implies ────────────────────────────
  const checkPayee = () =>
    run('kya', async () => {
      if (!vault) return
      const target = payee.trim()
      if (!isAddress(target)) {
        fail('kya', 'That is not a Stellar address. It starts with G or C and has 56 characters.')
        return
      }
      setAllowWrite(null)
      const p = await planAllowlist(net, { contract: vault.contract, payee: target, agentId: agentId.trim() || undefined })
      setPlan({ ...p, payee: target })
    })

  const signAllowlist = (allowed: boolean, target: string) =>
    send('allow', async () => {
      if (!vault) return
      const w = await ownerSetAllowed(net, vault.contract, target, allowed, setStep)
      setAllowWrite(w)
      if (w.outcome === 'settled') {
        setAllowedPayee(allowed ? target : null)
        addReceipt({ key: `allow-${w.txHash}`, label: allowed ? 'You approved a receiver' : 'You took a receiver off the list', txHash: w.txHash, explorerUrl: w.explorerUrl })
      }
    })

  // ── 5 and 6. the agent pays ─────────────────────────────────────────────────────
  const payUsd = defaults?.payUsd ?? 0
  const pay = (card: 'refused' | 'settled', to: string) =>
    send(card, async () => {
      if (!vault || !payUsd) return
      const r = await agentPay(net, { contract: vault.contract, to, amountUsd: payUsd })
      if (card === 'refused') setRefusal(r)
      else setPayment(r)
      if (r.outcome === 'settled') {
        addReceipt({ key: `pay-${r.txHash}`, label: `Agent paid ${money(payUsd)} ${usdcWord}`, txHash: r.txHash, explorerUrl: r.explorerUrl })
      }
    })

  const payTarget = allowedPayee ?? (testnet ? TESTNET_PAYEES.trusted : account?.contractId ?? '')

  const accountStatus: Status = account ? 'done' : busy === 'account' ? 'busy' : 'ready'
  const recoveryStatus: Status = !account && !pending ? 'locked' : accepted ? 'done' : 'ready'
  const vaultStatus: Status = !account || !accepted ? 'locked' : policyWrite?.outcome === 'settled' ? 'done' : busy === 'vault' || busy === 'policy' ? 'busy' : 'ready'
  const kyaStatus: Status = !vault ? 'locked' : plan ? 'done' : busy === 'kya' ? 'busy' : 'ready'
  // The agent cannot pay until the owner's signed limit, which turns the allowlist on, has
  // landed: a vault starts with its allowlist off, and agent-pay refuses (allowlist_off)
  // rather than let our operator key pay anyone from an open vault.
  const allowlistOn = policyWrite?.outcome === 'settled' || restoredAllowlistOn
  // Step 5 is there to show one thing, the vault's own refusal, and only that answer is drawn
  // as finished ('stopped'). Every other answer leaves the step open with its reason under the
  // button: a call the backend declined to sign or the network turned away (outcome 'failed'),
  // one that was prepared or is still pending, and a payment that settled after all.
  const refusedStatus: Status = !vault || !allowlistOn ? 'locked' : refusal?.outcome === 'refused' ? 'stopped' : busy === 'refused' ? 'busy' : 'ready'
  const paidStatus: Status = !vault || !allowlistOn ? 'locked' : payment?.outcome === 'settled' ? 'done' : busy === 'settled' ? 'busy' : 'ready'
  const ownerStatus: Status = !vault || !account ? 'locked' : 'ready'
  // After the vault, never before: the vault deploy refuses an account with a second rule.
  const deviceStatus: Status = !account || !vault ? 'locked' : 'ready'

  // The token waits at the first step that is open and not finished.
  const statuses = [accountStatus, recoveryStatus, vaultStatus, kyaStatus, refusedStatus, paidStatus, ownerStatus, deviceStatus]
  const turn = statuses.findIndex((x) => x === 'ready' || x === 'busy')
  const stateOf = (i: number): RailStep['state'] => (i === turn ? 'now' : statuses[i] === 'done' || statuses[i] === 'stopped' ? 'done' : 'next')

  const sa = status?.smartAccount

  const steps: RailStep[] = [
    // 1: the passkey
    {
      id: 'step-passkey',
      title: '1. Create your account',
      state: stateOf(0),
      children: (
          <StepCard
            turn={turn === 0}
            lede={
              <>
                You only need your fingerprint, your face or your device code. There is no app to install and there are no recovery
                words to write down. The key to your account stays on your device, or in the password manager that syncs it.{' '}
                <span data-names>Your device calls it a passkey.</span>
              </>
            }
            status={accountStatus}
            chip={
              account ? (
                <Chip tone="ok">account ready</Chip>
              ) : restoring ? (
                <Chip tone="muted">looking for your account</Chip>
              ) : accountUnconfirmed ? (
                <Chip tone="warn">sent, not confirmed</Chip>
              ) : pending ? (
                <Chip tone="warn">not set up yet</Chip>
              ) : undefined
            }
          >
            {account ? (
              <div className="grid gap-3">
                <AddressLink net={net} value={account.contractId} label="Your account on Stellar" />
                <DeviceSummary device={account.device} label={account.label} />
                <div className="flex flex-wrap items-center gap-3">
                  {account.creation && <TxLink hash={account.creation.txHash} url={txUrl(net, account.creation.txHash)} label="receipt" />}
                  <button type="button" onClick={signOut} disabled={busy !== null} className={BTN_QUIET}>
                    Sign out
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-4">
                {!pending && (
                  <div className="sm:max-w-[18rem]">
                    <label className={LABEL} htmlFor="stellar-device-name">
                      Name this device (optional)
                    </label>
                    <input
                      id="stellar-device-name"
                      type="text"
                      maxLength={20}
                      value={deviceLabel}
                      onChange={(e) => setDeviceLabel(e.target.value)}
                      placeholder="my phone"
                      className={INPUT}
                      disabled={busy !== null}
                    />
                  </div>
                )}
                {pending && (
                  <div className="grid gap-3 rounded-card bg-warn/10 p-4 sm:p-5">
                    <AddressLink
                      net={net}
                      value={pending.contractId}
                      label="Your account on Stellar"
                      note={<Chip tone="warn">{accountUnconfirmed ? 'sent, not confirmed' : 'not set up yet'}</Chip>}
                    />
                    <DeviceSummary device={pending.device} label={deviceLabel.trim() || null} />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={pending ? retryDeploy : createAccount} disabled={busy !== null || blocked || !status || held} className={BTN}>
                    {spin('account')}
                    {label('account', pending ? 'Finish setting it up' : 'Create my account')}
                  </button>
                  {(!pending || accountUnconfirmed) && (
                    <button type="button" onClick={signIn} disabled={busy !== null || blocked || !status} className={BTN_QUIET}>
                      {accountUnconfirmed ? 'It arrived: sign in' : 'I already have one'}
                    </button>
                  )}
                  {hold}
                </div>
              </div>
            )}
            {errors.account && <p className="mt-3 text-small text-danger">{errors.account}</p>}
            {pending && accountUnconfirmed && !errors.account && busy !== 'account' && (
              <p className="mt-3 text-small text-warn">
                We sent it, and we had no confirmation when we stopped waiting, so your account may still arrive. Open the receipt
                before you press Finish setting it up. If the account is there, sign in instead. Setting up an account that already
                exists is refused and costs nothing.{' '}
                <TxLink hash={accountUnconfirmed} url={txUrl(net, accountUnconfirmed)} />
              </p>
            )}
            {pending && !accountUnconfirmed && !errors.account && busy !== 'account' && (
              <p className="mt-3 text-small text-warn">The key is on your device, but its account is not set up yet.</p>
            )}
          </StepCard>
      ),
    },

    // 2: the recovery position
    {
      id: 'step-recovery',
      title: '2. Know what happens if you lose your device',
      state: stateOf(1),
      children: (
          <StepCard
            turn={turn === 1}
            waits="Comes after step 1"
            lede="Read this before any money goes in. Step 3 stays locked until you tick the box."
            status={recoveryStatus}
            chip={accepted ? <Chip tone="ok">understood</Chip> : undefined}
          >
            <RecoveryNotice accepted={accepted} onAccept={setAccepted} realMoney={!testnet} disabled={busy !== null} />
          </StepCard>
      ),
    },

    // 3: the vault and its limit
    {
      id: 'step-vault',
      title: '3. Set up a vault and its limit',
      state: stateOf(2),
      children: (
          <StepCard
            turn={turn === 2}
            waits="Comes after step 2"
            lede={`A vault is a locked box that keeps your limits, and you own it. We first check that this device is the only one that can open your account. Then we set up the vault and put a little ${usdcWord} in it. You sign the limit yourself, which proves the vault is yours.`}
            status={vaultStatus}
            chip={vault ? <Chip tone={policyWrite?.outcome === 'settled' ? 'ok' : 'accent'}>{policyWrite?.outcome === 'settled' ? 'limit is set' : 'vault ready'}</Chip> : undefined}
          >
            <div className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL} htmlFor="stellar-daily-cap">
                    Limit for a day (USDC){caps ? `, at most ${money(caps.dailyCapMaxUsd)}` : ''}
                  </label>
                  <input
                    id="stellar-daily-cap"
                    type="number"
                    min="0"
                    max={caps?.dailyCapMaxUsd}
                    step="any"
                    inputMode="decimal"
                    value={dailyCap}
                    onChange={(e) => setDailyCap(e.target.value)}
                    disabled={!!vault}
                    className={INPUT}
                  />
                </div>
                <div>
                  <label className={LABEL} htmlFor="stellar-ceiling">
                    Limit for one payment (USDC){caps ? `, at most ${money(caps.perPaymentMaxUsd)}` : ''}
                  </label>
                  <input
                    id="stellar-ceiling"
                    type="number"
                    min="0"
                    max={caps?.perPaymentMaxUsd}
                    step="any"
                    inputMode="decimal"
                    value={ceiling}
                    onChange={(e) => setCeiling(e.target.value)}
                    disabled={!!vault}
                    className={INPUT}
                  />
                </div>
              </div>

              {!vault ? (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={deployVault}
                    disabled={busy !== null || !account || !accepted || !defaults || vaultUnconfirmed !== null || held}
                    className={BTN}
                  >
                    {spin('vault')}
                    {busy === 'vault' ? 'Checking your account and setting up...' : 'Set up the vault'}
                  </button>
                  {defaults && (
                    <span className="text-small text-foreground/75">
                      We put {money(defaults.seedUsd)} {usdcWord} in it, so it can pay.
                    </span>
                  )}
                  {account && !accepted && <span className="text-small text-warn">Tick the box in step 2 first.</span>}
                  {account && accepted && hold}
                </div>
              ) : (
                <div className="grid gap-3">
                  <AddressLink net={net} value={vault.contract} label="Your vault" />
                  {vault.ownerReadBack.read === 'live' ? (
                    <p className={`text-small ${vault.ownerReadBack.matches ? 'text-ok' : 'text-danger'}`}>
                      The vault says who owns it: <span className="break-all font-mono">{vault.ownerReadBack.owner}</span>
                      {vault.ownerReadBack.matches ? '. That is your account.' : '. That is NOT your account.'}
                    </p>
                  ) : (
                    <p className="text-small text-warn">We could not read who owns the vault just now. The public record above shows it.</p>
                  )}
                  {deployWrite && <TxResult net={net} write={deployWrite.write} what="The vault" feePayer={deployWrite.feePayer} decode={false} />}
                  {seed && !seed.txHash && (
                    <p className="text-small text-warn">
                      The vault starts empty, because the first money did not arrive. Step 6 will be refused until the vault holds some{' '}
                      {usdcWord}.
                      {seed.reason && <Detail>{seed.reason}</Detail>}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" onClick={setLimit} disabled={busy !== null || held} className={policyWrite?.outcome === 'settled' ? BTN_QUIET : BTN}>
                      {spin('policy')}
                      {label('policy', policyWrite?.outcome === 'settled' ? 'Sign it again' : 'Sign the limit on your device')}
                    </button>
                    <span className="text-small text-foreground/75">
                      {money(Number(dailyCap))} a day, {money(Number(ceiling))} a payment, and only to receivers you approve.
                    </span>
                    {hold}
                  </div>
                  {policyWrite && <TxResult net={net} write={policyWrite} what="The limit" />}
                </div>
              )}
              {vaultUnconfirmed && !vault && (
                <p className="text-small text-warn">
                  We sent the vault and it is not confirmed yet. The button stays off, so that you do not get a second vault. If the
                  receipt shows that it failed, reload the page to try again.
                  {vaultUnconfirmed.txHash ? (
                    <>
                      {' '}
                      <TxLink hash={vaultUnconfirmed.txHash} url={txUrl(net, vaultUnconfirmed.txHash)} />
                    </>
                  ) : null}
                  <Detail>{vaultUnconfirmed.reason}</Detail>
                </p>
              )}
              {errors.vault && <p className="text-small text-danger">{errors.vault}</p>}
              {errors.policy && <p className="text-small text-danger">{errors.policy}</p>}
            </div>
          </StepCard>
      ),
    },

    // 4: the trust check
    {
      id: 'step-payee',
      title: '4. Check who gets the money',
      state: stateOf(3),
      children: (
          <StepCard
            turn={turn === 3}
            waits="Comes after step 3"
            lede="We answer OK to pay, Be careful or Don't pay, with the reason. You decide, and you sign the change to your approved list yourself."
            status={kyaStatus}
            chip={plan ? <Chip tone={DECISION_TONE[plan.decision]}>{ANSWER[plan.decision]}</Chip> : undefined}
          >
            <div className="grid gap-4">
              <div>
                <label className={LABEL} htmlFor="stellar-payee">
                  Who gets the money?
                </label>
                <input
                  id="stellar-payee"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                  placeholder="A Stellar address: G... or C..."
                  className={`${INPUT} font-mono`}
                />
                <div className="mt-2 flex flex-wrap items-center gap-2 text-small text-foreground/75">
                  {(testnet || account) && 'Try'}
                  {testnet ? (
                    <>
                      <button type="button" onClick={() => setPayee(TESTNET_PAYEES.trusted)} className={BTN_QUIET}>
                        Someone we have paid
                      </button>
                      <button type="button" onClick={() => setPayee(TESTNET_PAYEES.untrusted)} className={BTN_QUIET}>
                        The one our vault refused
                      </button>
                    </>
                  ) : (
                    account && (
                      <button type="button" onClick={() => setPayee(account.contractId)} className={BTN_QUIET}>
                        Your own account
                      </button>
                    )
                  )}
                </div>
              </div>
              <div>
                <label className={LABEL} htmlFor="stellar-agent-id">
                  Agent number (optional)
                </label>
                <input
                  id="stellar-agent-id"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={agentId}
                  onChange={(e) => setAgentId(e.target.value)}
                  placeholder="849980"
                  className={`${INPUT} font-mono sm:max-w-[16rem]`}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={checkPayee} disabled={busy !== null || !vault} className={BTN}>
                  {spin('kya')}
                  {busy === 'kya' ? 'Checking...' : 'Check this receiver'}
                </button>
              </div>

              {plan && (
                <div className={WELL}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tone={DECISION_TONE[plan.decision]}>{ANSWER[plan.decision]}</Chip>
                    {plan.risk != null && <Chip tone="muted">risk {String(plan.risk)}</Chip>}
                    <Chip tone="muted">{BEHIND[plan.binding] ?? plan.binding}</Chip>
                  </div>
                  {plan.binding === 'none' ? (
                    <>
                      <p className="mt-3 text-body text-foreground/80">{NOBODY_BEHIND_IT}</p>
                      {plan.reasons.length > 0 && <Detail>{plan.reasons.join('. ')}</Detail>}
                    </>
                  ) : plan.reasons.length > 0 && (
                    <ul className="mt-3 grid gap-1.5">
                      {plan.reasons.map((r) => (
                        <li key={r} className="text-body text-foreground/80">
                          {r}
                        </li>
                      ))}
                    </ul>
                  )}
                  {plan.serverWarning && <Detail>{plan.serverWarning}</Detail>}

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {plan.chainAction ? (
                      <button type="button" onClick={() => signAllowlist(plan.chainAction!.ok, plan.chainAction!.payee)} disabled={busy !== null || held} className={BTN}>
                        {spin('allow')}
                        {label('allow', plan.chainAction.ok ? 'Approve this receiver' : 'Take this receiver off the list')}
                      </button>
                    ) : (
                      <p className="text-small text-foreground/75">Be careful changes nothing in your vault. You decide whether to approve this receiver.</p>
                    )}
                    {plan.decision !== 'ALLOW' && (
                      <button type="button" onClick={() => signAllowlist(true, plan.payee)} disabled={busy !== null || held} className={BTN_QUIET}>
                        Approve anyway
                      </button>
                    )}
                    {hold}
                  </div>
                  {allowWrite && (
                    <div className="mt-3">
                      <TxResult net={net} write={allowWrite} what="The change to your approved list" />
                    </div>
                  )}
                  {errors.allow && <p className="mt-3 text-small text-danger">{errors.allow}</p>}
                </div>
              )}
              {errors.kya && <p className="text-small text-danger">{errors.kya}</p>}
              <p className="text-small text-foreground/75">
                OK to pay: you can put the receiver on your approved list. Don't pay: you can take it off, and the vault then refuses it.
                Be careful: nothing changes unless you say so.
              </p>
            </div>
          </StepCard>
      ),
    },

    // 5: the refusal
    {
      id: 'step-refusal',
      title: '5. See a payment refused',
      state: stateOf(4),
      children: (
          <StepCard
            turn={turn === 4}
            waits="Comes after step 3"
            lede="The agent tries to pay someone who is not on your approved list. The vault refuses before any money moves."
            status={refusedStatus}
            chip={refusal?.outcome === 'refused' ? <Chip tone="danger">refused</Chip> : undefined}
          >
            <div className="grid gap-3">
              {testnet ? (
                <AddressLink net={net} value={TESTNET_PAYEES.untrusted} label="Someone who is not on your list" />
              ) : (
                <div>
                  <label className={LABEL} htmlFor="stellar-untrusted">
                    Someone you have not approved
                  </label>
                  <input
                    id="stellar-untrusted"
                    type="text"
                    spellCheck={false}
                    autoComplete="off"
                    value={untrusted}
                    onChange={(e) => setUntrusted(e.target.value)}
                    placeholder="A Stellar address: G... or C..."
                    className={`${INPUT} font-mono`}
                  />
                  <p className="mt-1.5 text-small text-foreground/75">Any Stellar address that is not on your approved list. A refused payment moves nothing and costs nothing.</p>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => pay('refused', untrusted.trim())}
                  disabled={busy !== null || !vault || !payUsd || !isAddress(untrusted) || held}
                  className={BTN}
                >
                  {spin('refused')}
                  {busy === 'refused' ? 'Asking the vault...' : payUsd ? `Try to pay ${money(payUsd)}` : 'Try to pay'}
                </button>
                {vault && allowlistOn && hold}
              </div>
              {refusal?.outcome === 'refused' && (
                <div className="rounded-card bg-danger/10 p-4 sm:p-5">
                  <p className="text-body font-semibold text-danger">
                    Refused. {vaultSays(refusal.contractErrorName, refusal.contractErrorCode)}
                  </p>
                  <p className="mt-2 text-body text-foreground/80">The vault said no, so no money moved and it cost nothing. A payment stopped this early leaves no receipt.</p>
                  <Detail>
                    {refusal.contractErrorName ?? 'refused'}
                    {refusal.contractErrorCode != null ? ` (#${refusal.contractErrorCode})` : ''}. {refusal.note ?? 'Rejected in simulation, so no transaction was submitted.'}
                  </Detail>
                  {testnet && (
                    <>
                      <p className="mt-3 text-body text-foreground/80">
                        A few refusals do reach the network, and those have a receipt. Here is one from our own rehearsal with test money: we
                        took the receiver off the list while the payment was already on its way.
                      </p>
                      <p className="mt-2">
                        <TxLink hash={RECORDED_TESTNET_REFUSAL} url={txUrl('stellar:testnet', RECORDED_TESTNET_REFUSAL)} label="receipt of that refusal" />
                      </p>
                    </>
                  )}
                </div>
              )}
              {refusal && refusal.outcome !== 'refused' && refusal.outcome !== 'settled' && <p className="text-xs text-warn">{refusal.reason}</p>}
              {refusal?.outcome === 'settled' && (
                <p className="text-small text-warn">
                  This payment went through. So the receiver was on your approved list after all, or the list is not on yet: sign the limit
                  in step 3. <TxLink hash={refusal.txHash} url={refusal.explorerUrl} />
                </p>
              )}
              {errors.refused && <p className="text-small text-danger">{errors.refused}</p>}
            </div>
          </StepCard>
      ),
    },

    // 6: the payment
    {
      id: 'step-payment',
      title: '6. See a payment arrive',
      state: stateOf(5),
      children: (
          <StepCard
            turn={turn === 5}
            waits="Comes after step 3"
            lede="Same vault, same agent, same amount. This receiver is on your approved list and the amount is inside your limit, so the payment arrives. Our server signs this one for the agent, inside the limits you set."
            status={paidStatus}
            chip={payment?.outcome === 'settled' ? <Chip tone="ok">paid</Chip> : undefined}
          >
            <div className="grid gap-3">
              {payTarget ? (
                <AddressLink
                  net={net}
                  value={payTarget}
                  label={allowedPayee ? 'The receiver you approved' : testnet ? 'Someone we have paid' : 'Your own account'}
                />
              ) : (
                <p className="text-small text-foreground/75">Create your account in step 1 first. With real money, the receiver here is your own account.</p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => pay('settled', payTarget)} disabled={busy !== null || !vault || !payTarget || !payUsd || held} className={BTN}>
                  {spin('settled')}
                  {busy === 'settled' ? 'Paying...' : payUsd ? `Pay ${money(payUsd)}` : 'Pay'}
                </button>
                {!allowedPayee && <span className="text-small text-foreground/75">Approve the receiver in step 4 first, or the vault refuses this too.</span>}
                {vault && allowlistOn && hold}
              </div>
              {payment?.outcome === 'settled' && (
                <TxResult
                  net={net}
                  write={{ outcome: 'settled', txHash: payment.txHash, ledger: payment.ledger, explorerUrl: payment.explorerUrl }}
                  what="The payment"
                  feePayer={payment.feePayer}
                  decode={false}
                />
              )}
              {payment?.outcome === 'refused' && (
                <p className="text-small text-warn">
                  Refused. {vaultSays(payment.contractErrorName, payment.contractErrorCode)} No money moved.
                  {payment.contractErrorName === 'PayeeNotAllowed' && ' Approve the receiver in step 4, then try again.'}
                  {payment.note && <Detail>{payment.note}</Detail>}
                </p>
              )}
              {payment && payment.outcome !== 'settled' && payment.outcome !== 'refused' && <p className="text-xs text-warn">{payment.reason}</p>}
              {errors.settled && <p className="text-small text-danger">{errors.settled}</p>}
            </div>
          </StepCard>
      ),
    },

    // 7: the owner's levers
    {
      id: 'step-owner',
      title: '7. Freeze it, or take the money back',
      state: stateOf(6),
      children: (
          <StepCard
            turn={turn === 6}
            waits="Comes after step 3"
            lede="Only you can do these two. Freeze the vault, and every payment by the agent stops. Or take the money out, back to you. Our server can do neither."
            status={ownerStatus}
          >
            {vault && account ? (
              <div className="grid gap-2">
                {hold}
                <OwnerActions
                  net={net}
                  vault={vault.contract}
                  smartAccount={account.contractId}
                  disabled={held}
                  onSettled={(r) => addReceipt({ key: `owner-${r.write.txHash}`, label: `${r.label}, signed by you`, txHash: r.write.txHash, explorerUrl: r.write.explorerUrl })}
                />
              </div>
            ) : (
              <p className="text-small text-foreground/75">Set up the vault in step 3 first.</p>
            )}
          </StepCard>
      ),
    },

    // 8: a second device
    {
      id: 'step-device',
      title: '8. Add another device',
      state: stateOf(7),
      children: (
          <StepCard
            turn={turn === 7}
            waits="Comes after step 3"
            lede="With one device, losing it means losing the vault. A second device can open the account on its own."
            status={deviceStatus}
          >
            {account && vault ? (
              <div className="grid gap-2">
                {hold}
                <AddDevice
                  net={net}
                  disabled={busy !== null || blocked || held}
                  onAdded={() => setSignerRefresh((n) => n + 1)}
                />
              </div>
            ) : account ? (
              <p className="text-small text-foreground/75">
                Set up the vault in step 3 first. That step checks that only this device can open your account, so a second device added
                too early would stop it.
              </p>
            ) : (
              <p className="text-small text-foreground/75">Create your account in step 1 first.</p>
            )}
          </StepCard>
      ),
    },
  ]

  return (
    <>
      {/* In here and not with the head: it looks its sections up once, when it is mounted. */}
      <StopsNav stops={STOPS} />

      <Band id="before">
        <BandHead title="Read this before you start." lede="What money this page uses, and what nobody can give back to you." />
        {/* Said first and in full, because on this side the steps below go nowhere until it is set up. */}
        {sponsor === false && (
          <Notice
            className={cn(NOTICE, 'mb-[var(--gap)]')}
            tone="careful"
            title={`Nothing can be sent with ${side} right now.`}
            action={
              testnet ? undefined : (
                <Button type="button" variant="secondary" onClick={() => onSwitch('stellar:testnet')} disabled={busy !== null}>
                  Use test money instead
                </Button>
              )
            }
          >
            The service that pays the network fees is not set up for this side. The steps show what they would have sent, and send nothing.
          </Notice>
        )}
        <div className="grid gap-[var(--gap)] lg:grid-cols-2">
          {testnet ? (
            <Notice className={NOTICE} title="This is test money.">
              Everything on this side uses test USDC, which is worth nothing. No real money moves.
            </Notice>
          ) : (
            <Notice className={NOTICE} tone="careful" title="This is real money, in tiny amounts.">
              This side uses real USDC from Circle. Our service keeps the amounts tiny
              {caps ? (
                <>
                  : we put {money(caps.seedUsdDefault)} in your vault. You can set a limit of at most {money(caps.dailyCapMaxUsd)} a day and{' '}
                  {money(caps.perPaymentMaxUsd)} for one payment, and our service never pays more than {money(caps.agentPayMaxUsd)} at once. We give out{' '}
                  {money(caps.sharedDailyCeilingUsd)} a day for all visitors together
                </>
              ) : null}
              .
            </Notice>
          )}
          <Notice className={NOTICE} tone="careful" title="Without your device there is no way back in.">
            {RECOVERY_FIRST_SENTENCE}
          </Notice>
        </div>

        {/* Real money only: what is ready and what waits, read live, and the box every button that
            sends something waits for. Before step 1, because step 1 already sends something. */}
        {info.realMoney && (
          <div className="mt-[var(--gap)] grid gap-[var(--gap)] lg:grid-cols-2">
            <ReadyList className="rise" status={status} answered={statusRead ? status !== null : null} />
            <RealMoneyNotice className="rise" accepted={moneyAck} onAccept={setMoneyAck} disabled={busy !== null} />
          </div>
        )}

        {/* What stops the demo here is a line of its own, open when nothing below can work. */}
        <Folds className="mt-[var(--head)]">
          {!supported && (
            <Fold open size="sm" title={<Stop>This browser cannot run the demo.</Stop>}>
              Open this page in a current Chrome, Safari or Edge, at an address that starts with https. You can still read every step below.
            </Fold>
          )}
          {hostRefusal && (
            <Fold open size="sm" title={<Stop>The demo does not work at this address.</Stop>}>
              {hostRefusal}
            </Fold>
          )}
          {statusRead && !status && (
            <Fold open size="sm" title={<Stop>Our service did not answer.</Stop>}>
              So this page does not know its limits yet, and the steps stay off. Give it a few seconds and reload.
            </Fold>
          )}
          {sponsor !== false && (
            <Fold title="Who pays the network fees" size="sm">
              {sponsor === true && 'Not you. A payment service (OpenZeppelin Channels) or A-Identity pays them, and every receipt below names the account that paid.'}
              {sponsor === null && (statusRead ? 'Our service did not say whether the fees on this side are paid for you.' : 'We are reading whether the fees on this side are paid for you.')}
            </Fold>
          )}
          <div data-dev>
          <Fold title="For developers" size="sm">
            <p>
              Signing uses smart-account-kit {SMART_ACCOUNT_KIT_VERSION} against OpenZeppelin smart-account contracts
              {sa ? (
                <>
                  {' '}
                  (account wasm <span className="font-mono">{sa.wasmHash.slice(0, 8)}...</span>, WebAuthn verifier{' '}
                  <span className="font-mono">{shortId(sa.webauthnVerifier)}</span>, as recorded for {info.label})
                </>
              ) : null}
              .
            </p>
            {sa?.verified && <p className="mt-3 break-words">Where those ids come from: {sa.verified}</p>}
            {sponsor === false && (
              <p className="mt-3">The fee sponsor is not configured on this deployment for {info.label}, so the signing steps report what they would have submitted rather than submitting it.</p>
            )}
            <p className="mt-3">
              The passkey controls an OpenZeppelin smart account, a C... contract, and that account owns a fresh AgentSpendPolicy vault. The
              server deploys the vault only after it has read off the ledger that this passkey is the account's one signer. Our server holds
              the vault's operator key: it can call pay() inside the policy, and it cannot withdraw, change the limit, unfreeze the vault or add a signer.
            </p>
            <p className="mt-3">
              The on-chain allowlist is binary: ALLOW writes an entry, WARN is a server-side flag and writes nothing, and DENY writes a revoke
              so pay() reverts with PayeeNotAllowed. Only two of the three verdicts ever touch the ledger. A refused payment fails in
              simulation, so it has no hash.
            </p>
          </Fold>
          </div>
        </Folds>
      </Band>

      <Band id="steps" tone="lilac">
        <Split
          title="Eight steps, in order."
          lede="You need no wallet and no money of your own. You can read every step now. Its buttons work once the steps before it are done."
          aside={
            <>
              <p className="text-body font-medium" aria-live="polite">
                {turn < 0 ? 'Nothing left to do.' : `Step ${turn + 1} of 8`}
                <span className="block text-small font-normal text-foreground/80">
                  {receipts.length === 0 ? 'No receipt yet' : `${receipts.length} receipt${receipts.length === 1 ? '' : 's'} so far`}
                </span>
              </p>
              <span aria-hidden="true" className="mt-4 block h-1.5 overflow-hidden rounded-full bg-secondary">
                <span
                  className="block h-full origin-left rounded-full bg-action transition-[scale] duration-700 ease-[var(--ease-glide)] motion-reduce:transition-none"
                  style={{ scale: `${turn < 0 ? 1 : (turn + 1) / 8} 1` }}
                />
              </span>
              <Button asChild variant="secondary" className="mt-6">
                <a href="#receipts">
                  Your receipts <ArrowRight size={16} aria-hidden="true" />
                </a>
              </Button>
              {/* On a low window the column would be cut off while it stays in view, so there it goes. */}
              <div aria-hidden="true" className="mt-10 hidden lg:block [@media(max-height:820px)]:!hidden">
                <OwlOnDisc className="mx-auto -mb-[5px] w-[270px]">
                  <OwlSwitch pose={busy ? 'down' : plan ? DECISION_OWL[plan.decision] : 'neutral'} poses={STEP_OWLS} className="w-full" />
                </OwlOnDisc>
                <Rail height={16} />
              </div>
            </>
          }
        >
          {account && (
            <div className="mb-10">
              <RecoveryBadge net={net} contractId={account.contractId} refreshKey={signerRefresh} vaultDeployed={Boolean(vault)} />
            </div>
          )}
          {/* The upright rail stands on column 5 and the words of every step start on column 6. */}
          <RailSteps name="stellar" steps={steps} className="min-w-0 [&>li]:gap-x-3.5 sm:[&>li]:gap-x-[22px] lg:[&>li]:gap-x-0 lg:[&>li]:grid-cols-[calc((100%+var(--gap))/8)_minmax(0,1fr)]" />
        </Split>
      </Band>

      {/* Everything this session put on the ledger, in order, with the stack of records it goes on. */}
      <Band id="receipts" tone="ink" stand>
        <div className="grid-12 items-end">
          <div className="relative z-10 self-start lg:col-span-7 lg:pb-[var(--head)]">
            <BandHead
              id="stellar-receipts"
              className="[&>div]:!col-span-full"
              title="Your receipts."
              lede={`What you did here with ${side}, in the order it happened. Nothing is listed until it has a public receipt.`}
            />
            {vault && (
              <p className="mb-6 text-body text-foreground/80">
                Your vault:{' '}
                <a href={contractUrl(net, vault.contract)} target="_blank" rel="noopener noreferrer" className={`font-mono ${ON_INK_LINK}`}>
                  {shortId(vault.contract)}
                </a>{' '}
                on the public record.
              </p>
            )}
            <div aria-live="polite">
              {receipts.length === 0 ? (
                <p className="border-t border-border pt-5 text-sub font-medium">
                  {sponsor === false ? `No receipts yet, because nothing can be sent with ${side} right now.${testnet ? '' : ' Use test money to get one.'}` : 'No receipts yet. Do step 1 and the first one appears here.'}
                </p>
              ) : (
                <ol className="border-t border-border">
                  {receipts.map((r, i) => (
                    <li key={r.txHash} style={nth(i)} className="flex flex-wrap items-center justify-between gap-x-6 border-b border-border py-4">
                      <span className="text-sub font-medium">{r.label}</span>
                      <a href={r.explorerUrl} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-11 items-center gap-1.5 text-small ${ON_INK_LINK}`}>
                        Open receipt <span className="font-mono">{r.txHash.slice(0, 10)}</span> <ArrowUpRight size={15} aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
          <div className="rise w-full max-w-[420px] justify-self-end lg:col-span-5 lg:max-w-none">
            <StandingObject name="record" size={0.62} align="right" decorative sizes="(min-width: 1024px) 860px, 150vw" />
          </div>
        </div>
        <Rail height={20} className="rail-bleed" />
      </Band>

      <Band id="plainly">
        <Plainly
          title="Good to know."
          link={{ to: '/explorer', label: 'Look up an agent' }}
          items={[
            {
              key: 'money',
              says: testnet
                ? 'This side uses test USDC. Nothing on it moves real money, and when the test network is reset, everything on it is gone.'
                : 'This side uses real USDC. The amounts are tiny, and our server keeps them tiny for every visitor.',
            },
            {
              key: 'lost',
              says: 'If you lose every device that opens your account, the money in the vault is out of reach. Nobody can get it back, and that includes A-Identity.',
            },
            {
              key: 'keys',
              says: 'We never see the key on your device. Our server holds a second key, for the agent. It can pay inside the limits you signed, and with the approved list on, only receivers you approved. It cannot take money out, change your limit, unfreeze the vault or let another device in.',
            },
            {
              key: 'refused',
              says: `Most refused payments are stopped before they reach the network, so they have no receipt.${testnet ? ' The refusal we link in step 5 is a recorded one, from our own rehearsal.' : ''}`,
            },
            { key: 'ours', says: 'We build on Stellar. That does not mean the network or its makers endorse us.' },
          ]}
        />
      </Band>
    </>
  )
}

/** Who stands behind the address, as the check found it. */
const BEHIND: Record<string, string> = {
  'linked-wallet': 'its owner proved this wallet',
  declared: 'the agent you named, not proved',
  none: 'nobody known behind it',
}

/** The server's own words under the plain ones, for whoever has to find out more. */
function Detail({ children }: { children: React.ReactNode }) {
  return (
    <span data-dev className="mt-2 block break-words text-small font-normal text-foreground/75">
      For developers: {children}
    </span>
  )
}

/** The two notices are one row, so they are one size. */
const NOTICE = 'rise rounded-panel p-6 sm:p-8'
const ON_INK_LINK = 'rounded-md underline decoration-foreground/40 underline-offset-4 transition-colors duration-150 hover:decoration-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

/** The name of something that stops the demo, with its sign, so it is not read as one more question. */
function Stop({ children }: { children: React.ReactNode }) {
  return (
    <span className="flex items-start gap-3">
      <CircleAlert size={20} aria-hidden="true" className="mt-[3px] shrink-0 text-warn" />
      <span>{children}</span>
    </span>
  )
}

/** One sentence for a write that did not settle, naming what was being attempted. */
function writeMessage(write: ChainWrite, what: string): string {
  if (write.outcome === 'prepared') return `${what}. The service that pays the network fees is not set up for this side, so nothing was sent.`
  if (write.outcome === 'refused') return `${what}: ${write.reason}`
  if (write.outcome === 'pending') return `Sent and not confirmed yet: ${write.reason}`
  return `${what}: ${write.outcome === 'failed' ? write.reason : 'we got no receipt.'}`
}
