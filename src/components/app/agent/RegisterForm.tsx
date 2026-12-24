import { useEffect, useRef, useState } from 'react'
import { apiFetch, readJson, explainError } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { invalidatePlatformAgents } from '../../../lib/platformAgents'
import { Fold, Folds } from '../../site/Fold'
import { Notice } from '../../site/Notice'
import { RailSteps } from '../../site/RailSteps'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import CopyBlock from '../CopyBlock'
import TextLink from '../TextLink'
import { Field } from './Field'
import { BACKEND_UNREACHABLE } from '../../../lib/mcpBase'
import { CATEGORIES, MCP_ADD_CMD, REGISTER_CURL, STEP_META, STEPS, type Step } from './register-constants'
import { logoErrorText, resizeLogoToDataUrl } from './logo-image'
import RegisterSuccess, { type HostedWallet } from './RegisterSuccess'
import IdentityStep from './steps/IdentityStep'
import CapabilitiesStep from './steps/CapabilitiesStep'
import PermissionsStep from './steps/PermissionsStep'
import WalletStep, { type HostedWalletStatus } from './steps/WalletStep'
import ReviewStep from './steps/ReviewStep'

/**
 * Full onboarding: identity details, capabilities, permissions, an Arc testnet wallet,
 * then registration. The wallet is hosted by default when the server can create one:
 * Circle holds its key, nobody is shown a private key, and it is created together with
 * the agent. The other way is a key generated in this browser, shown once and never
 * stored. The on-chain anchor is queued for human approval; everything else happens for
 * real against the platform backend.
 */
