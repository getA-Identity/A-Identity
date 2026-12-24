import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { apiFetch, readJson, explainError } from '../../../lib/api'
import { CHAINS, CHAIN_BY_ID } from '../../../lib/chains'
import { plainName } from '../../../lib/payment-words'
import { noteRead } from '../../../lib/platformAgents'
import { authHeaders, useAuth } from '../../../store/auth'
import { shortAddress as short } from '../../../lib/utils'
import { usdc } from '../money'
import { Fold, Folds } from '../../site/Fold'
import { Notice } from '../../site/Notice'
import { Tag } from '../../site/Tag'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import StellarVaultPanel, { KeyState } from './StellarVaultPanel'
import StellarVaultsLive from '../../proof/StellarVaultsLive'

type VaultState = {
  vaultAddress: string | null
  /** CAIP-2 of the chain the vault lives on, e.g. 'stellar:testnet' or 'eip155:5042002'. */
  chain?: string | null
  ecosystem?: 'evm' | 'stellar' | 'algorand'
  /** Who signs owner-only calls: the server (it owns the vault) or the human's wallet. */
  ownerSigning?: 'server' | 'wallet'
  owner?: string
  operator?: string
  dailyCapUsd?: number
  autoApproveUsd?: number
  frozen?: boolean
  allowlistEnabled?: boolean
  spentTodayUsd?: number
  balanceUsd?: number
  sessionKeyExpiry?: number
  sessionKeyExpired?: boolean
  explorer?: string
  error?: string
}

/** The chip on a live vault, from the chain it actually landed on. */
function liveLabel(v: VaultState): string {
  if (v.ecosystem === 'stellar' || v.chain?.startsWith('stellar:'))
    return v.chain === 'stellar:pubnet' ? 'Live on Stellar, real money' : 'Live on Stellar, test money'
  // By the registry's own name, so an Arc TESTNET vault never reads as an Arc Mainnet one.
  const c = CHAINS.find((x) => x.caip2 === v.chain)
  return c ? `Live on ${plainName(c)}, ${c.testnet ? 'test' : 'real'} money` : 'Live'
}

const LINK = 'font-medium text-accent underline underline-offset-4'

/** Human-readable "expires in ~Xh Ym" for a UNIX-seconds expiry. */
function untilLabel(expiryUnix?: number): string {
  if (!expiryUnix) return ''
  const secs = expiryUnix - Math.floor(Date.now() / 1000)
  if (secs <= 0) return 'expired'
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  return h > 0 ? `~${h}h ${m}m left` : `~${m}m left`
}

/**
 * Deploy the agent's policy as a real smart contract. Once live, address payments settle
 * THROUGH the vault: a payment over the cap or auto-approve line reverts onchain, not just
 * on our server. Programmable money enforcing itself.
 *
 * Which chain depends on who is signed in. An EVM or email session deploys on Arc TESTNET (the
 * backend's ARC_CHAIN): our server key deploys it, pays the gas, funds it with test USDC and is
 * its operator, while the owner is the session's wallet or the agent's wallet (the backend
 * refuses when there is neither). Owner-only calls on such a vault are signed by that owner
 * wallet, which this panel cannot do; /app/vault/arc can, and the panel links there. A vault
 * the owner deploys from their own wallet, on Arc Mainnet, is made on /app/vault/arc itself.
 * A Stellar wallet session deploys a Soroban vault OWNED BY THAT WALLET, so freeze, withdraw
 * and the session-key deadline are signed in the wallet and this panel only prepares and
 * submits them.
 */
