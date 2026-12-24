/**
 * How the console writes money. One place, because the number a person approves is easy to
 * misread by a factor of ten when it has no separators, and because the same payment must
 * look the same on every page.
 *
 * Thousands separators and two decimals. Under one whole unit up to six decimals stay, the
 * finest step USDC has: a check costs parts of a cent, and "0.00 USDC" would say it was free.
 */
function figure(n: number): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(n) < 1 ? 6 : 2,
  })
}

/** An amount with its unit: amount(1234.5, 'EURC') is "1,234.50 EURC". */
export function amount(n: number, unit: string): string {
  // A number that could not be read says so. It never becomes 0.
  if (!Number.isFinite(n)) return `Unknown amount of ${unit}`
  return `${figure(n)} ${unit}`
}

/** An amount in USDC: usdc(1234.5) is "1,234.50 USDC". */
export function usdc(n: number): string {
  return amount(n, 'USDC')
}

/** Only the number, for a place where the unit already stands beside it. */
export function digits(n: number): string {
  return Number.isFinite(n) ? figure(n) : 'Unknown'
}