export default function RegisterForm({ onClose, onCreated }: { onClose: () => void; onCreated?: (id: string) => void }) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  /** Square logo as a small data: URL (client-side resized to 96px before upload). */
  const [logoUrl, setLogoUrl] = useState<string | null>(null)
  const [logoErr, setLogoErr] = useState<string | null>(null)

  // Resized in the browser (shared with the dashboard's avatar editor, so both agree on
  // the square size, the size bound and the wording of a failure).
  const onLogoPick = (file: File | undefined) => {
    setLogoErr(null)
    if (!file) return
    resizeLogoToDataUrl(file)
      .then(setLogoUrl)
      .catch((err) => setLogoErr(logoErrorText(err)))
  }
  const [category, setCategory] = useState(CATEGORIES[0])
  /** Optional profile-hero accent: 1..6 maps to --cat-1..--cat-6, undefined means default. */
  const [cardStyle, setCardStyle] = useState<number | undefined>(undefined)
  const [caps, setCaps] = useState<string[]>(['Payments'])
  const [dailyCap, setDailyCap] = useState('50')
  const [autoApprove, setAutoApprove] = useState('1')
  const [a2a, setA2a] = useState(true)
  const [a2h, setA2h] = useState(false)

  const [wallet, setWallet] = useState<{ address: string; privateKey: string } | null>(null)
  const [showKey, setShowKey] = useState(false)
  const [copiedKey, setCopiedKey] = useState(false)
  const [keySaved, setKeySaved] = useState(false)
  /** How the agent gets its wallet. Hosted needs no key and is created with the agent; it
   *  becomes the default once the server says it can create one. */
  const [walletMode, setWalletMode] = useState<'hosted' | 'own'>('own')
  const [hostedStatus, setHostedStatus] = useState<HostedWalletStatus | null>(null)
  /** The hosted wallet this registration created, and what became of its starter funding. */
  const [hostedWallet, setHostedWallet] = useState<HostedWallet | null>(null)
  const [hostedNote, setHostedNote] = useState<string | null>(null)
  /** What became of the starter funding for a wallet whose key the owner holds. */
  const [ownFunding, setOwnFunding] = useState<HostedWallet['funded']>(null)
  const [submitPhase, setSubmitPhase] = useState<'agent' | 'wallet' | 'funding'>('agent')
  const [copiedAddr, setCopiedAddr] = useState(false)
  const [fundBusy, setFundBusy] = useState(false)
  const [fundBal, setFundBal] = useState<number | 'unread' | null>(null)
  const [walletBusy, setWalletBusy] = useState(false)
  const [submitBusy, setSubmitBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [anchorBusy, setAnchorBusy] = useState(false)
  const [anchored, setAnchored] = useState<{ onchainTx?: string; onchainExplorer?: string; onchainAgentId?: string } | null>(null)
  const [anchorNote, setAnchorNote] = useState<string | null>(null)
  const [kyaBusy, setKyaBusy] = useState(false)
  const [kya, setKya] = useState<{ verified: boolean; onchainTx?: string; onchainExplorer?: string } | null>(null)
  const [kyaNote, setKyaNote] = useState<string | null>(null)

  // Ask once whether a hosted wallet can be created. When it can, it is the default, so the
  // owner is never shown a private key. A failed read leaves the browser-key flow as it was.
  useEffect(() => {
    let active = true
    apiFetch('/api/agents/circle-wallet/status')
      .then((r) => (r.ok ? readJson<HostedWalletStatus>(r) : null))
      .then((status) => {
        if (!active || !status || typeof status.configured !== 'boolean') return
        setHostedStatus(status)
        if (status.configured) setWalletMode('hosted')
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  /** True when this registration will create a hosted wallet rather than use a browser key. */
  const useHosted = !wallet && walletMode === 'hosted' && Boolean(hostedStatus?.configured)

  // Where the token stands. The form of a step opens under its own stop on the rail, and focus
  // follows it, because the button that was pressed leaves with the step before.
  const [step, setStep] = useState<Step>('identity')
  const stepIdx = STEPS.indexOf(step)
  const paneRef = useRef<HTMLDivElement>(null)
  const firstPane = useRef(true)
  useEffect(() => {
    if (firstPane.current) {
      firstPane.current = false
      return
    }
    paneRef.current?.focus()
  }, [step])

  // Self-serve paths: copy-paste commands for agents, plus quick register by manifest URL.
  const [quickUrl, setQuickUrl] = useState('')
  const [quickBusy, setQuickBusy] = useState(false)
  const [quickNote, setQuickNote] = useState<string | null>(null)
  const [quickDone, setQuickDone] = useState<{ agentId: string; onchain: string; kya: string } | null>(null)

  const toggleCap = (c: string) =>
    setCaps((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))

  /** What blocks leaving this step, if anything. Mirrors the final submit guards. */
  const stepBlocker = (s: Step): string | null => {
    if (s === 'identity') {
      if (!name.trim()) return 'Give the agent a name.'
      if (desc.trim().length < 20)
        return 'Describe what this agent does (at least 20 characters), so it can appear in the marketplace.'
      if (!category) return 'Pick a category.'
    }
    if (s === 'capabilities' && caps.length === 0) return 'Pick at least one capability.'
    if (s === 'wallet' && wallet && !keySaved) return 'Confirm you saved the private key before continuing.'
    return null
  }

  const goNext = () => {
    const blocker = stepBlocker(step)
    if (blocker) {
      setError(blocker)
      return
    }
    setError(null)
    setStep(STEPS[Math.min(stepIdx + 1, STEPS.length - 1)])
  }

  const goBack = () => {
    setError(null)
    setStep(STEPS[Math.max(stepIdx - 1, 0)])
  }

  const createWallet = async () => {
    setWalletBusy(true)
    setError(null)
    try {
      // Generate the keypair IN THE BROWSER. The private key never touches the server.
      const { generatePrivateKey, privateKeyToAccount } = await import('viem/accounts')
      const privateKey = generatePrivateKey()
      const address = privateKeyToAccount(privateKey).address
      // Register only the public address with the backend.
      const res = await apiFetch('/api/wallets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ address }),
        onWaking: () => setError('Our server is waking up...'),
      })
      if (!res.ok) {
        const j = await readJson<{ error?: string }>(res)
        setError(explainError(res.status, j.error))
        return
      }
      setError(null)
      setWallet({ address, privateKey })
    } catch {
      setError(BACKEND_UNREACHABLE)
    } finally {
      setWalletBusy(false)
    }
  }

  const copyAddress = async () => {
    if (!wallet) return
    try {
      await navigator.clipboard.writeText(wallet.address)
      setCopiedAddr(true)
      setTimeout(() => setCopiedAddr(false), 1500)
    } catch { /* clipboard blocked; the address is visible to copy by hand */ }
  }

  // "I funded it": poll the live on-chain balance so the demo never waits on a manual
  // page refresh after using the Circle faucet.
  const checkFunded = async () => {
    if (!wallet) return
    setFundBusy(true)
    try {
      const r = await apiFetch(`/api/wallet-balance?address=${wallet.address}`)
      const d = await readJson<{ balance?: string | null }>(r)
      // A balance that did not come back is not an empty wallet.
      setFundBal(r.ok && d.balance != null ? Number(d.balance) : 'unread')
    } catch {
      setFundBal('unread')
    } finally {
      setFundBusy(false)
    }
  }

  /**
   * Create the hosted wallet for an agent that now exists. The agent is registered whatever
   * happens here, so a failure is a note on the outcome screen, never a failed registration.
   * A slow answer is not read as a failure: the wallet is looked up before saying so.
   */
  const createHostedWallet = async (agentId: string) => {
    type Created = { circleWalletAddress?: string; circleWalletExplorer?: string; funded?: HostedWallet['funded']; error?: string }
    let reason = 'Its wallet could not be created just now. Open Wallet to create it.'
    // True when the server answered the request itself, so a refusal is known to be final.
    let gotAnswer = false
    try {
      const res = await apiFetch('/api/agents/circle-wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId, primary: true }),
        // Circle creates the wallet, then the starter funding is one Arc transfer.
        timeoutMs: 60_000,
      })
      const made = await readJson<Created>(res)
      gotAnswer = res.status < 500
      if (res.ok && made.circleWalletAddress) {
        setHostedWallet({ address: made.circleWalletAddress, explorer: made.circleWalletExplorer, funded: made.funded ?? null })
        return
      }
      if (made.error) reason = explainError(res.status, made.error)
    } catch {
      /* fall through to the lookup below */
    }
    // The answer may have been dropped on the way back while the wallet was still being made.
    // Look for it a few times before saying it was not created.
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 5000))
      try {
        const res = await apiFetch(`/api/agents/circle-wallet?agentId=${encodeURIComponent(agentId)}`, { headers: authHeaders() })
        const found = await readJson<{ circleWalletAddress?: string }>(res)
        if (res.ok && found.circleWalletAddress) {
          setHostedWallet({ address: found.circleWalletAddress, funded: null, fundingUnknown: true })
          return
        }
        // A plain answer that there is none is final: nothing is still on its way.
        if (res.ok && gotAnswer) break
      } catch {
        /* keep looking until the attempts run out */
      }
    }
    setHostedNote(reason)
  }

  /** Starter funding for a wallet whose key the owner holds, once the agent exists. Whatever
   *  comes back is shown on the outcome screen, and the faucet stays available either way. */
  const fundOwnWallet = async (agentId: string) => {
    try {
      const res = await apiFetch('/api/agents/starter-funding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId }),
        timeoutMs: 60_000,
      })
      const sent = await readJson<{ funded?: HostedWallet['funded'] }>(res)
      if (res.ok && sent.funded) setOwnFunding(sent.funded)
    } catch {
      /* nothing is known, so nothing is claimed: the outcome screen keeps the faucet link */
    }
  }

  const submit = async () => {
    if (!name.trim()) { setError('Give the agent a name.'); return }
    if (desc.trim().length < 20) { setError('Describe what this agent does (at least 20 characters), so it can appear in the marketplace.'); return }
    if (wallet && !keySaved) { setError('Confirm you saved the private key before continuing.'); return }
    setSubmitBusy(true)
    setSubmitPhase('agent')
    setError(null)
    try {
      const res = await apiFetch('/api/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          name: name.trim(),
          description: desc.trim(),
          category,
          capabilities: caps,
          logoUrl: logoUrl ?? undefined,
          cardStyle,
          permissions: {
            dailyCapUsd: Number(dailyCap) || 50,
            autoApproveUnderUsd: Number(autoApprove) || 1,
            agentToAgent: a2a,
            agentToHuman: a2h,
          },
          walletAddress: wallet?.address,
        }),
        onWaking: () => setError('Our server is waking up...'),
      })
      const data = await readJson<{ agent?: { id: string }; error?: string }>(res)
      if (res.ok && data.agent) {
        setError(null)
        if (useHosted) {
          setSubmitPhase('wallet')
          await createHostedWallet(data.agent.id)
        } else if (wallet) {
          setSubmitPhase('funding')
          await fundOwnWallet(data.agent.id)
        }
        invalidatePlatformAgents() // a new agent joined the list; refresh every screen that lists agents
        onCreated?.(data.agent.id) // select it on the parent so it shows immediately
        setDone(data.agent.id)
      } else {
        setError(explainError(res.status, data.error))
      }
    } catch {
      setError(BACKEND_UNREACHABLE)
    } finally {
      setSubmitBusy(false)
    }
  }

  // Quick register: the backend fetches a hosted manifest URL and registers from it.
  // Same roster refresh as a wizard registration; failures surface the server's answer.
  const quickRegister = async () => {
    const url = quickUrl.trim()
    if (!url) {
      setQuickNote('Paste the public URL of your agent manifest first.')
      return
    }
    setQuickBusy(true)
    setQuickNote(null)
    setQuickDone(null)
    try {
      const res = await apiFetch('/api/agents/register-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ url }),
        onWaking: () => setQuickNote('Our server is waking up...'),
      })
      const data = await readJson<{
        agentId?: string
        erc8004Status?: { onchain?: string; kya?: string }
        error?: string
      }>(res)
      if (res.status === 201 && data.agentId) {
        setQuickNote(null)
        invalidatePlatformAgents() // a new agent joined the list; refresh every screen that lists agents
        onCreated?.(data.agentId) // select it on the parent so it shows immediately
        setQuickDone({
          agentId: data.agentId,
          onchain: data.erc8004Status?.onchain ?? 'queued',
          kya: data.erc8004Status?.kya ?? 'unverified',
        })
      } else {
        setQuickNote(explainError(res.status, data.error))
      }
    } catch {
      setQuickNote(BACKEND_UNREACHABLE)
    } finally {
      setQuickBusy(false)
    }
  }

  // Deliberate, human-triggered on-chain anchor: broadcasts a real ERC-8004
  // registration on Arc and shows the tx. Env-gated behind ARC_SIGNER_KEY server-side.
  const anchorOnchain = async () => {
    if (!done) return
    setAnchorBusy(true)
    setAnchorNote(null)
    try {
      const res = await apiFetch('/api/agents/anchor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId: done }),
        timeoutMs: 90_000, // an on-chain ERC-8004 register can take a while to confirm
        onWaking: () => setAnchorNote('Our server is waking up...'),
      })
      const data = await readJson<{
        agent?: { onchainTx?: string; onchainExplorer?: string; onchainAgentId?: string }
        result?: { executed?: boolean; reason?: string }
        error?: string
      }>(res)
      if (res.ok && data.result?.executed && data.agent) {
        invalidatePlatformAgents() // on-chain status changed, refresh every screen that lists agents
        setAnchorNote(null)
        setAnchored(data.agent)
      } else if (!res.ok) {
        setAnchorNote(explainError(res.status, data.error))
      } else {
        setAnchorNote(data.result?.reason ?? data.error ?? 'Its public ID could not be written right now. Nothing was changed. Try again later.')
      }
    } catch {
      setAnchorNote('No answer came back in time. Writing a public ID can be slow. Wait a moment, then try again.')
    } finally {
      setAnchorBusy(false)
    }
  }

  // Real KYA: prove the agent controls its wallet by signing a challenge with the
  // key generated in the browser. On success the backend also attests the result on
  // the ERC-8004 ValidationRegistry (if the agent is anchored + a signer key is set).
  const proveKya = async () => {
    if (!done || !wallet) return
    setKyaBusy(true)
    setKyaNote(null)
    try {
      const chRes = await apiFetch('/api/agents/kya/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId: done }),
        onWaking: () => setKyaNote('Our server is waking up...'),
      })
      const ch = await readJson<{ message?: string; error?: string }>(chRes)
      if (!chRes.ok || !ch.message) { setKyaNote(explainError(chRes.status, ch.error) ?? 'The proof could not be started.'); return }
      const { privateKeyToAccount } = await import('viem/accounts')
      const signature = await privateKeyToAccount(wallet.privateKey as `0x${string}`).signMessage({ message: ch.message })
      const vRes = await apiFetch('/api/agents/kya/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId: done, message: ch.message, signature }),
        timeoutMs: 90_000, // verify also attests on the ERC-8004 ValidationRegistry (on-chain)
      })
      const v = await readJson<{ kya?: string; onchain?: { txHash?: string; explorerUrl?: string }; error?: string }>(vRes)
      if (vRes.ok && v.kya === 'verified') {
        setKyaNote(null)
        invalidatePlatformAgents() // KYA flipped to verified; refresh the roster/showcase
        setKya({ verified: true, onchainTx: v.onchain?.txHash, onchainExplorer: v.onchain?.explorerUrl })
      } else {
        setKyaNote(explainError(vRes.status, v.error) ?? 'The proof did not work.')
      }
    } catch {
      setKyaNote('No answer came back in time. Our server may be waking up. Try again in a moment.')
    } finally {
      setKyaBusy(false)
    }
  }

  if (done) {
    return (
      <RegisterSuccess
        name={name}
        wallet={wallet}
        hosted={hostedWallet}
        hostedNote={hostedNote}
        ownFunding={ownFunding}
        kya={kya}
        kyaBusy={kyaBusy}
        kyaNote={kyaNote}
        anchored={anchored}
        anchorBusy={anchorBusy}
        anchorNote={anchorNote}
        anchorOnchain={anchorOnchain}
        proveKya={proveKya}
        onClose={onClose}
      />
    )
  }

  /** What a finished step came to, in one line under its name. */
  const summary: Record<Step, string> = {
    identity: `${name.trim()}, ${category}`,
    capabilities: caps.join(', '),
    permissions: `$${Number(dailyCap) || 50} a day, alone under $${Number(autoApprove) || 1}`,
    wallet: wallet ? `Your own key, ${wallet.address.slice(0, 10)}...` : useHosted ? 'Hosted, created with the agent' : 'No wallet yet',
    review: '',
  }

  const pane = (
    <div ref={paneRef} tabIndex={-1} className="pb-3 pt-3 outline-hidden">
      {step === 'identity' && (
        <IdentityStep
          name={name}
          setName={setName}
          desc={desc}
          setDesc={setDesc}
          category={category}
          setCategory={setCategory}
          logoUrl={logoUrl}
          setLogoUrl={setLogoUrl}
          logoErr={logoErr}
          onLogoPick={onLogoPick}
          cardStyle={cardStyle}
          setCardStyle={setCardStyle}
        />
      )}
      {step === 'capabilities' && <CapabilitiesStep caps={caps} toggleCap={toggleCap} />}
      {step === 'permissions' && (
        <PermissionsStep
          dailyCap={dailyCap}
          setDailyCap={setDailyCap}
          autoApprove={autoApprove}
          setAutoApprove={setAutoApprove}
          a2a={a2a}
          setA2a={setA2a}
          a2h={a2h}
          setA2h={setA2h}
        />
      )}
      {step === 'wallet' && (
        <WalletStep
          mode={walletMode}
          setMode={setWalletMode}
          hosted={hostedStatus}
          wallet={wallet}
          walletBusy={walletBusy}
          createWallet={createWallet}
          copiedAddr={copiedAddr}
          copyAddress={copyAddress}
          showKey={showKey}
          setShowKey={setShowKey}
          copiedKey={copiedKey}
          setCopiedKey={setCopiedKey}
          keySaved={keySaved}
          setKeySaved={setKeySaved}
          fundBusy={fundBusy}
          fundBal={fundBal}
          checkFunded={checkFunded}
        />
      )}
      {step === 'review' && (
        <ReviewStep value={{ name, desc, category, caps, logoUrl, cardStyle, dailyCap, autoApprove, a2a, a2h, wallet, hostedWallet: useHosted }} />
      )}

      {error && (
        <p role="alert" className="mt-5 text-body font-medium text-danger">
          {error}
        </p>
      )}

      {/* The last step carries the one button that really registers. */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {step !== 'review' ? (
          <Button type="button" onClick={goNext}>
            Next: {STEP_META[stepIdx + 1].label}
          </Button>
        ) : (
          <Button type="button" size="lg" onClick={submit} disabled={submitBusy || (!!wallet && !keySaved)}>
            {submitBusy
              ? submitPhase === 'wallet'
                ? 'Creating its wallet...'
                : submitPhase === 'funding'
                  ? 'Sending test USDC...'
                  : 'Creating the agent...'
              : 'Create agent'}
          </Button>
        )}
        {stepIdx > 0 && (
          <Button type="button" variant="ghost" onClick={goBack}>
            Back
          </Button>
        )}
      </div>
    </div>
  )

  return (
    <div className="mt-8">
      <RailSteps
        name="register"
        size="sm"
        steps={STEP_META.map(({ id, label }, i) => ({
          id: `register-${id}`,
          title: label,
          state: i < stepIdx ? 'done' : i === stepIdx ? 'now' : 'next',
          aside:
            i < stepIdx ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={submitBusy}
                aria-label={`Change ${label}`}
                onClick={() => {
                  setError(null)
                  setStep(id)
                }}
              >
                Change
              </Button>
            ) : undefined,
          children: i === stepIdx ? pane : i < stepIdx ? summary[id] : undefined,
        }))}
      />

      {/* Two ways in without the wizard, for an agent or for someone with a manifest. Both are for
          developers, so they share the one line that opens. */}
      <Folds className="mt-4">
        <Fold size="sm" title="For developers" aside={<span className="hidden sm:inline">Register from code</span>} className="[&>div]:max-w-none [&>div]:pr-0">
          <div data-dev>
          <h4 className="text-body font-semibold text-foreground">An agent can register itself from a terminal</h4>
          <div className="mt-3 flex flex-col gap-4">
            <CopyBlock
              title="MCP server"
              subtitle="Add the A-Identity MCP server to any client (Claude Code shown), then call the register_agent tool with a Bearer token on the connection (see auth.md); without one it registers nothing."
              text={MCP_ADD_CMD}
            />
            <CopyBlock
              title="Self-register over REST"
              subtitle="Agents register themselves with one manifest-shaped POST (verified session cookie or bearer required)."
              text={REGISTER_CURL}
            />
          </div>
          <h4 className="mb-3 mt-8 text-body font-semibold text-foreground">Or register from a file you already publish</h4>
          <Field
            id="agent-manifest"
            label="The URL of your agent manifest"
            hint="We read it and register from it, without the steps above. It must be a URL that serves the raw JSON itself, not an explorer or listing page that shows it."
          >
            <div className="flex flex-col gap-3 sm:flex-row">
              <Input id="agent-manifest" type="url" placeholder="https://your-agent.example.com/.well-known/agent-manifest.json" value={quickUrl} onChange={(e) => setQuickUrl(e.target.value)} />
              <Button type="button" variant="secondary" onClick={quickRegister} disabled={quickBusy} className="shrink-0 sm:min-h-[52px]">
                {quickBusy ? 'Registering...' : 'Register from this URL'}
              </Button>
            </div>
          </Field>
          <div aria-live="polite">
            {quickNote && <p className="mt-3 text-body font-medium text-warn">{quickNote}</p>}
            {quickDone && (
              <Notice tone="good" title="Registered from your manifest." className="mt-4">
                <span className="block break-all font-mono text-small">{quickDone.agentId}</span>
                On-chain: {quickDone.onchain}. KYA: {quickDone.kya}. It is selected in your roster above.
                <TextLink to={`/app/marketplace/${quickDone.agentId}`} className="flex w-fit">
                  View its profile
                </TextLink>
              </Notice>
            )}
          </div>

          {/* The fields the registrar reads from the hosted JSON, exactly as the backend does. */}
          <h4 className="mt-7 text-body font-semibold text-foreground">Manifest fields</h4>
          <p className="mt-1 text-small">Top-level fields of your hosted JSON. Only name is required; everything else is optional.</p>
          <dl className="mt-3 border-t border-border text-small">
            {(
              [
                ['name', 'Required. The agent\'s display name.'],
                ['description', 'What the agent does. Verified agents with a description appear in the marketplace.'],
                ['category', 'Free-form category string. Defaults to Other.'],
                ['capabilities', 'Array of strings. Without services, each capability becomes a hireable service.'],
                ['services', 'Array of { name, priceUsd, unit } the agent sells.'],
                ['endpoint', 'Public URL where the agent can be called. Agents with one are listed as online.'],
                ['walletAddress', 'The wallet the agent pays and gets paid with: 0x and 40 hex characters, or the registration is refused.'],
                ['cardStyle', 'Whole number 1 to 6. Themes the agent\'s public profile hero.'],
                ['ci', 'true marks a canary or monitoring agent; its activity is excluded from traction headlines.'],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="grid gap-x-6 border-b border-border py-2.5 sm:grid-cols-[160px_minmax(0,1fr)]">
                <dt className="font-mono text-foreground">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          </div>
        </Fold>
      </Folds>
    </div>
  )
}
