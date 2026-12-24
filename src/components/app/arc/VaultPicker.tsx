/**
 * Which Arc vault to read: the ones we can list (ours from the provenance ledger, and the
 * owner-held vaults Milestone 1 counts), and a box that reads ANY AgentSpendPolicy vault by its
 * address on the network picked next to it.
 *
 * No address is typed into the frontend: the rows come from the generated src/lib/arc-ledger.ts,
 * GET /api/proof/arc and GET /api/arc/season. The launch-day vault always carries its label, "deployed by
 * A-Identity, retired on 2026-11-11, and not ours any more", and is shown as retired, so it is never taken
 * for the kind of vault this page exists to deploy.
 */
import { useEffect, useState, type FormEvent } from 'react'
import { Loader2, Plus } from 'lucide-react'
import { isAddress } from 'viem'
import { OURS_DETAIL, OURS_LABEL, type KnownVaults } from '../../../lib/arc/known-vaults'
import { ARC_CHAINS, arcChainFor, shortAddress } from '../../../lib/arc/vault-read'
import { Button } from '../../ui/button'
import { Chip } from '../stellar/bits'
import { Chooser, VaultGroup, VaultRow } from '../stellar/Chooser'
import { INPUT, INPUT_MONO, LABEL } from '../stellar/look'

export default function VaultPicker({
  known,
  network,
  contract,
  mustChoose,
  start = false,
  onPick,
  onDeploy,
  onTyping,
}: {
  /** What the build knows at first, then what the backend added. */
  known: KnownVaults | null
  network: string | null
  contract: string | null
  /** Nothing is on screen to read, or the link named something this page refused. */
  mustChoose: boolean
  /** No vault is named and none is refused: the page begins with what a vault does. */
  start?: boolean
  onPick: (network: string, contract: string) => void
  onDeploy: (network: string) => void
  /** The person has started on an address of their own, so nothing should move the page for them. */
  onTyping?: () => void
}) {
  const [address, setAddress] = useState(contract ?? '')
  const [net, setNet] = useState(network ?? ARC_CHAINS[0].caip2)
  const [invalid, setInvalid] = useState<string | null>(null)
  // What someone is typing is theirs: a list arriving late must not overwrite it.
  const [dirty, setDirty] = useState(false)
  const typed = () => {
    setDirty(true)
    onTyping?.()
  }

  // Keep the box in step with a deep link or a row click.
  useEffect(() => {
    if (dirty) return
    if (contract) setAddress(contract)
    const c = arcChainFor(network)
    if (c) setNet(c.caip2)
  }, [contract, network, dirty])

  const read = (e: FormEvent) => {
    e.preventDefault()
    const a = address.trim()
    if (!isAddress(a, { strict: false })) {
      setInvalid('A vault address is 0x followed by 40 digits and letters from a to f.')
      return
    }
    setInvalid(null)
    setDirty(false)
    onPick(net, a)
  }

  const groups = ARC_CHAINS.map((c) => ({ chain: c, rows: (known?.vaults ?? []).filter((v) => v.network === c.caip2) })).filter(
    (g) => g.rows.length > 0,
  )

  return (
    <Chooser
      current={network && contract ? `${network}:${contract.toLowerCase()}` : null}
      mustChoose={mustChoose || invalid !== null}
      start={
        start
          ? {
              title: 'Your agent pays from a box that keeps your limits.',
              about: 'You put USDC in a vault, and your agent can pay from it only up to the limits you set. You hold the account that owns it, so you can freeze it or take the money back at any time.',
            }
          : undefined
      }
      action={
        <Button onClick={() => onDeploy(net)}>
          <Plus size={17} aria-hidden="true" /> Set up your own
        </Button>
      }
      aside={
        known?.loading ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 size={15} className="shrink-0 animate-spin" aria-hidden="true" />
            Loading the vaults our server lists. It can take up to a minute to wake up...
          </span>
        ) : known?.partial ? (
          <>Not every list loaded: {known.partial}. Paste a vault address to read one directly from the network.</>
        ) : undefined
      }
    >
      <h2 className="sr-only">Vaults</h2>
      {known && !known.loading && !known.partial && known.vaults.every((v) => v.kind !== 'owner-held') && (
        <p className="mb-6 text-small text-foreground/75">No vault held by its owner is listed yet. The first ones are set up on this page.</p>
      )}

      {groups.map((g) => (
        <VaultGroup key={g.chain.caip2} name="Arc" money={g.chain.testnet ? <Chip tone="muted">Test money</Chip> : <Chip tone="warn">Real money</Chip>}>
          {g.rows.map((r) => (
            <VaultRow
              key={`${r.network}:${r.address}`}
              active={contract?.toLowerCase() === r.address.toLowerCase() && network === r.network}
              onPick={() => {
                setDirty(false)
                onPick(r.network, r.address)
              }}
              name={r.kind === 'ours' ? 'Launch-day vault' : r.ownerKind === 'team' ? 'Team-owned vault' : 'Vault held by its owner'}
              address={shortAddress(r.address)}
              tag={
                r.kind === 'ours' ? (
                  <Chip tone="warn">Retired, not ours</Chip>
                ) : r.ownerKind === 'team' ? (
                  <Chip tone="muted">Our team member's wallet</Chip>
                ) : (
                  <Chip tone="ok">Held by its owner</Chip>
                )
              }
              about={r.kind === 'ours' ? `${OURS_LABEL} ${OURS_DETAIL}` : undefined}
              aside={r.kind === 'ours' ? undefined : `Set up ${r.deployedAt ?? ''} from ${r.ownerKind === 'team' ? "a team member's own wallet" : "the owner's own wallet"}`}
            />
          ))}
        </VaultGroup>
      ))}

      <form onSubmit={read} className="mt-8 grid gap-4 border-t border-foreground/10 pt-7 first:mt-0 first:border-0 first:pt-0 md:grid-cols-[minmax(0,1fr)_280px_auto] md:items-end">
        <div className="min-w-0">
          <label htmlFor="arc-vault-address" className={LABEL}>
            Or read any vault of this kind by its address
          </label>
          <input
            id="arc-vault-address"
            type="text"
            spellCheck={false}
            autoComplete="off"
            value={address}
            onChange={(e) => {
              typed()
              setAddress(e.target.value)
            }}
            placeholder="0x..."
            className={INPUT_MONO}
          />
        </div>
        <div>
          <label htmlFor="arc-vault-network" className={LABEL}>
            Network
          </label>
          <select
            id="arc-vault-network"
            value={net}
            onChange={(e) => {
              typed()
              setNet(e.target.value)
            }}
            className={`${INPUT} pr-10`}
          >
            {ARC_CHAINS.map((c) => (
              <option key={c.caip2} value={c.caip2}>
                {c.testnet ? 'Arc, test money' : 'Arc, real money'}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit" variant="inverse" className="min-h-[52px]">
          Read live
        </Button>
      </form>
      {invalid && (
        <p role="alert" className="mt-3 text-small font-medium text-danger">
          {invalid}
        </p>
      )}
    </Chooser>
  )
}
