/**
 * What is left when our backend cannot be reached: the vault's owner and its freeze switch,
 * read from the ledger by this browser, and a freeze the owner can still sign.
 *
 * The full panel reads through our backend. This card does not: it asks a public RPC for
 * owner() and frozen(), and, when the connected wallet is that owner, offers the one control
 * an owner reaches for when something is wrong. The freeze is built here, signed by the
 * wallet and sent straight to the RPC, so it works with our server down or blocked.
 */
import { useCallback, useEffect, useState } from 'react'
import { loadVaultTx, isRealMoney, rpcUrlsFor, vaultBuildFor } from '../../../lib/stellar/vault-direct'
import { networkWord } from '../../../lib/stellar/vault-read'
import FreezeButton from './FreezeButton'
import MainnetDisclosure from './MainnetDisclosure'
import type { Receipt } from './TxReceipt'
import { Chip, Mono } from './bits'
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
      setRead({ state: 'failed', reason: 'that is not a Stellar network this console knows' })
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
      setRead({ state: 'failed', reason: e instanceof Error ? e.message : 'the ledger read did not answer' })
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
    <section aria-label="Read from the ledger directly" className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-foreground">Read from the ledger directly, without our backend</h3>
      {read.state === 'reading' && <p className="mt-2 text-sm text-foreground/65">Asking a public Stellar RPC for the owner and the freeze switch...</p>}
      {read.state === 'failed' && (
        <p className="mt-2 text-sm text-foreground/75">
          The direct read did not answer either ({read.reason}).{' '}
          <button type="button" onClick={() => void load()} className="font-semibold text-accent underline underline-offset-2">
            Read again
          </button>
        </p>
      )}
      {read.state === 'read' && (
        <div className="mt-2 space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            {read.frozen ? <Chip tone="danger">Frozen</Chip> : <Chip tone="ok">Not frozen</Chip>}
            <span className="text-foreground/75">
              Owner <Mono>{read.owner}</Mono>, read live from Stellar {networkWord(network)} by this browser.
            </span>
          </div>
          {!signerAddress && <p className="text-foreground/70">Connect the owner wallet above to freeze or unfreeze from here.</p>}
          {signerAddress && signerAddress !== read.owner && (
            <p className="text-foreground/75">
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
        </div>
      )}
    </section>
  )
}
