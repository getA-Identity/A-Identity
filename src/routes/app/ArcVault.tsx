/**
 * /app/vault/arc: the live state of any AgentSpendPolicy vault on Arc and its recent events, read
 * straight from the chain, and, for its owner, the controls to run it. Also where a vault the owner holds is
 * deployed in the first place, from the owner's own wallet.
 *
 * Public on purpose, like /app/vault/stellar: a vault's limits are on a public chain already,
 * and a claim about a budget an agent cannot exceed should be checkable by someone who does not
 * trust us, without an account and without a wallet. The page sits in the console shell but
 * outside the sign-in gate, and nothing on it needs a session: reads go to the registry's Arc
 * RPCs directly, and every write is built here, simulated as the owner and signed in the owner's
 * own wallet. A-Identity holds no key and signs nothing on this page.
 *
 * Unlike the Stellar page, controls exist for Arc MAINNET vaults, on purpose: an owner-held vault
 * on Arc Mainnet is what this page is for. They are labelled real money, they open only for a
 * vault whose code is the build this page deploys, and the launch-day vault is view only and
 * labelled as deployed by A-Identity and retired since 2026-11-11. A vault whose owner is an address
 * A-Identity retired as compromised (someone else holds its key) gets no controls and no fund form,
 * and one whose agent key is such an address tells its owner how to cut that key out.
 *
 * Whichever view holds an owner's vault asks the server to count it on /proof/arc (useVaultCount):
 * no wallet, best effort, and no control on the page waits for it.
 *
 * The payments waiting for an owner are here too (OwnerApprovals), and a hand-off's approval link opens
 * one of them: flows exist on Arc Mainnet only, so the section does too.
 *
 * Deep link: ?network=<CAIP-2 or registry id>&contract=<0x...>[&flow=<id>], or ?deploy=1 for the setup. A
 * network that is not an Arc chain in the registry is refused by name, and a contract with no
 * network is asked about: the network is never guessed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getAddress, isAddress } from 'viem'
import AppPage from '../../components/app/AppPage'
import { Notice } from '../../components/site/Notice'
import { Button } from '../../components/ui/button'
import DeployFlow from '../../components/app/arc/DeployFlow'
import FundForm from '../../components/app/arc/FundForm'
import OwnerApprovals from '../../components/app/arc/OwnerApprovals'
import OwnerControls from '../../components/app/arc/OwnerControls'
import OwnerMatch from '../../components/app/arc/OwnerMatch'
import TxReceipt from '../../components/app/arc/TxReceipt'
import VaultEvents from '../../components/app/arc/VaultEvents'
import VaultBoundary from '../../components/app/arc/VaultBoundary'
import VaultCountNotice from '../../components/app/arc/VaultCountNotice'
import VaultPicker from '../../components/app/arc/VaultPicker'
import VaultStatus from '../../components/app/arc/VaultStatus'
import WalletBar from '../../components/app/arc/WalletBar'
import { useArcSetup } from '../../components/app/arc/useArcSetup'
import { useArcWallet, type ArcWalletState } from '../../components/app/arc/useArcWallet'
import { useVaultCount } from '../../components/app/arc/useVaultCount'
import { Chip, Mono } from '../../components/app/stellar/bits'
import { BLOCK, BLOCK_ABOUT, BLOCK_TITLE, LINK, NOTE, SAY, TICK, TICK_BOX } from '../../components/app/stellar/look'
import { Problem, ReadingSoon, VaultHead } from '../../components/app/stellar/PagePieces'
import { track } from '../../lib/analytics'
import type { Chain } from '../../lib/chains'
import { listKnownVaults, seededKnownVaults, type KnownVaults } from '../../lib/arc/known-vaults'
import { autoLandVault, FUND_RISK, isOurKey, isOurVault, isRetiredKey, NAMES_OUR_KEY, NAMES_RETIRED_KEY, NOT_MY_VAULT } from '../../lib/arc/ours'
import { clearTx, loadDeploys, loadTx, rememberDeploy, saveTx, type TxRecord } from '../../lib/arc/pending'
import { countableDeploy, deployHashFor, endDateOf, listingOf, listReads, vaultPageStage, vaultThisBrowserHolds, type Listing } from '../../lib/arc/vault-count'
import { fundingUnresolved, predictedVault, setupAlert, setupFundEndedOn, setupFundInDoubtOn, setupTxOn, withRecord } from '../../lib/arc/tx-rules'
import {
  ARC_CHAINS,
  ARC_MAINNET,
  arcChainFor,
  localTime,
  networkName,
  networkWord,
  readFailureNext,
  readFailureTitle,
  readTriesAgain,
  readVault,
  type ReadFailure,
  type VaultSnapshot,
} from '../../lib/arc/vault-read'
import { deployFormRefused, sameAddress } from '../../lib/arc/vault-rules'
import type { TxAction } from '../../lib/arc/vault-write'

/** How soon a read from before a settled write's block is tried again: a host catches up in seconds. */
const BEHIND_MS = 3_000
/**
 * How often a read no host answered is tried again, a read whose every request was stopped before an
 * answer reached the page included: a lost connection ends there too. No answer is not a verdict, so
 * nobody has to press Refresh.
 */