export default function VaultPanel({ agentId }: { agentId: string }) {
  const [vault, setVault] = useState<VaultState | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [fund, setFund] = useState('2')
  const [sessionHours, setSessionHours] = useState('1')
  const [busyKey, setBusyKey] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  // A Stellar wallet session deploys the vault on Stellar, where that wallet can own it.
  // Any other session deploys on Arc, as before.
  const onStellar = useAuth((s) => s.ecosystem) === 'stellar'

  // A refresh never unmounts what is on screen. It used to: `loading` swapped the whole
  // panel for a skeleton, which unmounted the Stellar owner controls and threw away the
  // receipt (hash, ledger, pending state) of the transaction that had just triggered the
  // refresh. The skeleton is now for the first read only; later reads update in place.
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch(`/api/agents/vault?agentId=${agentId}`)
      const body = await readJson<VaultState>(res)
      // A non-2xx body is an error message, not a vault: keep the last good state on screen
      // and say what failed, instead of rendering the error body as an empty vault.
      if (!res.ok) {
        setErr(explainError(res.status, body.error))
        noteRead('vault', false)
        return
      }
      // The server always says which vault, or null for none. Anything else is no answer.
      if (!body || !('vaultAddress' in body)) throw new Error('no vault answer')
      setVault(body)
      setErr(null)
      noteRead('vault', true)
    } catch {
      setErr('The vault could not be read. Try again in a moment.')
      noteRead('vault', false)
    } finally {
      setLoading(false)
    }
  }, [agentId])

  useEffect(() => {
    setVault(null)
    if (agentId) load()
  }, [agentId, load])

  const provision = async () => {
    setBusy(true)
    setErr(null)
    setNote(null)
    try {
      const res = await apiFetch('/api/agents/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        // On Stellar there is no funding step: the vault is funded by sending USDC to its
        // contract id afterwards, so no amount is sent here.
        body: JSON.stringify(
          onStellar ? { agentId, chain: 'stellar-testnet' } : { agentId, fundUsd: Math.max(0, Number(fund) || 0) },
        ),
        timeoutMs: 90_000, // deploying a contract + funding it on-chain takes a while
        onWaking: () => setErr('Our server is waking up...'),
      })
      const j = await readJson<{ error?: string; note?: string }>(res)
      if (!res.ok) {
        setErr(explainError(res.status, j.error))
        return
      }
      if (j.error) setErr(j.error)
      else setErr(null)
      if (j.note) setNote(j.note)
      await load()
    } catch {
      setErr('No answer yet. Setting up a vault can be slow: give it a moment and try again.')
    } finally {
      setBusy(false)
    }
  }

  const setSessionKey = async (opts: { durationHours?: number; revoke?: boolean }) => {
    setBusyKey(true)
    setErr(null)
    try {
      const res = await apiFetch('/api/agents/session-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId, ...opts }),
        timeoutMs: 60_000,
      })
      const j = await readJson<{ error?: string; ownerGated?: boolean; reason?: string }>(res)
      if (!res.ok) { setErr(explainError(res.status, j.error)); return }
      if (j.ownerGated) setErr(j.reason ?? 'The vault owner must sign this from their own wallet.')
      await load()
    } catch {
      setErr("Could not change the agent's key (our server may be waking up, try again).")
    } finally {
      setBusyKey(false)
    }
  }

  const has = !!vault?.vaultAddress
  /** The read failed, so nobody knows whether there is a vault: no offer to set up a second one. */
  const unread = !vault && !loading
  const keyActive = has && (vault?.sessionKeyExpiry ?? 0) > 0 && !vault?.sessionKeyExpired
  const stellarVault = has && (vault?.ecosystem === 'stellar' || (vault?.chain ?? '').startsWith('stellar:'))
  // Owner-only calls are signed by the human's wallet, so the controls for them live here
  // only when the backend says a wallet is the owner and tells us which account it is.
  const stellarOwnerControls = stellarVault && vault?.ownerSigning === 'wallet' && !!vault?.owner && !!vault?.chain

  // An Arc vault opens in the public Arc vault panel, where its owner's wallet can sign.
  const arcPanel =
    has && !stellarVault && vault?.chain && vault.vaultAddress
      ? `/app/vault/arc?network=${encodeURIComponent(vault.chain)}&contract=${encodeURIComponent(vault.vaultAddress)}`
      : null

  /** A figure the server left out was not read, and it never shows as 0. */
  const usd = (n?: number) => (n == null ? 'No answer' : usdc(n))

  return (
    <Panel className="rise">
      <div className={has ? undefined : 'grid gap-x-6 gap-y-6 xl:grid-cols-12'}>
      <div className="xl:col-span-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <DisplayHeading size="title" as="h3">In a vault of its own</DisplayHeading>
        {has && <Tag tone="live">{liveLabel(vault!)}</Tag>}
        {!has && !loading && <Tag>{unread ? 'Could not be read' : 'Not set up'}</Tag>}
      </div>
      <p className="mt-3 max-w-[62ch] text-body text-foreground/75">
        {has
          ? "The agent's payments to a wallet address go through this vault. It refuses anything over a limit by itself, even if our server is wrong or away."
          : 'A vault holds the money and the same limits. Once it is live, the agent pays from it, and it refuses anything over a limit by itself, even if our server is wrong or away.'}
      </p>
      </div>

      {loading && !vault ? (
        <div className="grid grid-cols-2 gap-4 xl:col-span-6" aria-label="Loading the vault">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 rounded-card" />
          ))}
        </div>
      ) : has ? (
        <div className="mt-6">
          {vault!.frozen && (
            <Notice tone="stop" title="Frozen." className="mb-5">
              The agent cannot spend from this vault.
            </Notice>
          )}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
            {(
              [
                ['In the vault', usd(vault!.balanceUsd)],
                ['Spent today', usd(vault!.spentTodayUsd)],
                ['One payment', usd(vault!.autoApproveUsd)],
                ['One day', usd(vault!.dailyCapUsd)],
              ] as const
            ).map(([k, v]) => (
              <div key={k}>
                <dt className="text-small text-foreground/75">{k}</dt>
                <dd className="mt-0.5 text-sub font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-small">
            <a href={vault!.explorer} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-9 items-center gap-1.5 font-mono ${LINK}`}>
              {short(vault!.vaultAddress!)} <ExternalLink size={14} aria-hidden="true" />
              <span className="sr-only">in the public record</span>
            </a>
            {arcPanel && (
              <span className="text-foreground/75">
                <Link to={arcPanel} className={LINK}>
                  Open its page
                </Link>
                {vault!.ownerSigning === 'wallet'
                  ? ': there the owner can freeze it, change the limits, replace the key and take money out, signed in their own wallet, if it is our current vault.'
                  : ': what it holds and what it allows, read live.'}
              </span>
            )}
          </p>

          {/* A Stellar vault whose owner is a wallet is changed BY that wallet: the server
              prepares the call, the wallet signs it, the server broadcasts it. The Arc path
              below asks the server to sign. */}
          {stellarOwnerControls && (
            <StellarVaultPanel
              network={vault!.chain!}
              contract={vault!.vaultAddress!}
              owner={vault!.owner!}
              frozen={!!vault!.frozen}
              sessionKeyExpiry={vault!.sessionKeyExpiry}
              sessionKeyExpired={vault!.sessionKeyExpired}
              onDone={load}
            />
          )}

          {/* Session key: a time-bounded spend authority the human grants the agent. */}
          {!stellarOwnerControls && (
            <div className="mt-6 border-t border-border pt-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-body font-medium">How long the agent may use it</h4>
                <KeyState active={keyActive} expired={!!vault!.sessionKeyExpired} left={untilLabel(vault!.sessionKeyExpiry)} />
              </div>
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="vault-hours" className="text-small font-medium">Hours from now</label>
                  <Input id="vault-hours" type="number" min="0" step="1" value={sessionHours} onChange={(e) => setSessionHours(e.target.value)} className="mt-2 w-28 tabular-nums" />
                </div>
                <Button type="button" variant="inverse" onClick={() => setSessionKey({ durationHours: Math.max(0, Number(sessionHours) || 0) })} disabled={busyKey} size="lg">
                  {busyKey ? 'Signing...' : keyActive ? 'Give it more time' : 'Set the end time'}
                </Button>
                {keyActive && (
                  <Button type="button" variant="outline" onClick={() => setSessionKey({ revoke: true })} disabled={busyKey} size="lg">
                    Stop the key now
                  </Button>
                )}
              </div>
              <p className="mt-4 max-w-[68ch] text-small text-foreground/75">
                The agent's key works inside the limits above and until the time you set. After it, the vault refuses the agent's payments until you set a new one. A new date turns the current key back on,
                even after you stopped it, because the date belongs to the vault and not to one key. If the key may have leaked, freeze the vault and{' '}
                <Link to={arcPanel ?? '/app/vault/arc'} className={LINK}>
                  replace the key
                </Link>{' '}
                on the vault page first.
              </p>
            </div>
          )}
        </div>
      ) : unread ? (
        <div className="xl:col-span-6">
          <Button type="button" size="lg" variant="secondary" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="xl:col-span-6">
          <div className="flex flex-wrap items-end gap-3">
            {/* Arc funds the vault at deploy time from the server signer. Stellar does not:
                the vault is funded by sending USDC to its contract id afterwards. */}
            {!onStellar && (
              <div>
                <label htmlFor="vault-fund" className="text-small font-medium">Test USDC to start with</label>
                <Input id="vault-fund" type="number" min="0" step="0.5" value={fund} onChange={(e) => setFund(e.target.value)} className="mt-2 w-full tabular-nums" />
              </div>
            )}
            <Button type="button" size="lg" variant="inverse" onClick={provision} disabled={busy} className="max-w-full whitespace-normal">
              {busy ? 'Setting it up...' : 'Set up a test vault'}
            </Button>
          </div>
          {onStellar && (
            <p className="mt-4 max-w-[68ch] text-small text-foreground/75">
              This one is a test, with test USDC, on Stellar. You sign with your Stellar wallet, and it owns the vault. You put money in afterwards, by sending USDC to the vault's address.
            </p>
          )}
          {!onStellar && (
            <p className="mt-4 max-w-[68ch] text-small text-foreground/75">
              This one is a test, with test USDC. For real money, set up a vault from your own wallet on the{' '}
              <Link to="/app/vault/arc?deploy=1" className={LINK}>
                vault page
              </Link>
              .
            </p>
          )}
        </div>
      )}
      </div>
      {!has && !loading && !unread && (
        <div data-dev>
          <Folds className="mt-8 -mb-3 [&>details:last-child]:border-b-0">
            <Fold size="sm" title="For developers">
              {!onStellar && (
                <p className="mb-8">
                  This deploys on {CHAIN_BY_ID.arc.name} with test USDC: our server key deploys it, pays
                  the gas, funds it and is its operator, and the owner is your signed-in wallet (or, after
                  an email sign-in, the agent's wallet when you hold its key). A hosted wallet cannot own a
                  vault, because it can sign no owner call. To deploy a vault on Arc Mainnet from your
                  own wallet, so the owner key and every owner signature stay yours and the operator is the key you paste, use the
                  Arc vault panel.
                </p>
              )}
            {/* What the same vault already does on Stellar, before anyone sets one up. */}
              <h4 className="font-semibold text-foreground">Vaults already live on Stellar</h4>
              <p className="mb-4 mt-1">Read live each time this page opens.</p>
              <StellarVaultsLive />
            </Fold>
          </Folds>
        </div>
      )}
      {note && <p role="status" className="mt-4 text-small text-foreground/80">{note}</p>}
      {err && <Notice tone="careful" role="alert" className="mt-4">{err}</Notice>}
    </Panel>
  )
}
