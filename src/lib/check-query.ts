/**
 * /check used to be the Algorand check. Links shared back then carry an Algorand address or a
 * bare domain in ?q=, and only that check can read either one, so /check sends both on to
 * /check/algorand. Everything the per-chain check reads stays where it is: 0x..., #n,
 * eip155:... and https://... (parseQuery in mcp/src/evm-pay-check/check.ts).
 */
const ALGORAND_ADDRESS = /^[A-Z2-7]{58}$/
const BARE_DOMAIN = /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i

export function isAlgorandQuery(q: string): boolean {
  return ALGORAND_ADDRESS.test(q) || BARE_DOMAIN.test(q)
}
