import { humanizeActivity } from '../../lib/format'

/**
 * The server's own notes and activity lines, in the words of the console.
 *
 * The server writes for the record: "Settled 0.50 USDC on Arc with an on-chain Memo audit trail".
 * A person reads "Paid 0.50 USDC on Arc". Each line below replaces one sentence the server is known
 * to write with a sentence that says the same thing, no more and no less: an amount, a name or a
 * reason inside it is always kept. A sentence that is not listed is shown as it came, so nothing
 * the server says can get lost here. The exact sentence stays in the record itself.
 */
type Rule = [RegExp, string]

const AMOUNT = '([\\d.,]+)'
/** A receipt number at the end of a line. The receipt has its own link wherever a payment is shown. */
const RECEIPT = '(?: \\(tx [^)]*\\))?'

const NOTES: Rule[] = [
  [/^Under the \$([\d.]+) auto-approve line\.$/, 'Inside your limit of $$$1 for one payment.'],
  [/^Above the auto-approve line \(\$([\d.]+)\); waiting for a human\.$/, 'Above your limit of $$$1 for one payment, so it waits for you.'],
  [/^Would exceed today's cap \(\$([\d.]+) spent \+ \$([\d.]+) > \$([\d.]+)\); a human must approve\.$/, 'It would go past your daily limit of $$$3: $$$1 is used today, and this is $$$2. It waits for you.'],
  [/^Agent is frozen; all activity is paused\. A human must unfreeze or approve\.$/, 'The agent is frozen, so this waits for you.'],
  [/^Agent-to-human payments are turned off for this agent; a human must approve\.$/, 'Payments to people are switched off for this agent, so it waits for you.'],
  [/^Agent-to-agent payments are turned off for this agent; a human must approve\.$/, 'Payments to other agents are switched off for this agent, so it waits for you.'],
  [/^Payee not on the allowlist; a human must approve\.$/, 'The receiver is not on your approved list, so it waits for you.'],
  [/^Velocity limit hit: (\d+) action\(s\) already in the last (\d+) min and this would make (\d+) of (\d+) allowed \(velocity_exceeded\)\. Denied; wait for the window to clear or raise the velocity policy\.$/, 'Too many payments in a short time: $1 in the last $2 minutes, this would be number $3, and $4 are allowed. It was refused.'],
  [/^Rejected by a human\.$/, 'You said no.'],
  [/^Approved by a human\.$/, 'You said yes.'],
  [/^No signer configured; settlement simulated\.$/, 'A practice run: our server has no wallet set up for this, so no money moved.'],
  [/^Executed as a testnet simulation \(payee has no Arc address to settle to\)\.$/, 'A practice run: this receiver has no wallet address, so no money moved.'],
  [new RegExp(`^Settled ${AMOUNT} USDC on Arc with an on-chain Memo audit trail \\(why: .*\\)\\.$`), 'Paid $1 USDC. The reason is written next to it, in public.'],
  [new RegExp(`^Settled ${AMOUNT} USDC on Arc\\.$`), 'Paid $1 USDC.'],
  [new RegExp(`^Settled ${AMOUNT} USDC through the on-chain policy vault under a live session key[\\s\\S]*$`), "Paid $1 USDC from your vault, with the agent's key, inside your limits. The reason is kept in our records."],
  [new RegExp(`^Settled ${AMOUNT} USDC through the on-chain policy vault \\(human override\\)\\.[\\s\\S]*$`), 'Paid $1 USDC from your vault, because you said yes. The reason is kept in our records.'],
  [new RegExp(`^Settled ${AMOUNT} USDC through the on-chain policy vault \\(agent, within policy\\)\\.[\\s\\S]*$`), 'Paid $1 USDC from your vault, inside your limits. The reason is kept in our records.'],
  [new RegExp(`^Settled ${AMOUNT} USDC through the Circle Agent Wallet \\(hosted policy screened \\+ approved\\)\\.[\\s\\S]*$`), 'Paid $1 USDC from the Circle wallet, after Circle looked at it. The reason is kept in our records.'],
  [new RegExp(`^Settled (\\d+) USDC payments of ${AMOUNT} \\(${AMOUNT} total\\) atomically in one Arc tx\\.[\\s\\S]*$`), 'Paid $1 times $2 USDC in one go, $3 in all. The reason is kept in our records.'],
  [new RegExp(`^Settled ${AMOUNT} USDC: tx \\S+ landed after the wait for its receipt ended, and no second payment was sent\\.[\\s\\S]*$`), 'Paid $1 USDC. Its receipt came late, and nothing was sent twice.'],
  [/^On-chain settlement reverted \((.*)\); a human must intervene\.$/, 'The payment did not go through ($1), so it is back with you.'],
  [/^On-chain policy vault rejected this \((.*)\); a human must intervene\.$/, 'Your vault refused this ($1), so it is back with you.'],
  [/^Batch settlement reverted on-chain \((.*)\); nothing settled, a human must intervene\.$/, 'The payments did not go through ($1). No money moved, and they are back with you.'],
]

const STATUS: Record<string, string> = {
  'auto approved': 'inside your limits',
  'pending approval': 'waits for you',
  approved: 'approved',
  rejected: 'refused',
  'executed onchain': 'paid',
  'executed simulated': 'practice run, no money moved',
}

const ACTIVITY: Rule[] = [
  [/^Agent registered on the platform; KYA pending[\s\S]*$/, 'Agent registered. Its identity check is still to do.'],
  [/^Imported from agent #(\d+) on [^,]+, which is owned on chain by (\S+)\. Unclaimed until that owner proves control here\.$/, 'Brought in from public ID $1. It is not claimed until its owner, $2, signs here.'],
  [/^KYA passed: [\s\S]*$/, 'Identity check passed: it proved that it controls its wallet.'],
  [/^KYA REVOKED \(incident\): ([\s\S]*)$/, 'Identity check taken back: $1'],
  [/^KYA reset to unverified: the wallet it proved control of was replaced$/, 'Identity check to do again: its wallet was replaced.'],
  [/^Claimed by the on-chain owner of #(\d+) on [^(]+\((.*)\), and KYA proven by the same signature$/, 'Claimed by the owner of public ID $1 ($2). The identity check passed with the same signature.'],
  [/^Wallet (\S+) assigned$/, 'It got its wallet, $1.'],
  [/^Anchored on Arc: ERC-8004 id (\S+) \(tx .*\)$/, 'Its public ID was registered: number $1.'],
  [/^Permissions updated by (?:a human|owner)$/, 'You changed the limits.'],
  [/^Action policy updated by a human \(v(\d+)\)$/, 'You changed the rules for its actions (version $1).'],
  [/^Policy ALLOW on an? (.*?) action: ?([\s\S]*)$/, 'Asked before an action ($1). The answer was yes. $2'],
  [/^Policy WARN on an? (.*?) action: ?([\s\S]*)$/, 'Asked before an action ($1). It needed you. $2'],
  [/^Policy DENY on an? (.*?) action: ?([\s\S]*)$/, 'Asked before an action ($1). The answer was no. $2'],
  [/^Settlement unconfirmed: tx \S+ has no receipt yet; returned to a human$/, 'A payment went out and has no receipt yet. It is back with you.'],
  [/^Circle transfer not finished; returned to a human$/, 'A payment through Circle is not finished. It is back with you.'],
  [new RegExp(`^Held settlement of ${AMOUNT} USDC to (\\S+) did not go through: ([\\s\\S]*)$`), 'A payment of $1 USDC to $2 did not go through: $3'],
  [new RegExp(`^Settlement confirmed late: ${AMOUNT} USDC to (\\S+)${RECEIPT}$`), 'Paid $1 USDC to $2. The receipt came late.'],
  [/^Instruction \S+ rejected with its settlement unresolved$/, 'You said no to a payment that had gone out without a receipt.'],
  [/^Instruction \S+ rejected by a human$/, 'You said no to a payment.'],
  [/^Instruction \S+ approved by a human$/, 'You said yes to a payment.'],
  [new RegExp(`^Settlement of ${AMOUNT} USDC not sent: its hold could not be saved$`), 'A payment of $1 USDC was not sent, because it could not be written down first.'],
  [new RegExp(`^On-chain vault settled ${AMOUNT} USDC to (\\S+)${RECEIPT}(?: under a live session key)?$`), 'Paid $1 USDC to $2 from the vault.'],
  [new RegExp(`^On-chain vault payment reverted: ${AMOUNT} USDC to (\\S+)${RECEIPT}$`), 'The vault did not send $1 USDC to $2. No money moved.'],
  [new RegExp(`^On-chain vault rejected ${AMOUNT} USDC to (\\S+): ([\\s\\S]*)$`), 'The vault refused $1 USDC to $2: $3'],
  [new RegExp(`^Stellar vault could not settle ${AMOUNT} USDC to (\\S+); returned to a human$`), 'The Stellar vault could not send $1 USDC to $2. It is back with you.'],
  [new RegExp(`^Circle Agent Wallet settled ${AMOUNT} USDC to (\\S+)${RECEIPT}$`), 'Paid $1 USDC to $2 from the Circle wallet.'],
  [new RegExp(`^Circle Agent Wallet rejected ${AMOUNT} USDC to (\\S+): ([\\s\\S]*)$`), 'Circle refused $1 USDC to $2: $3'],
  [new RegExp(`^Batch settled (\\d+) USDC payments \\(${AMOUNT} total\\) to (\\S+) in one Arc tx${RECEIPT}$`), 'Paid $1 payments in one go, $2 USDC in all, to $3.'],
  [/^Batch settlement reverted on Arc to (\S+): ([\s\S]*)$/, 'Several payments to $1 did not go through: $2'],
  [/^Settlement reverted on Arc to (\S+): ([\s\S]*)$/, 'A payment to $1 did not go through: $2'],
  [new RegExp(`^Settled ${AMOUNT} USDC on Arc to (\\S+)${RECEIPT}[\\s\\S]*$`), 'Paid $1 USDC to $2.'],
  [/^Executed \(simulated\) (.*) of \$([\d.]+)$/, 'Practice run of a $1, $$$2. No money moved.'],
  [/^On-chain policy vault deployed[\s\S]* at (\S+)[\s\S]*$/, 'Its vault was set up, at $1.'],
  [new RegExp(`^Funded vault with ${AMOUNT} USDC${RECEIPT}$`), 'You put $1 USDC into its vault.'],
  [/^Session key revoked on-chain[\s\S]*$/, "The agent's key was stopped."],
  [/^Session key granted, expires (\d{4}-\d{2}-\d{2})[\s\S]*$/, "The agent's key works until $1."],
  [/^On-chain vault policy synced \(cap \$([\d.]+), ceiling \$([\d.]+)(, frozen)?\)$/, 'The vault took over your limits: $$$1 a day, $$$2 a payment$3.'],
  [/^Circle Agent Wallet provisioned on Arc: (\S+)[\s\S]*$/, 'It got a Circle wallet, $1.'],
  [/^Escrow locked on-chain at hire[\s\S]*$/, 'The price of the work is held until you approve the result.'],
  [/^Hired for "([\s\S]*)" \((\$[\d.]+)\); escrow[\s\S]*$/, 'Hired for "$1" ($2). The price is held until the work is approved.'],
  [/^Task (\S+) released: escrow[\s\S]*$/, 'Work $1 was approved, and the worker was paid.'],
  [/^Task (\S+) disputed: escrow refunded[\s\S]*$/, 'Work $1 was refused, and the money went back.'],
]

const first = (rules: Rule[], text: string): string => {
  for (const [from, to] of rules) if (from.test(text)) return text.replace(from, to).trim()
  return text
}

/** The reason under a payment. */
export const plainNote = (note: string): string => first(NOTES, note)

/** One line of what the agent did, with long addresses shortened. */
export function plainActivity(text: string): string {
  const asked = /^(.+) instruction for (\$[\d.]+) \((\d+)x\): (.+)$/.exec(text)
  if (asked) {
    const [, kind, sum, n, status] = asked
    return `${kind} of ${sum}${n === '1' ? '' : ` in ${n} parts`}: ${STATUS[status] ?? status.replace(/_/g, ' ')}.`
  }
  return humanizeActivity(first(ACTIVITY, text))
}
