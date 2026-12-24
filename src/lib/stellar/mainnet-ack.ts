/**
 * The real-money acknowledgement for Stellar mainnet, held for one page session.
 *
 * Before the first mainnet signature the owner has to read four facts and tick a box: the
 * USDC is real, the contract has no third-party audit, a vault's owner can never be changed,
 * and Circle can freeze USDC. The tick lives in memory only, so every page load asks again,
 * and the signing code itself reads it (vault.ts walletPreflight): a screen that forgot to
 * draw the box cannot sign on mainnet either.
 */
let acknowledged = false
const listeners = new Set<() => void>()

export function mainnetAcknowledged(): boolean {
  return acknowledged
}

export function setMainnetAcknowledged(value: boolean): void {
  acknowledged = value
  for (const l of listeners) l()
}

export function subscribeMainnetAck(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The four facts, in the words every surface shows. One list, so no screen softens one. */
export const MAINNET_FACTS: readonly string[] = [
  'This is Stellar mainnet. The USDC is real and the network fee is real XLM from your account.',
  'The vault contract has had no third-party audit. Our own tests and checks are public; an external audit is planned and not done.',
  "A vault's owner can never be changed. The account that creates it owns it for good, so losing that key loses the controls.",
  'USDC is issued by Circle, and Circle can freeze USDC held by any account or contract, including a vault.',
]
