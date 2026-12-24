/**
 * What is left when our backend cannot be reached: the vault's owner and its freeze switch,
 * read from the ledger by this browser, and a freeze the owner can still sign.
 *
 * The full reading comes through our backend. This block does not: it asks a public RPC for
 * owner() and frozen(), and, when the connected wallet is that owner, offers the one control
 * an owner reaches for when something is wrong. The freeze is built here, signed by the
 * wallet and sent straight to the RPC, so it works with our server down or blocked.
 */
import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { FALLBACK } from '../../../lib/stellar/owner-copy'
import { loadVaultTx, isRealMoney, rpcUrlsFor, vaultBuildFor } from '../../../lib/stellar/vault-direct'
import { localTime } from '../../../lib/stellar/vault-read'
import { Button } from '../../ui/button'
import FreezeButton from './FreezeButton'
import MainnetDisclosure from './MainnetDisclosure'
import type { Receipt } from './TxReceipt'
import { Chip, Field, Mono, Rows } from './bits'
import { BLOCK, BLOCK_ABOUT, BLOCK_TITLE, SAY, moneyWord } from './look'
import { useMainnetAck } from './useMainnetAck'

type Read = { state: 'reading' } | { state: 'read'; owner: string; frozen: boolean; readAt: string } | { state: 'failed'; reason: string }

export default function LedgerFallback({
  network,
  contract,
  signerAddress,
  onReceipt,
  pending,
}: {
  network: string
  contract: string
  signerAddress: string | null
  onReceipt: (r: Receipt) => void
  pending: boolean
}) {
  const [read, setRead] = useState<Read>({ state: 'reading' })
  const ticked = useMainnetAck()
  const realMoney = isRealMoney(network)

  const load = useCallback(async () => {
    const build = vaultBuildFor(network)
    if (!build) {
      setRead({ state: 'failed', reason: 'that is not a Stellar network this page knows' })
      return
    }
    setRead({ state: 'reading' })
    try {
      const tx = await loadVaultTx()
      const at = { rpcUrls: rpcUrlsFor(build), networkPassphrase: build.networkPassphrase, contract }
      const owner = await tx.readVaultOwner(at)
      const frozen = (await tx.readVaultView({ ...at, method: 'frozen' })) === true
      setRead({ state: 'read', owner, frozen, readAt: new Date().toISOString() })
    } catch (e) {
      setRead({ state: 'failed', reason: e instanceof Error ? e.message : 'the network did not answer' })
    }
  }, [network, contract])

  useEffect(() => {
    void load()
  }, [load])

  const relay = (r: Receipt) => {
    onReceipt(r)
    if (r.outcome === 'settled') void load()
  }

  return (
    <section aria-label={FALLBACK.title} className={BLOCK}>
      <h3 className={BLOCK_TITLE}>{FALLBACK.title}</h3>
      <p className={BLOCK_ABOUT}>{FALLBACK.about}</p>

      <div className="mt-6 space-y-5">
        {read.state === 'reading' && (
          <p role="status" className={`${SAY} flex items-center gap-2.5`}>
            <Loader2 size={16} className="shrink-0 animate-spin" aria-hidden="true" />
            {FALLBACK.reading}
          </p>
        )}
        {read.state === 'failed' && (
          <div className="space-y-4">
            <p role="alert" className={SAY}>
              That did not answer either ({read.reason}). Nothing is shown as read.
            </p>
            <Button variant="secondary" onClick={() => void load()}>
              Read again
            </Button>
          </div>
        )}
        {read.state === 'read' && (
          <>
            <Rows>
              <Field label="Right now">{read.frozen ? <Chip tone="danger">Frozen</Chip> : <Chip tone="ok">Not frozen</Chip>}</Field>
              <Field label="Owner">
                <Mono>{read.owner}</Mono>
              </Field>
              <Field label="Read">
                Live from Stellar, {moneyWord(network)}, by this browser at {localTime(read.readAt)}. The balance and the limits are not shown: only
                our server reads those.
              </Field>
            </Rows>
            {!signerAddress && <p className={SAY}>{FALLBACK.connect}</p>}
            {signerAddress && signerAddress !== read.owner && (
              <p className={SAY}>
                The connected account <Mono>{signerAddress}</Mono> is not the owner, so no control is offered.
              </p>
            )}
            {signerAddress === read.owner && (
              <>
                {realMoney && <MainnetDisclosure id="stellar-mainnet-ack-fallback" />}
                {(!realMoney || ticked) && (
                  <FreezeButton network={network} contract={contract} owner={read.owner} frozen={read.frozen} onReceipt={relay} held={pending} transport="direct" />
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  )
}