const UNANSWERED_RETRY_MS = 10_000

type ReadState = {
  /** The vault this state is about, so a late answer for another vault is dropped. */
  key: string
  loading: boolean
  data: VaultSnapshot | null
  failure: ReadFailure | null
  /** The last successful read, kept only to say WHEN it was; its numbers are never shown. */
  lastGood: { block: bigint; readAt: string } | null
}

const EMPTY: ReadState = { key: '', loading: false, data: null, failure: null, lastGood: null }

export default function ArcVault() {
  const [params, setParams] = useSearchParams()
  const networkParam = params.get('network')
  const contractParam = params.get('contract')?.trim() || null
  const flowParam = params.get('flow')?.trim() || null
  const deployMode = params.get('deploy') === '1'
  const chain = arcChainFor(networkParam)
  const network = chain?.caip2 ?? null
  const contract = contractParam && isAddress(contractParam, { strict: false }) ? getAddress(contractParam) : null
  const key = network && contract ? `${network}:${contract.toLowerCase()}` : ''
  const target: Chain = chain ?? ARC_MAINNET

  const wallet = useArcWallet()
  const store = useArcSetup()
  const setup = store.setup
  // Mainnet is the form's default and it is real money, so a typo in a deploy link opens no form.
  const deployRefused = deployMode && deployFormRefused(networkParam, Boolean(chain), Boolean(setup && arcChainFor(setup.network)))
  // What the build knows, from the first render; the backend's rows join it when it answers.
  const [known, setKnown] = useState<KnownVaults | null>(seededKnownVaults)
  // Set once someone starts on an address of their own: nothing moves the page for them after that.
  const typing = useRef(false)
  // A stranger's yes to funding this vault from this account. See the Fund section.
  const [fundAck, setFundAck] = useState<string | null>(null)
  const [read, setRead] = useState<ReadState>(EMPTY)
  const [tx, setTx] = useState<(TxRecord & { key: string }) | null>(null)
  // Bumped when a write from this page reaches its end, so the activity list reads it too.
  const [eventsRound, setEventsRound] = useState(0)
  // The setup's ended funding whose receipt was dismissed here, by hash. Only one nothing can still come of.
  const [dismissedFund, setDismissedFund] = useState<string | null>(null)
  // An owner's approval on its way: the controls wait for it as they wait for any other transaction.
  const [handoffHeld, setHandoffHeld] = useState(false)
  const latestKey = useRef(key)
  latestKey.current = key

  // One newest read of the list, the first included: a slow older one never overwrites a newer answer.
  const reads = useMemo(() => listReads<KnownVaults>(setKnown), [])
  const readList = useCallback(() => {
    const answered = reads.begin()
    void listKnownVaults(undefined, answered).then(answered)
  }, [reads])

  useEffect(() => {
    readList()
    return () => reads.stop()
  }, [reads, readList])

  // From the notice's Try again and Look again: it goes back to Checking at once, so the click visibly did something.
  const readListAgain = useCallback(() => {
    if (reads.out()) return
    setKnown((k) => k && { ...k, partial: null, loading: true, ownerHeldRead: false })
    readList()
  }, [reads, readList])

  // Kept by vault the moment a deploy settles: an owner can forget the setup and carry on from the
  // vault's page, as the setup itself offers, and the hash is what asks for this vault to be counted.
  useEffect(() => {
    if (!setup?.vault) return
    const hash = countableDeploy(arcChainFor(setup.network)?.testnet !== false, setup)
    if (hash) rememberDeploy({ network: setup.network, vault: setup.vault, hash })
  }, [setup])

  const pick = useCallback(
    (net: string, c: string, replace?: boolean) => setParams({ network: net, contract: c }, { replace: Boolean(replace) }),
    [setParams],
  )
  const openDeploy = useCallback((net: string) => setParams({ network: net, deploy: '1' }), [setParams])
  const closeDeploy = useCallback(() => setParams(network ? { network } : {}), [setParams, network])

  // With no vault in the link, open one so the page lands on live values: the one this browser
  // deployed, else the connected account's own, else the ledger's launch-day vault (labelled as
  // deployed by A-Identity and retired), on the network the link named. Never a stranger's, and never
  // once someone has started typing an address of their own.
  const refused = Boolean(networkParam && !chain) || Boolean(contractParam && !contract)
  useEffect(() => {
    if (deployMode || contractParam || refused || !known || typing.current) return
    const held = vaultThisBrowserHolds(setup, loadDeploys(), network ?? ARC_MAINNET.caip2)
    if (held) {
      pick(network ?? ARC_MAINNET.caip2, held, true)
      return
    }
    const first = autoLandVault(known.vaults, network ?? ARC_MAINNET.caip2, wallet.account)
    if (first) pick(first.network, first.address, true)
  }, [deployMode, contractParam, refused, known, network, pick, wallet.account, setup])

  const load = useCallback(async () => {
    if (!chain || !contract) return
    const k = `${chain.caip2}:${contract.toLowerCase()}`
    setRead((prev) => (prev.key === k ? { ...prev, loading: true } : { ...EMPTY, key: k, loading: true }))
    const r = await readVault(chain, contract)
    if (latestKey.current !== k) return
    track('arc_vault_read', { network: networkWord(chain), outcome: r.ok ? 'ok' : r.failure.kind })
    setRead((prev) => {
      if (prev.key !== k) return prev
      if (r.ok) return { key: k, loading: false, data: r.data, failure: null, lastGood: { block: r.data.block, readAt: r.data.readAt } }
      // A failed read hides the numbers: showing the previous ones would present them as
      // current. Only the time of the last good read is kept, labelled as stale.
      return { ...prev, loading: false, data: null, failure: r.failure }
    })
  }, [chain, contract])

  useEffect(() => {
    void load()
  }, [load])

  // The latest transaction this browser sent for the vault, so a reload keeps its receipt.
  useEffect(() => {
    if (!network || !contract) {
      setTx(null)
      return
    }
    const r = loadTx(network, contract)
    setTx(r ? { ...r, key } : null)
  }, [network, contract, key])

  const onSubmitted = useCallback(
    (r: TxRecord) => {
      saveTx(r)
      setTx({ ...r, key })
    },
    [key],
  )
  const onTxUpdate = useCallback(
    (r: TxRecord) => {
      saveTx(r)
      setTx({ ...r, key })
    },
    [key],
  )

  const onHandoffLanded = useCallback(() => {
    void load()
    setEventsRound((n) => n + 1)
  }, [load])

  const v = read.key === key ? read.data : null
  const listedRow = v ? known?.vaults.find((r) => r.network === v.network && sameAddress(r.address, v.address)) : undefined
  const isOwner = Boolean(v && wallet.account && sameAddress(wallet.account, v.owner))
  const fundAcked = fundAck === `${key}:${wallet.account ?? ''}`
  const shownTx = tx && tx.key === key ? tx : null
  // From the ledger as generated into this build, so the labels hold with the backend asleep.
  const ours = Boolean(v && isOurVault(v.network, v.address, known?.vaults))
  const ownerIsOurKey = Boolean(v && isOurKey(v.network, v.owner, known?.ourKeys))
  // An owner A-Identity retired as compromised: someone else holds that key, so no control, no approval and no fund form.
  const ownerIsRetired = Boolean(v && isRetiredKey(v.owner))
  // The setup this browser holds, whatever this page is showing: a deploy the wallet was asked for
  // with no hash back, a deploy with no receipt yet, or a vault whose expiry has not been seen to
  // land. The last is hidden only when the vault on screen IS that vault and reads an expiry.
  const alert = setupAlert(setup, v)
  const setupAt = setup ? predictedVault(setup) : null
  // A transaction the setup has on its way holds this page as one from this page does.
  const setupTx = setupTxOn(setup, network, contract)
  // A setup funding that stopped being pending keeps its note on screen, and one that can still land
  // holds this page's Fund form behind the setup's own "I checked" card.
  const setupFundEnded = setupFundEndedOn(setup, network, contract, v)
  const setupFundInDoubt = setupFundInDoubtOn(setup, network, contract, v)
  // The receipt can come from a host ahead of the one read: until the read reaches the write's own
  // block, its values are from before the write and must not read as the vault's state now.
  const landedBlock = shownTx && shownTx.outcome !== 'pending' ? shownTx.block : undefined
  const readBehind = Boolean(v && landedBlock !== undefined && v.block < landedBlock)
  const held = shownTx?.outcome === 'pending' || setupTx !== null || readBehind || handoffHeld
  const inFlight: TxAction | null = shownTx && (shownTx.outcome === 'pending' || readBehind) ? shownTx.action : (setupTx?.record.action ?? null)
  const failedKind = read.key === key ? read.failure?.kind : undefined
  // The hash this browser holds for the vault on screen, if it saw the deploy. Null is common, and says nothing about the vault.
  const deployHash = useMemo(() => (chain && contract ? deployHashFor(chain.testnet, chain.caip2, contract, setup, loadDeploys()) : null), [chain, contract, setup])
  // A vault of an owner: this browser deployed it, or the connected wallet owns this page's build. Ours never counts, and neither does a retired owner's.
  const ownersVault = Boolean(v && !ours && !ownerIsOurKey && !ownerIsRetired && (deployHash !== null || (isOwner && v.knownBuild)))

  useEffect(() => {
    if (!readBehind) return
    const t = setInterval(() => void load(), BEHIND_MS)
    return () => clearInterval(t)
  }, [readBehind, load])

  useEffect(() => {
    if (!readTriesAgain(failedKind)) return
    const t = setInterval(() => {
      if (!document.hidden) void load()
    }, UNANSWERED_RETRY_MS)
    return () => clearInterval(t)
  }, [failedKind, load])

  // A read no node answered, made before a wallet held an account here (the first read of a page
  // load is): read again as soon as one does, so the page reads through it at once instead of saying
  // to connect a wallet that is connected. The wallet hook registers it first, in the same commit.
  const blockedWithoutWallet = failedKind === 'blocked' && read.failure?.wallet === 'none'
  useEffect(() => {
    if (blockedWithoutWallet && wallet.account) void load()
  }, [blockedWithoutWallet, wallet.account, load])

  return (
    <AppPage
      title="Arc vault"
      description="Read any spending vault on Arc live, with no wallet and no account. Or deploy one you own: A-Identity holds no key and signs nothing on this page."
    >
      <div className="space-y-6 sm:space-y-8">
        <WalletBar wallet={wallet} target={deployMode && setup ? (arcChainFor(setup.network) ?? target) : target} lead={deployMode} />

        {setup && alert && !deployMode && (
          <Notice
            tone={alert === 'unbounded' ? 'stop' : 'careful'}
            role="alert"
            action={
              <div className="space-y-3">
                <Button variant="inverse" onClick={() => openDeploy(setup.network)}>
                  Finish the setup
                </Button>
                {/* The deploy is asked about here too, so leaving the setup view never stops its receipt being read. */}
                {alert === 'deploying' && setup.deploy && (
                  <TxReceipt record={setup.deploy} onUpdate={(r) => store.patch(setup.startedAt, (s) => withRecord(s, 'deploy', r))} />
                )}
              </div>
            }
          >
            {alert === 'unbounded' ? (
              <>
                <span className="font-semibold">This browser has not seen an end date set for the agent key of the vault you deployed.</span>{' '}
                <span className="break-all font-mono text-[15px]">{setupAt}</span>. Until one is set, its agent key has no time bound.
              </>
            ) : alert === 'untracked' ? (
              <>
                <span className="font-semibold">A vault deploy from this browser is no longer tracked, and no receipt was seen.</span> If it
                still lands, it creates a vault
                {setupAt ? (
                  <>
                    {' '}
                    at <Mono>{setupAt}</Mono>
                  </>
                ) : null}{' '}
                whose agent key has no time bound until one is set.
              </>
            ) : alert === 'deploying' ? (
              <>
                <span className="font-semibold">A vault deploy from this browser has no receipt yet.</span> Once it lands, the vault
                {setupAt ? (
                  <>
                    {' '}
                    (expected at <Mono>{setupAt}</Mono>)
                  </>
                ) : null}{' '}
                exists with an agent key that has no time bound until the setup sets one.
              </>
            ) : (
              <>
                <span className="font-semibold">Your wallet was asked to create a vault from this browser, and this page has not heard back.</span>{' '}
                If it sent the deploy, the vault appears at <Mono>{setupAt ?? 'the address your next transaction creates'}</Mono> with an agent key
                that has no time bound until the setup sets one.
              </>
            )}
          </Notice>
        )}

        {deployRefused ? (
          <DeployLinkRefused networkParam={networkParam ?? ''} />
        ) : deployMode ? (
          <VaultBoundary what="The setup">
            <DeployFlow
              chain={target}
              onChainChange={(caip2) => setParams({ network: caip2, deploy: '1' }, { replace: true })}
              wallet={wallet}
              store={store}
              listing={setup?.vault ? listingOf(known, setup.network, setup.vault) : 'reading'}
              onReadListAgain={readListAgain}
              onOpenVault={(net, addr) => pick(net, addr)}
              onClose={closeDeploy}
            />
          </VaultBoundary>
        ) : (
          <VaultPicker known={known} network={network} contract={contract} mustChoose={refused || Boolean(contract && !network) || (!contract && known !== null && !known.loading)} onPick={pick} onDeploy={openDeploy} onTyping={() => (typing.current = true)} />
        )}

        {networkParam && !chain && !deployRefused && (
          <Problem
            title={`"${networkParam}" is not an Arc network we know.`}
            next={`Pick ${ARC_CHAINS.map(networkName).join(' or ')} in the box above. The network is never guessed: the same address means different things on each.`}
          />
        )}
        {contractParam && !contract && (
          <Problem title="That is not a vault address." next="A vault address is 0x followed by 40 hexadecimal characters. Paste it in the box above." />
        )}
        {contract && !networkParam && !deployMode && (
          <Problem
            title="The link names a vault but no network."
            next="Pick Arc Mainnet or Arc testnet above and press Read live. The network is never guessed: the same address means different things on each."
          />
        )}

        {!deployMode && chain && contract && (
          <VaultBoundary key={key} what="This vault">
          <section aria-label="Vault" className="space-y-5">
            <VaultHead
              title={`Vault on ${networkName(chain)}`}
              tags={
                <>
                  {chain.testnet ? <Chip tone="muted">Test USDC: rehearsal</Chip> : <Chip tone="warn">Real USDC</Chip>}
                  {ours && <Chip tone="warn">Launch-day vault, retired</Chip>}
                </>
              }
              busy={read.loading ? 'Reading the chain...' : null}
              onRefresh={() => void load()}
            />

            {/* Above the values and outside anything the refetch replaces, so the hash stays on
                screen while the vault's new state loads under it. */}
            {shownTx && (
              <div className="space-y-2">
                <TxReceipt
                  record={shownTx}
                  onUpdate={onTxUpdate}
                  onSettled={() => {
                    void load()
                    setEventsRound((n) => n + 1)
                  }}
                />
                {readBehind && v && landedBlock !== undefined && (
                  <p role="status" className={NOTE.careful}>
                    This landed in block {landedBlock.toLocaleString('en-US')}, and the values below are still from block {v.block.toLocaleString('en-US')}, just before it.
                    They may not show it yet. The vault is being read again every {BEHIND_MS / 1000} seconds, and the controls wait until then.
                  </p>
                )}
                {shownTx.outcome !== 'pending' && (
                  <button
                    type="button"
                    onClick={() => {
                      clearTx(chain.caip2, contract)
                      setTx(null)
                    }}
                    className={`${LINK} min-h-11 text-[15px]`}
                  >
                    Dismiss this receipt
                  </button>
                )}
              </div>
            )}

            {setupTx && setup && (
              <TxReceipt
                record={setupTx.record}
                onUpdate={(r) => store.patch(setup.startedAt, (s) => withRecord(s, setupTx.field, r))}
                onSettled={() => {
                  void load()
                  setEventsRound((n) => n + 1)
                }}
              />
            )}

            {setupFundEnded && setup && setupFundEnded.hash !== dismissedFund && (
              <div className="space-y-2">
                <TxReceipt record={setupFundEnded} onUpdate={(r) => store.patch(setup.startedAt, (s) => withRecord(s, 'fundTx', r))} />
                {!fundingUnresolved(setupFundEnded) && (
                  <button
                    type="button"
                    onClick={() => setDismissedFund(setupFundEnded.hash)}
                    className={`${LINK} min-h-11 text-[15px]`}
                  >
                    Dismiss this receipt
                  </button>
                )}
              </div>
            )}

            {read.failure && read.key === key && (
              <Problem
                title={
                  <>
                    Read failed at {localTime(read.failure.at)}: {readFailureTitle(read.failure)}.
                  </>
                }
                next={readFailureNext(read.failure, 'press Refresh, or wait: this page tries again by itself')}
              >
                <p>This page only failed to look. Reading a vault moves nothing, so what is in it is not affected.</p>
                {read.lastGood && (
                  <p className="mt-2">
                    The last good read was at block {read.lastGood.block.toLocaleString('en-US')}, {localTime(read.lastGood.readAt)}. Its numbers
                    are not shown because they may no longer be true.
                  </p>
                )}
                <p className="mt-2 break-words text-[15px]">What the network answered: {read.failure.reason}.</p>
              </Problem>
            )}

            {!v && read.loading && !read.failure && <ReadingSoon />}

            {v && (
              <VaultStatus
                v={v}
                chain={chain}
                ours={ours}
                ownerIsOurKey={ownerIsOurKey}
                operatorIsOurKey={isOurKey(v.network, v.operator, known?.ourKeys)}
                ownerKind={listedRow?.ownerKind}
                refreshing={read.loading}
              >
                {v && !chain.testnet && ((!ours && !ownerIsOurKey && !ownerIsRetired) || flowParam) && (
                  <OwnerApprovals
                    key={`${key}:${flowParam ?? ''}`}
                    chain={chain}
                    vault={v}
                    wallet={wallet}
                    canAct={!ours && !ownerIsOurKey && !ownerIsRetired && v.knownBuild && v.usdcMatches}
                    oursKey={ours || ownerIsOurKey || isOurKey(v.network, v.operator, known?.ourKeys)}
                    whyNot={
                      ownerIsRetired
                        ? `${NAMES_RETIRED_KEY} This page offers no approval for it, whoever is connected.`
                        : ours || ownerIsOurKey
                          ? 'This vault is ours, so this page offers no approval for it, whoever is connected.'
                          : !v.knownBuild || !v.usdcMatches
                            ? "This vault's code is not the build this page deploys, or it holds another token, so this page builds no calls for it."
                            : undefined
                    }
                    flowParam={flowParam}
                    held={shownTx?.outcome === 'pending' || setupTx !== null || readBehind}
                    onHoldChange={setHandoffHeld}
                    onLanded={onHandoffLanded}
                  />
                )}
                {v && chain.testnet && flowParam && (
                  <Problem title="This link names a payment on a test network." next="Payments that wait for an owner exist on Arc Mainnet only. Nothing on this page comes from this link." />
                )}

                <section aria-label="Owner" className={BLOCK}>
                  <h3 className={BLOCK_TITLE}>Owner</h3>
                  <div className="mt-4 space-y-5">
                    <OwnerSection
                      v={v}
                      chain={chain}
                      wallet={wallet}
                      ours={ours}
                      ownerIsOurKey={ownerIsOurKey}
                      ownerIsRetired={ownerIsRetired}
                      pending={held}
                      inFlight={inFlight}
                      onSubmitted={onSubmitted}
                    />
                    {ownersVault && <VaultCountLine chain={chain} expiry={v.sessionKeyExpiry} expired={v.expired} hash={deployHash} listing={listingOf(known, chain.caip2, v.address)} onReadListAgain={readListAgain} />}
                  </div>
                </section>

                {v && !ours && !ownerIsOurKey && !ownerIsRetired && v.knownBuild && v.usdcMatches && (
                  <section aria-label="Fund" className={BLOCK}>
                    <h3 className={BLOCK_TITLE}>Fund this vault</h3>
                    <p className={BLOCK_ABOUT}>{FUND_RISK} Send only after its session key has an expiry.</p>
                    <div className="mt-5">
                      {setupFundInDoubt && setup ? (
                        <div className="space-y-4 text-[16px] leading-relaxed">
                          <p role="alert">
                            {setup.fundIntent
                              ? 'Your wallet was asked to put USDC in this vault during its setup, and this page never heard back, so it may already be on its way.'
                              : "This vault's setup sent USDC, and this page no longer knows what happened to it, so it may still land. Check your wallet's activity."}{' '}
                            Nothing is offered here until the setup has that sorted out.
                          </p>
                          <Button variant="inverse" onClick={() => openDeploy(setup.network)}>
                            Finish the setup
                          </Button>
                        </div>
                      ) : !wallet.account || !wallet.wallet ? (
                        <p className={SAY}>Connect an EVM wallet above to send USDC into it.</p>
                      ) : wallet.chainId !== chain.chainId ? (
                        <p className={SAY}>Your wallet is on another chain. Switch it to {networkName(chain)} in the strip above.</p>
                      ) : v.sessionKeyExpiry === 0n ? (
                        <p className="text-[16px] font-medium text-danger">
                          Not offered: this vault's agent key has no time bound. Its owner should set an expiry first.
                        </p>
                      ) : (
                        <>
                          {!isOwner && (
                            <label className={`${NOTE.careful} ${TICK} mb-5`}>
                              <input
                                type="checkbox"
                                className={TICK_BOX}
                                checked={fundAcked}
                                onChange={(e) => setFundAck(e.target.checked ? `${key}:${wallet.account ?? ''}` : null)}
                              />
                              <span>
                                Your connected account is not this vault's owner, so you would have no way to take USDC back out. {NOT_MY_VAULT}
                              </span>
                            </label>
                          )}
                          {(isOwner || fundAcked) && (
                            <FundForm
                              chain={chain}
                              vault={v}
                              provider={wallet.wallet.provider}
                              account={wallet.account}
                              onSubmitted={onSubmitted}
                              held={held}
                            />
                          )}
                        </>
                      )}
                    </div>
                  </section>
                )}
              </VaultStatus>
            )}

            {v && <VaultEvents key={key} chain={chain} vault={v.address} decimals={v.decimals} refreshKey={eventsRound} />}
          </section>
          </VaultBoundary>
        )}
      </div>
    </AppPage>
  )
}

