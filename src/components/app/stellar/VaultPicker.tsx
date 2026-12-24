/**
 * Which vault to read: the ones the registry declares, grouped by network, and a box that
 * reads ANY AgentSpendPolicy vault by contract id.
 *
 * The default rows come from GET /api/stellar/vaults, so no contract id is typed into the
 * frontend: a vault added to the backend registry shows up here without a frontend change.
 * A row the registry marks as a rehearsal is shown with its own label, which says what it is
 * and is not, and is never presented as anything more.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Loader2, Plus } from 'lucide-react'
import {
  CONTRACT_ID,
  READ_FAILURE_TITLE,
  listVaults,
  localTime,
  shortId,
  stellarChains,
  type ReadFailure,
  type VaultListRow,
} from '../../../lib/stellar/vault-read'
import { Button } from '../../ui/button'
import { Chooser, VaultGroup, VaultRow } from './Chooser'
import { Chip } from './bits'
import { INPUT, INPUT_MONO, LABEL, ROLE } from './look'

export default function VaultPicker({
  network,
  contract,
  autoPick,
  onPick,
  onCreate,
}: {
  network: string | null
  contract: string | null
  /** False when the link named a vault or a network we refused: the page keeps that
   *  refusal on screen instead of quietly swapping in a default vault. */
  autoPick: boolean
  /** `replace` is true for the automatic first pick, so it does not add a history entry. */
  onPick: (network: string, contract: string, replace?: boolean) => void
  /** Open the form that creates a vault. */
  onCreate?: () => void
}) {
  const [rows, setRows] = useState<VaultListRow[] | null>(null)
  const [failure, setFailure] = useState<ReadFailure | null>(null)
  const [waking, setWaking] = useState(false)
  const [address, setAddress] = useState(contract ?? '')
  const chains = useMemo(() => stellarChains(), [])
  const [net, setNet] = useState(network ?? chains[0]?.caip2 ?? '')
  const [invalid, setInvalid] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void listVaults(() => alive && setWaking(true))
      .then((r) => {
        if (!alive) return
        setWaking(false)
        if (r.ok) setRows(r.data)
        else setFailure(r.failure)
      })
      .catch(() => {
        // An answer nobody can read ends the wait too: "Loading" for ever would not be true.
        if (!alive) return
        setWaking(false)
        setFailure({ kind: 'read_failed', reason: 'our service answered, but not with a list', at: new Date().toISOString() })
      })
    return () => {
      alive = false
    }
  }, [])

  // With no vault in the URL, open the first registry vault (on the network the link named,
  // else testnet first), so the page lands on live values instead of an empty form.
  useEffect(() => {
    if (!autoPick || contract || !rows || rows.length === 0) return
    const first =
      (network ? rows.find((r) => r.caip2 === network) : undefined) ??
      chains.map((c) => rows.find((r) => r.caip2 === c.caip2)).find(Boolean)
    if (first) onPick(first.caip2, first.contract, true)
  }, [autoPick, rows, contract, network, chains, onPick])

  // Keep the box in step with a deep link or a row click.
  useEffect(() => {
    if (contract) setAddress(contract)
    if (network) setNet(network)
  }, [contract, network])

  const load = (e: FormEvent) => {
    e.preventDefault()
    const a = address.trim()
    if (!CONTRACT_ID.test(a)) {
      setInvalid('A vault address starts with C and is 56 characters long.')
      return
    }
    setInvalid(null)
    onPick(net, a)
  }

  const groups = chains
    .map((c) => ({ chain: c, rows: (rows ?? []).filter((r) => r.caip2 === c.caip2) }))
    .filter((g) => g.rows.length > 0)

  return (
    <Chooser
      current={network && contract ? `${network}:${contract}` : null}
      mustChoose={invalid !== null || (!(network && contract) && (!autoPick || failure !== null || rows?.length === 0))}
      action={
        onCreate && (
          <Button onClick={onCreate}>
            <Plus size={17} aria-hidden="true" /> Create your own
          </Button>
        )
      }
      aside={
        rows === null && !failure ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 size={15} className="shrink-0 animate-spin" aria-hidden="true" />
            {waking ? 'Our server is waking up, usually under a minute...' : 'Loading the vaults we list...'}
          </span>
        ) : failure ? (
          <span className="text-danger">
            Could not load the vaults we list at {localTime(failure.at)} ({READ_FAILURE_TITLE[failure.kind].toLowerCase()}): {failure.reason}.
            Paste a vault address to read one directly.
          </span>
        ) : undefined
      }
    >
      <h2 className="sr-only">Vaults</h2>
      {groups.map((g) => (
        <VaultGroup key={g.chain.caip2} name="Stellar" money={g.chain.testnet ? <Chip tone="muted">Test money</Chip> : <Chip tone="warn">Real money</Chip>}>
          {g.rows.map((r) => {
            const role = r.role ? (ROLE[r.role]?.name ?? r.role) : null
            return (
              <VaultRow
                key={`${r.caip2}:${r.contract}`}
                active={r.contract === contract && r.caip2 === network}
                onPick={() => onPick(r.caip2, r.contract)}
                name={role ?? r.label}
                address={shortId(r.contract)}
                tag={r.role === 'rehearsal' && <Chip tone="warn">Rehearsal</Chip>}
                about={(r.role && ROLE[r.role]?.about) || r.roleLabel || (!role && r.label) || undefined}
              />
            )
          })}
        </VaultGroup>
      ))}

      <form onSubmit={load} className="mt-8 grid gap-4 border-t border-border pt-7 md:grid-cols-[minmax(0,1fr)_240px_auto] md:items-end">
        <div className="min-w-0">
          <label htmlFor="vault-address" className={LABEL}>
            Or read any vault of this kind by its address
          </label>
          <input
            id="vault-address"
            type="text"
            spellCheck={false}
            autoComplete="off"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="C..."
            className={INPUT_MONO}
          />
        </div>
        <div>
          <label htmlFor="vault-network" className={LABEL}>
            Network
          </label>
          <select id="vault-network" value={net} onChange={(e) => setNet(e.target.value)} className={`${INPUT} pr-10`}>
            {chains.map((c) => (
              <option key={c.caip2} value={c.caip2}>
                {c.testnet ? 'Stellar, test money' : 'Stellar, real money'}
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
