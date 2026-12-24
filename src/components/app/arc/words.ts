import type { Chain } from '../../../lib/chains'

/**
 * A network as the console says it: its name, and which money moves there. The registry's own name
 * ("Arc Mainnet") is what a wallet shows, so it stays wherever a line speaks about the wallet's screen.
 */
export const networkWords = (c: Chain): string => `Arc (${c.testnet ? 'test money' : 'real money'})`