/**
 * A deploy link whose network is not one we know. Refused by name, with no form under it: which
 * network to deploy on decides whether real money moves, so it is asked, never defaulted.
 */
function DeployLinkRefused({ networkParam }: { networkParam: string }) {
  return (
    <section aria-label="Choose a network" role="alert" className="rounded-[24px] bg-danger/10 p-5 text-[16px] leading-relaxed sm:p-7">
      <div className="text-[19px] font-semibold tracking-[-0.018em]">"{networkParam}" is not an Arc network we know, so this page shows no deploy form for it.</div>
      <p className="mt-2 max-w-[70ch] text-foreground/80">
        The network is never guessed. Arc Mainnet uses real USDC and Arc testnet uses free test USDC, so you choose. Nothing has been sent.
      </p>
      <ul className="mt-3">
        {ARC_CHAINS.map((c) => (
          <li key={c.caip2}>
            <Link to={{ search: `?network=${encodeURIComponent(c.caip2)}&deploy=1` }} className={`${LINK} inline-flex min-h-11 items-center`}>
              {c.testnet ? 'Practice on Arc testnet (free test USDC)' : 'Deploy on Arc Mainnet (real USDC)'}
            </Link>
          </li>
        ))}
        <li>
          <Link to={{ search: '' }} className={`${LINK} inline-flex min-h-11 items-center`}>
            Back to the vault list
          </Link>
        </li>
      </ul>
    </section>
  )
}

