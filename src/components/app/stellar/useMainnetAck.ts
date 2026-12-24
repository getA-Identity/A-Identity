/** Whether the real-money box is ticked in this page session (mainnet-ack.ts holds it). */
import { useSyncExternalStore } from 'react'
import { mainnetAcknowledged, subscribeMainnetAck } from '../../../lib/stellar/mainnet-ack'

export function useMainnetAck(): boolean {
  return useSyncExternalStore(subscribeMainnetAck, mainnetAcknowledged, () => false)
}
