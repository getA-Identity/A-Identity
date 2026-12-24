/**
 * The vault's owner, read from the ledger by this browser.
 *
 * The panel's other values come through our backend's live read. For a mainnet vault that is
 * not enough to open a control: the owner() the controls rest on is asked of a public RPC
 * directly, so a wrong answer from our server cannot open them. A read that fails opens
 * nothing.
 */
import { useEffect, useState } from 'react'
import { loadVaultTx, rpcUrlsFor, vaultBuildFor } from '../../../lib/stellar/vault-direct'

export type LedgerOwner = { state: 'idle' } | { state: 'reading' } | { state: 'read'; owner: string } | { state: 'failed'; reason: string }

export function useLedgerOwner(network: string | null, contract: string | null, enabled: boolean, round = 0): LedgerOwner {
  const [result, setResult] = useState<LedgerOwner>({ state: 'idle' })

  useEffect(() => {
    if (!enabled || !network || !contract) {
      setResult({ state: 'idle' })
      return
    }
    const build = vaultBuildFor(network)
    if (!build) {
      setResult({ state: 'failed', reason: 'that is not a Stellar network this console knows' })
      return
    }
    let alive = true
    setResult({ state: 'reading' })
    loadVaultTx()
      .then((tx) => tx.readVaultOwner({ rpcUrls: rpcUrlsFor(build), networkPassphrase: build.networkPassphrase, contract }))
      .then((owner) => {
        if (alive) setResult({ state: 'read', owner })
      })
      .catch((e: unknown) => {
        if (alive) setResult({ state: 'failed', reason: e instanceof Error ? e.message : 'the ledger read did not answer' })
      })
    return () => {
      alive = false
    }
  }, [network, contract, enabled, round])

  return result
}