/** Whether this vault counts on /proof/arc, asked for and said here too: an owner may never go back to the setup. Inside the owner box, and nothing in it depends on the answer. */
function VaultCountLine({ chain, expiry, expired, hash, listing, onReadListAgain }: { chain: Chain; expiry: bigint; expired: boolean; hash: string | null; listing: Listing; onReadListAgain: () => void }) {
  const { count, retry } = useVaultCount({ hash, stage: vaultPageStage(hash, expiry), listing, onReadListAgain })
  return <VaultCountNotice testnet={chain.testnet} networkName={networkName(chain)} count={count} onRetry={retry} endDate={endDateOf(expiry, expired)} />
}

/**
 * Who owns it, then, only if every condition holds, the controls. Each condition that fails
 * says which one and what to do; none of them disables a button that is still drawn.
 */
function OwnerSection({
  v,
  chain,
  wallet,
  ours,
  ownerIsOurKey,
  ownerIsRetired,
  pending,
  inFlight,
  onSubmitted,
}: {
  v: VaultSnapshot
  chain: Chain
  wallet: ArcWalletState
  ours: boolean
  ownerIsOurKey: boolean
  ownerIsRetired: boolean
  pending: boolean
  inFlight: TxAction | null
  onSubmitted: (r: TxRecord) => void
}) {
  const ownerLine = <OwnerMatch vault={v} account={wallet.account} ownerIsOurKey={ownerIsOurKey} ownerIsRetired={ownerIsRetired} />

  // First, before ours: the launch-day vault's owner is retired too, and it is not ours any more.
  if (ownerIsRetired)
    return (
      <>
        {ownerLine}
        <p className={SAY}>{`${NAMES_RETIRED_KEY} This page offers no controls for it, whoever is connected.`}</p>
      </>
    )
  if (ours || ownerIsOurKey)
    return (
      <>
        {ownerLine}
        <p className={SAY}>
          {ours ? 'This is our own vault, so this page offers no controls for it, whoever is connected.' : `${NAMES_OUR_KEY} This page offers no controls for it, whoever is connected.`}
        </p>
      </>
    )
  if (!v.knownBuild)
    return (
      <>
        {ownerLine}
        <p className={SAY}>
          This vault's code is not the build this page deploys, so the page builds no owner calls for it, whoever is connected.
        </p>
      </>
    )
  if (!v.usdcMatches)
    return (
      <>
        {ownerLine}
        <p className={SAY}>This vault holds a token that is not the registry's USDC, so the page builds no calls for it.</p>
      </>
    )
  if (!wallet.account || !wallet.wallet || !sameAddress(wallet.account, v.owner)) return ownerLine
  if (wallet.chainId === null)
    return (
      <>
        {ownerLine}
        <p className={SAY}>Your wallet has not said which chain it is on. Press the refresh icon in the wallet strip, or reconnect.</p>
      </>
    )
  if (wallet.chainId !== chain.chainId)
    return (
      <>
        {ownerLine}
        <div className="flex flex-wrap items-center gap-4 text-[16px] text-foreground/80">
          Your wallet is on chain {wallet.chainId}; this vault is on {networkName(chain)} (chain {chain.chainId}).
          <Button onClick={() => void wallet.switchTo(chain)} disabled={wallet.busy}>
            Switch to {networkName(chain)}
          </Button>
        </div>
      </>
    )
  return (
    <>
      {ownerLine}
      <OwnerControls
        key={`${v.network}:${v.address}`}
        chain={chain}
        vault={v}
        provider={wallet.wallet.provider}
        onSubmitted={onSubmitted}
        held={pending}
        inFlight={inFlight}
      />
    </>
  )
}
