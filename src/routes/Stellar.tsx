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
import { RECOVERY_FIRST_SENTENCE, RecoveryBadge, RecoveryNotice } from '../components/stellar/RecoveryState'
import TxResult from '../components/stellar/TxResult'
import { usePageMeta } from '../lib/head'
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
 * passkey. The switch is in the open, each side says what it costs, and the whole demo
 * remounts on a switch, so nothing from one network is ever shown on the other.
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
  { id: 'plainly', label: 'Stated plainly' },
]

const DECISION_TONE: Record<Decision, 'ok' | 'warn' | 'danger'> = { ALLOW: 'ok', WARN: 'warn', DENY: 'danger' }

export default function Stellar() {
  const [params, setParams] = useSearchParams()
  const net = passkeyNetworkFrom(params.get('network'))
  usePageMeta({
    title: 'A passkey that owns a spend vault on Stellar | A-Identity',
    description:
      'A passkey becomes an OpenZeppelin smart account on Stellar, that account owns an AgentSpendPolicy vault and signs its limit, the risk engine answers ALLOW, WARN or DENY, and the vault refuses the payment it should. Mainnet in dust amounts, or testnet. Every step links its transaction.',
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
        {/* Keyed by network: switching remounts everything, so no state crosses networks. */}
        <StellarDemo key={net} net={net} onSwitch={switchTo} />
      </main>
      <SiteFooter
        call={{
          title: 'See what already ran on Stellar.',
          text: 'Every transaction we claim there, with its receipt.',
          to: '/proof/stellar',
          label: 'See receipts',
        }}
      />
    </ThemeScope>
  )
}

function StellarDemo({ net, onSwitch }: { net: PasskeyNetwork; onSwitch: (n: PasskeyNetwork) => void }) {
  const info = passkeyNetworkInfo(net)
  const testnet = net === 'stellar:testnet'
  const usdcWord = testnet ? 'test USDC' : 'USDC'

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
    run('account', async () => {
      setAccountUnconfirmed(null)
      const r = await createPasskeyAccount(net, { label: deviceLabel.trim() || null, onStep: setStep, onCreated })
      if (r.ok) {
        setAccount(r.account)
        setPending(null)
        addReceipt({ key: 'account', label: 'Smart account deployed', txHash: r.write.txHash, explorerUrl: r.write.explorerUrl })
        return
      }
      setPending({ credentialId: r.credentialId, contractId: r.contractId, device: r.device })
      if (r.write.outcome === 'pending') setAccountUnconfirmed(r.write.txHash)
      else fail('account', writeMessage(r.write, 'The smart account was not deployed'))
    })

  const retryDeploy = () =>
    run('account', async () => {
      if (!pending) return
      setAccountUnconfirmed(null)
      const r = await deployPendingPasskey(net, pending.credentialId, setStep)
      if (r.ok) {
        // The name typed in this session, when the device record could not keep it.
        setAccount({ ...r.account, label: r.account.label ?? (deviceLabel.trim() || null) })
        setPending(null)
        addReceipt({ key: 'account', label: 'Smart account deployed', txHash: r.write.txHash, explorerUrl: r.write.explorerUrl })
        return
      }
      if (r.write.outcome === 'pending') setAccountUnconfirmed(r.write.txHash)
      else fail('account', writeMessage(r.write, 'The smart account was not deployed'))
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
    run('vault', async () => {
      if (!account || !defaults) return
      if (!account.publicKeyHex) {
        fail('vault', 'This browser does not hold the passkey public key for this account, which the server checks against the account before deploying. Disconnect and sign in with your passkey again.')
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
        fail('vault', r.outcome === 'prepared' ? `${r.reason} Nothing was submitted.` : r.reason)
        return
      }
      setVault({ contract: r.vault, explorerUrl: r.vaultUrl || contractUrl(net, r.vault), ownerReadBack: r.ownerReadBack })
      rememberVault(net, account.contractId, r.vault)
      setDeployWrite({ write: { outcome: 'settled', txHash: r.txHash, ledger: r.ledger, explorerUrl: r.explorerUrl }, feePayer: r.feePayer })
      addReceipt({ key: 'vault', label: 'Vault deployed', txHash: r.txHash, explorerUrl: r.explorerUrl })
      // The seed is a separate transaction and it is allowed not to happen. An empty
      // vault is exactly why a later payment would fail, so a skipped seed is said, not hidden.
      if (r.seed?.txHash) {
        addReceipt({
          key: 'seed',
          label: `Vault funded with ${money(r.seed.amountUsd)} ${usdcWord}`,
          txHash: r.seed.txHash,
          explorerUrl: r.seed.explorerUrl ?? txUrl(net, r.seed.txHash),
        })
      }
      setSeed(r.seed ?? null)
    })

  const setLimit = () =>
    run('policy', async () => {
      if (!vault) return
      const w = await ownerSetPolicy(net, vault.contract, { dailyCapUsd: Number(dailyCap), autoApproveUsd: Number(ceiling), allowlistEnabled: true }, setStep)
      setPolicyWrite(w)
      if (w.outcome === 'settled') addReceipt({ key: 'policy', label: 'Limit set by the passkey', txHash: w.txHash, explorerUrl: w.explorerUrl })
    })

  // ── 4. the trust check, and the one write it implies ────────────────────────────
  const checkPayee = () =>
    run('kya', async () => {
      if (!vault) return
      const target = payee.trim()
      if (!isAddress(target)) {
        fail('kya', 'That is not a Stellar address. An account starts with G, a contract with C, and both are 56 characters.')
        return
      }
      setAllowWrite(null)
      const p = await planAllowlist(net, { contract: vault.contract, payee: target, agentId: agentId.trim() || undefined })
      setPlan({ ...p, payee: target })
    })

  const signAllowlist = (allowed: boolean, target: string) =>
    run('allow', async () => {
      if (!vault) return
      const w = await ownerSetAllowed(net, vault.contract, target, allowed, setStep)
      setAllowWrite(w)
      if (w.outcome === 'settled') {
        setAllowedPayee(allowed ? target : null)
        addReceipt({ key: `allow-${w.txHash}`, label: allowed ? 'Payee allowed on chain' : 'Payee revoked on chain', txHash: w.txHash, explorerUrl: w.explorerUrl })
      }
    })

  // ── 5 and 6. the agent pays ─────────────────────────────────────────────────────
  const payUsd = defaults?.payUsd ?? 0
  const pay = (card: 'refused' | 'settled', to: string) =>
    run(card, async () => {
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
      title: '1. Create your passkey',
      state: stateOf(0),
      children: (
          <StepCard
            turn={turn === 0}
            lede={
              <>
                No wallet and no seed phrase. The passkey's private key stays in your device's authenticator (or in the password
                manager that syncs it) and controls an OpenZeppelin smart account, a C... contract deployed for you on {info.label}.
              </>
            }
            status={accountStatus}
            chip={
              account ? (
                <Chip tone="ok">smart account live</Chip>
              ) : restoring ? (
                <Chip tone="muted">restoring</Chip>
              ) : accountUnconfirmed ? (
                <Chip tone="warn">submitted, not confirmed</Chip>
              ) : pending ? (
                <Chip tone="warn">not deployed yet</Chip>
              ) : undefined
            }
          >
            {account ? (
              <div className="grid gap-3">
                <AddressLink net={net} value={account.contractId} label="Your smart account" />
                <DeviceSummary device={account.device} label={account.label} />
                <div className="flex flex-wrap items-center gap-3">
                  {account.creation && <TxLink hash={account.creation.txHash} url={txUrl(net, account.creation.txHash)} label="deployed in" />}
                  <button type="button" onClick={signOut} disabled={busy !== null} className={BTN_QUIET}>
                    Disconnect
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
                      label="Your smart account"
                      note={<Chip tone="warn">{accountUnconfirmed ? 'submitted, not confirmed' : 'not deployed yet'}</Chip>}
                    />
                    <DeviceSummary device={pending.device} label={deviceLabel.trim() || null} />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" onClick={pending ? retryDeploy : createAccount} disabled={busy !== null || blocked || !status} className={BTN}>
                    {spin('account')}
                    {label('account', pending ? 'Finish deploying it' : 'Create a passkey account')}
                  </button>
                  {(!pending || accountUnconfirmed) && (
                    <button type="button" onClick={signIn} disabled={busy !== null || blocked || !status} className={BTN_QUIET}>
                      {accountUnconfirmed ? 'It landed: sign in' : 'I already have one'}
                    </button>
                  )}
                </div>
              </div>
            )}
            {errors.account && <p className="mt-3 text-small text-danger">{errors.account}</p>}
            {pending && accountUnconfirmed && !errors.account && busy !== 'account' && (
              <p className="mt-3 text-small text-warn">
                The deploy was submitted and was not in a ledger yet when the wait ran out, so it may still land. Check the link
                before you press Finish deploying it: if it landed, sign in instead; a second deploy of an account
                that already exists is refused and costs nothing.{' '}
                <TxLink hash={accountUnconfirmed} url={txUrl(net, accountUnconfirmed)} />
              </p>
            )}
            {pending && !accountUnconfirmed && !errors.account && busy !== 'account' && (
              <p className="mt-3 text-small text-warn">The passkey exists on your device, but its account is not deployed yet.</p>
            )}
          </StepCard>
      ),
    },

    // 2: the recovery position
    {
      id: 'step-recovery',
      title: '2. Know how you recover it',
      state: stateOf(1),
      children: (
          <StepCard
            turn={turn === 1}
            waits="Opens after step 1"
            lede="Read this before any money goes in. The vault deploy below stays locked until you tick the box."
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
      title: '3. Deploy a vault and set its limit',
      state: stateOf(2),
      children: (
          <StepCard
            turn={turn === 2}
            waits="Opens after step 2"
            lede={`A fresh AgentSpendPolicy vault whose owner is your smart account. The server first reads your account off the ledger and deploys only if this passkey is its one signer; it then seeds the vault with ${usdcWord}, and you sign the limit yourself, which is what proves the passkey owns it.`}
            status={vaultStatus}
            chip={vault ? <Chip tone={policyWrite?.outcome === 'settled' ? 'ok' : 'accent'}>{policyWrite?.outcome === 'settled' ? 'limit on chain' : 'vault live'}</Chip> : undefined}
          >
            <div className="grid gap-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={LABEL} htmlFor="stellar-daily-cap">
                    Daily cap (USDC){caps ? `, at most ${money(caps.dailyCapMaxUsd)}` : ''}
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
                    Per payment (USDC){caps ? `, at most ${money(caps.perPaymentMaxUsd)}` : ''}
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
                    disabled={busy !== null || !account || !accepted || !defaults || vaultUnconfirmed !== null}
                    className={BTN}
                  >
                    {spin('vault')}
                    {busy === 'vault' ? 'Checking your account and deploying...' : 'Deploy the vault'}
                  </button>
                  {defaults && (
                    <span className="text-small text-foreground/75">
                      Seeded with {money(defaults.seedUsd)} {usdcWord} so it can pay.
                    </span>
                  )}
                  {account && !accepted && <span className="text-small text-warn">Tick the box in step 2 first.</span>}
                </div>
              ) : (
                <div className="grid gap-3">
                  <AddressLink net={net} value={vault.contract} label="Your vault" />
                  {vault.ownerReadBack.read === 'live' ? (
                    <p className={`text-small ${vault.ownerReadBack.matches ? 'text-ok' : 'text-danger'}`}>
                      owner() read back from the vault: <span className="break-all font-mono">{vault.ownerReadBack.owner}</span>
                      {vault.ownerReadBack.matches ? ', which is your smart account.' : ', which is NOT your smart account.'}
                    </p>
                  ) : (
                    <p className="text-small text-warn">The vault's owner() could not be read back just now; the explorer link above shows it.</p>
                  )}
                  {deployWrite && <TxResult net={net} write={deployWrite.write} what="The vault deploy" feePayer={deployWrite.feePayer} decode={false} />}
                  {seed && !seed.txHash && (
                    <p className="text-small text-warn">
                      The vault starts empty: {seed.reason ?? 'the seed transfer did not happen.'} Step 6 will be refused for want of a
                      balance until it holds some {usdcWord}.
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" onClick={setLimit} disabled={busy !== null} className={policyWrite?.outcome === 'settled' ? BTN_QUIET : BTN}>
                      {spin('policy')}
                      {label('policy', policyWrite?.outcome === 'settled' ? 'Sign it again' : 'Sign the limit with your passkey')}
                    </button>
                    <span className="text-small text-foreground/75">
                      set_policy({money(Number(dailyCap))} a day, {money(Number(ceiling))} a payment, allowlist on)
                    </span>
                  </div>
                  {policyWrite && <TxResult net={net} write={policyWrite} what="The limit" />}
                </div>
              )}
              {vaultUnconfirmed && !vault && (
                <p className="text-small text-warn">
                  The vault deploy was submitted and is not confirmed yet: {vaultUnconfirmed.reason} The deploy button stays off so a
                  second vault is not created. If the link shows the transaction failed, reload the page to try again.
                  {vaultUnconfirmed.txHash ? (
                    <>
                      {' '}
                      <TxLink hash={vaultUnconfirmed.txHash} url={txUrl(net, vaultUnconfirmed.txHash)} />
                    </>
                  ) : null}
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
      title: '4. Check who you are about to pay',
      state: stateOf(3),
      children: (
          <StepCard
            turn={turn === 3}
            waits="Opens after step 3"
            lede="Our risk engine answers ALLOW, WARN or DENY for this payee, and hands back the one chain write that verdict implies. You sign it with the passkey."
            status={kyaStatus}
            chip={plan ? <Chip tone={DECISION_TONE[plan.decision]}>{plan.decision}</Chip> : undefined}
          >
            <div className="grid gap-4">
              <div>
                <label className={LABEL} htmlFor="stellar-payee">
                  Payee
                </label>
                <input
                  id="stellar-payee"
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={payee}
                  onChange={(e) => setPayee(e.target.value)}
                  placeholder="G... or C..."
                  className={`${INPUT} font-mono`}
                />
                <div className="mt-2 flex flex-wrap items-center gap-2 text-small text-foreground/75">
                  {(testnet || account) && 'Try'}
                  {testnet ? (
                    <>
                      <button type="button" onClick={() => setPayee(TESTNET_PAYEES.trusted)} className={BTN_QUIET}>
                        A payee we have paid
                      </button>
                      <button type="button" onClick={() => setPayee(TESTNET_PAYEES.untrusted)} className={BTN_QUIET}>
                        The one we refused
                      </button>
                    </>
                  ) : (
                    account && (
                      <button type="button" onClick={() => setPayee(account.contractId)} className={BTN_QUIET}>
                        Your own smart account
                      </button>
                    )
                  )}
                </div>
              </div>
              <div>
                <label className={LABEL} htmlFor="stellar-agent-id">
                  Agent id (optional)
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
                  {busy === 'kya' ? 'Checking...' : 'Check this payee'}
                </button>
              </div>

              {plan && (
                <div className={WELL}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip tone={DECISION_TONE[plan.decision]}>{plan.decision}</Chip>
                    {plan.risk != null && <Chip tone="muted">risk {String(plan.risk)}</Chip>}
                    <Chip tone="muted">binding: {plan.binding}</Chip>
                  </div>
                  {plan.reasons.length > 0 && (
                    <ul className="mt-3 grid gap-1.5">
                      {plan.reasons.map((r) => (
                        <li key={r} className="text-body text-foreground/80">
                          {r}
                        </li>
                      ))}
                    </ul>
                  )}
                  {plan.serverWarning && <p className="mt-3 text-small text-warn">{plan.serverWarning}</p>}

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {plan.chainAction ? (
                      <button type="button" onClick={() => signAllowlist(plan.chainAction!.ok, plan.chainAction!.payee)} disabled={busy !== null} className={BTN}>
                        {spin('allow')}
                        {label('allow', plan.chainAction.ok ? 'Allow this payee with your passkey' : 'Revoke this payee with your passkey')}
                      </button>
                    ) : (
                      <p className="text-small text-foreground/75">A WARN writes nothing on chain. It is a flag our server keeps, and the vault is unchanged.</p>
                    )}
                    {plan.decision !== 'ALLOW' && (
                      <button type="button" onClick={() => signAllowlist(true, plan.payee)} disabled={busy !== null} className={BTN_QUIET}>
                        Allow anyway
                      </button>
                    )}
                  </div>
                  {allowWrite && (
                    <div className="mt-3">
                      <TxResult net={net} write={allowWrite} what="The allowlist entry" />
                    </div>
                  )}
                  {errors.allow && <p className="mt-3 text-small text-danger">{errors.allow}</p>}
                </div>
              )}
              {errors.kya && <p className="text-small text-danger">{errors.kya}</p>}
              <p className="text-small text-foreground/75">
                The on-chain allowlist is binary: ALLOW writes an entry, WARN is a server-side flag and writes nothing, and DENY writes
                a revoke so pay() reverts with PayeeNotAllowed. Only two of the three verdicts ever touch the ledger.
              </p>
            </div>
          </StepCard>
      ),
    },

    // 5: the refusal
    {
      id: 'step-refusal',
      title: '5. The agent pays someone untrusted',
      state: stateOf(4),
      children: (
          <StepCard
            turn={turn === 4}
            waits="Opens once you sign the limit in step 3"
            lede="The agent asks the vault to pay an address that is not on the allowlist. The vault refuses before anything moves."
            status={refusedStatus}
            chip={refusal?.outcome === 'refused' ? <Chip tone="danger">refused</Chip> : undefined}
          >
            <div className="grid gap-3">
              {testnet ? (
                <AddressLink net={net} value={TESTNET_PAYEES.untrusted} label="Untrusted payee" />
              ) : (
                <div>
                  <label className={LABEL} htmlFor="stellar-untrusted">
                    An address you have not allowed
                  </label>
                  <input
                    id="stellar-untrusted"
                    type="text"
                    spellCheck={false}
                    autoComplete="off"
                    value={untrusted}
                    onChange={(e) => setUntrusted(e.target.value)}
                    placeholder="G... or C..."
                    className={`${INPUT} font-mono`}
                  />
                  <p className="mt-1.5 text-small text-foreground/75">Any Stellar address that is not on your allowlist. A refused payment moves nothing and costs nothing.</p>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => pay('refused', untrusted.trim())}
                  disabled={busy !== null || !vault || !payUsd || !isAddress(untrusted)}
                  className={BTN}
                >
                  {spin('refused')}
                  {busy === 'refused' ? 'Asking the vault...' : `Try to pay ${money(payUsd)}`}
                </button>
              </div>
              {refusal?.outcome === 'refused' && (
                <div className="rounded-card bg-danger/10 p-4 sm:p-5">
                  <p className="text-body font-semibold text-danger">
                    {refusal.contractErrorName ?? 'refused'}
                    {refusal.contractErrorCode != null ? ` (#${refusal.contractErrorCode})` : ''}
                  </p>
                  <p className="mt-2 text-body text-foreground/80">
                    {refusal.note ??
                      'The vault rejected the call in simulation, so no transaction was ever submitted and there is no hash to show. A refused payment costs nothing and leaves no ledger entry.'}
                  </p>
                  {testnet && (
                    <>
                      <p className="mt-3 text-body text-foreground/80">
                        For what the same refusal looks like ON a ledger, here is one recorded on testnet, from a rehearsal where the payee
                        was revoked while the agent's transaction was already in flight, so it landed and reverted:
                      </p>
                      <p className="mt-2">
                        <TxLink hash={RECORDED_TESTNET_REFUSAL} url={txUrl('stellar:testnet', RECORDED_TESTNET_REFUSAL)} label="testnet refusal on chain" />
                      </p>
                    </>
                  )}
                </div>
              )}
              {refusal && refusal.outcome !== 'refused' && refusal.outcome !== 'settled' && <p className="text-xs text-warn">{refusal.reason}</p>}
              {refusal?.outcome === 'settled' && (
                <p className="text-small text-warn">
                  This payment settled, which means the payee was on the allowlist after all (or the allowlist is not on yet: sign the
                  limit in step 3). <TxLink hash={refusal.txHash} url={refusal.explorerUrl} />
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
      title: '6. The agent pays someone trusted',
      state: stateOf(5),
      children: (
          <StepCard
            turn={turn === 5}
            waits="Opens once you sign the limit in step 3"
            lede="Same vault, same agent, same amount. This payee is on the allowlist and inside the limit, so the payment settles. Our operator key signs this one, inside the policy your passkey set."
            status={paidStatus}
            chip={payment?.outcome === 'settled' ? <Chip tone="ok">settled</Chip> : undefined}
          >
            <div className="grid gap-3">
              {payTarget ? (
                <AddressLink
                  net={net}
                  value={payTarget}
                  label={allowedPayee ? 'The payee you allowed' : testnet ? 'Trusted payee' : 'Your own smart account'}
                />
              ) : (
                <p className="text-small text-foreground/75">Create your passkey account first; on mainnet the trusted payee is your own smart account.</p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => pay('settled', payTarget)} disabled={busy !== null || !vault || !payTarget || !payUsd} className={BTN}>
                  {spin('settled')}
                  {busy === 'settled' ? 'Paying...' : `Pay ${money(payUsd)}`}
                </button>
                {!allowedPayee && <span className="text-small text-foreground/75">Allow it in step 4 first, or the vault will refuse this too.</span>}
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
                  The vault refused it: {payment.contractErrorName ?? 'contract error'}
                  {payment.contractErrorCode != null ? ` (#${payment.contractErrorCode})` : ''}. {payment.note ?? 'Allow the payee in step 4, then try again.'}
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
            waits="Opens after step 3"
            lede="The owner's own controls, signed by your passkey through the smart account: a freeze that stops every agent payment, and a withdrawal back to you. The operator key can do neither."
            status={ownerStatus}
          >
            {vault && account ? (
              <OwnerActions
                net={net}
                vault={vault.contract}
                smartAccount={account.contractId}
                onSettled={(r) => addReceipt({ key: `owner-${r.write.txHash}`, label: `${r.label}, signed by the passkey`, txHash: r.write.txHash, explorerUrl: r.write.explorerUrl })}
              />
            ) : (
              <p className="text-small text-foreground/75">Deploy the vault in step 3 first.</p>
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
            waits="Opens after step 3"
            lede="One passkey on one device is one point of failure. A second device gets its own rule on your smart account, so either can sign alone."
            status={deviceStatus}
          >
            {account && vault ? (
              <AddDevice
                net={net}
                disabled={busy !== null || blocked}
                onAdded={() => setSignerRefresh((n) => n + 1)}
              />
            ) : account ? (
              <p className="text-small text-foreground/75">
                Deploy the vault in step 3 first. The vault deploy checks that this passkey is your account's one signer, so a second
                device added before it would stop the deploy for this account.
              </p>
            ) : (
              <p className="text-small text-foreground/75">Create your passkey account in step 1 first.</p>
            )}
          </StepCard>
      ),
    },
  ]

  return (
    <>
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
        lede="Your face or fingerprint becomes an account on Stellar: it owns a small vault, sets what an agent may spend, and can freeze it or take the money back."
        prop={{ object: 'safe' }}
      >
        <NetworkSwitch value={net} onChange={onSwitch} disabled={busy !== null} />
      </PageStage>
      <StopsNav stops={STOPS} />

      <Band id="before">
        <BandHead title="Before you start." lede="Two things nobody may miss. The rest is one line each." />
        <div className="grid gap-[var(--gap)] lg:grid-cols-2">
          {testnet ? (
            <Notice className={NOTICE} title="Testnet. No real money.">
              Everything here runs on Stellar testnet with test USDC. Nothing on this side moves real money.
            </Notice>
          ) : (
            <Notice className={NOTICE} tone="careful" title="Mainnet. This is real money, in tiny amounts.">
              This side is Stellar mainnet with real Circle USDC, in dust amounts the server enforces
              {caps ? (
                <>
                  : a seed of {money(caps.seedUsdDefault)}, a daily cap of at most {money(caps.dailyCapMaxUsd)}, payments of at most{' '}
                  {money(caps.agentPayMaxUsd)}, and {money(caps.sharedDailyCeilingUsd)} a day in seeds across every visitor together
                </>
              ) : null}
              .
            </Notice>
          )}
          <Notice className={NOTICE} tone="careful" title="There is no way back in without your device.">
            {RECOVERY_FIRST_SENTENCE}
          </Notice>
        </div>

        {/* What stops the demo here is a line of its own, open when nothing below can work. */}
        <Folds className="mt-[var(--head)]">
          {!supported && (
            <Fold open size="sm" title={<Stop>This browser cannot create passkeys.</Stop>}>
              Open this page in a current Chrome, Safari or Edge over https to run the demo; every step below still explains what it does.
            </Fold>
          )}
          {hostRefusal && (
            <Fold open size="sm" title={<Stop>Passkeys do not work at this address.</Stop>}>
              {hostRefusal}
            </Fold>
          )}
          {statusRead && !status && (
            <Fold open size="sm" title={<Stop>The backend did not answer for {info.label}.</Stop>}>
              The caps and contract ids this page needs are unknown. Give it a few seconds and reload.
            </Fold>
          )}
          <Fold title={sponsor === false ? <Stop>Nothing can be submitted from here right now.</Stop> : 'Who pays the network fees'} size="sm">
            {sponsor === true && 'Network fees are sponsored: a relayer (OpenZeppelin Channels) pays them, and each transaction below names the account that paid.'}
            {sponsor === false &&
              `The fee sponsor is not configured on this deployment for ${info.label}, so the signing steps will report what they would have submitted rather than submitting it.`}
            {sponsor === null && (statusRead ? `This deployment did not say whether fees are sponsored on ${info.label}.` : 'Reading whether fees are sponsored here.')}
          </Fold>
          <Fold title="What signs, and which contracts are underneath" size="sm">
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
          </Fold>
        </Folds>
      </Band>

      <Band id="steps" tone="lilac">
        <Split
          title="Eight steps, in order."
          lede="You need no wallet, no seed phrase and no XLM. Read any step now; it starts to work when the token reaches it."
          aside={
            <>
              <p className="text-body font-medium" aria-live="polite">
                {turn < 0 ? 'Nothing left to do.' : `Step ${turn + 1} of 8`}
                <span className="block text-small font-normal text-foreground/80">
                  {receipts.length === 0 ? 'No transaction yet' : `${receipts.length} transaction${receipts.length === 1 ? '' : 's'} so far`}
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
              title="Your receipts"
              lede={`Every transaction this page put on ${info.label}, in the order it happened. Nothing is listed here without a hash that made a ledger.`}
            />
            {vault && (
              <p className="mb-6 text-body text-foreground/80">
                Your vault:{' '}
                <a href={contractUrl(net, vault.contract)} target="_blank" rel="noopener noreferrer" className={`font-mono ${ON_INK_LINK}`}>
                  {shortId(vault.contract)}
                </a>{' '}
                on stellar.expert ({info.short}).
              </p>
            )}
            <div aria-live="polite">
              {receipts.length === 0 ? (
                <p className="border-t border-border pt-5 text-sub font-medium">No transactions yet. Do step 1 and this fills itself in.</p>
              ) : (
                <ol className="border-t border-border">
                  {receipts.map((r, i) => (
                    <li key={r.txHash} style={nth(i)} className="flex flex-wrap items-center justify-between gap-x-6 border-b border-border py-4">
                      <span className="text-sub font-medium">{r.label}</span>
                      <a href={r.explorerUrl} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-11 items-center gap-1.5 text-small ${ON_INK_LINK}`}>
                        transaction <span className="font-mono">{r.txHash.slice(0, 10)}</span> <ArrowUpRight size={15} aria-hidden="true" />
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
          link={{ to: '/explorer', label: 'Browse all agents' }}
          items={[
            {
              key: 'money',
              says: testnet
                ? 'This side is Stellar testnet and test USDC. Nothing on it moves real money, and a testnet reset takes it all with it.'
                : 'This side is Stellar mainnet. The USDC is real and the amounts are dust, capped by the server for every visitor.',
            },
            {
              key: 'lost',
              says: "Lose every device with this passkey and the vault's funds are unreachable; nobody, including A-Identity, can recover them.",
            },
            {
              key: 'keys',
              says: "The passkey's private key never leaves your authenticator. Our server holds the vault's operator key: it can call pay() inside the cap and ceiling you signed, and with the allowlist on only to payees you allowed. It cannot withdraw, change your limit, unfreeze the vault or add a signer.",
            },
            {
              key: 'refused',
              says: `A refused payment fails in simulation, so it has no hash.${testnet ? ' The linked refusal is a recorded one from a testnet rehearsal.' : ''}`,
            },
            { key: 'ours', says: 'We build on Stellar. That does not mean the network or its makers endorse us.' },
          ]}
        />
      </Band>
    </>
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
  if (write.outcome === 'prepared') return `The fee sponsor is not configured on this deployment, so ${what.toLowerCase()} and nothing was submitted.`
  if (write.outcome === 'refused') return `${what}: ${write.reason}`
  if (write.outcome === 'pending') return `Submitted and not confirmed yet: ${write.reason}`
  return `${what}: ${write.outcome === 'failed' ? write.reason : 'no transaction was returned.'}`
}
