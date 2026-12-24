import { humanizeActivity } from '../../../lib/format'

/**
 * The server writes an agent's activity in its own words (KYA, escrow, tx, on-chain). Here each
 * known word gets its plain one, so an old line and a new one read the same. Nothing is added and
 * nothing is left out, except the inner numbers of a job and of a payment and a network's raw
 * error text, which are cut here. A sentence that is not known stays as it was written.
 */
const WORDS: readonly (readonly [RegExp, string])[] = [
  [/^Agent registered on the platform; KYA pending \(prove wallet control\); not on chain until the owner anchors it on .+$/, 'Registered. Its wallet is not proved yet, and its public ID is not written yet.'],
  [/^KYA passed: contract wallet control proven through ERC-1271 on (.+?) \((.+)\)$/, 'Proved that it controls its wallet on $1 ($2)'],
  [/^KYA passed: wallet control proven \((.+)\)$/, 'Proved that it controls its wallet ($1)'],
  [/^KYA attested on-chain.*$/, 'The proof of its wallet was written in public'],
  [/^Agent registered; KYA pending \(prove wallet control\), on-chain anchor queued$/, 'Registered. Its wallet is not proved yet, and its public ID is not written yet.'],
  [/: The contract function [\s\S]*$/, ''],
  [/^KYA REVOKED \(incident\): /, 'The proof of its wallet was taken away, as an incident: '],
  [/^KYA reset to unverified: the wallet it proved control of was replaced$/, 'Its wallet was replaced, so the new one is not proved yet'],
  [/^Claimed by the on-chain owner of #(\S+) on (\S+) \((.+)\), and KYA proven by the same signature$/, 'Claimed by the owner of public ID $1 on $2 ($3), who proved the wallet with the same signature'],
  [/^Anchored on Arc: ERC-8004 id (\S+).*$/, 'Got its public ID on Arc: $1'],
  [/^Imported from agent #(\S+) on (\S+), which is owned on chain by (.+?)\. Unclaimed until that owner proves control here\.$/, 'Made from public ID $1 on $2, which belongs to $3. Unclaimed until that owner proves it here.'],
  [/\s*\(ERC-8183 job [^)]*\)/g, ''],
  [/\s*\((?:job \S+, )?tx [^)]*\)/g, ''],
  [/ \(task [^)]*\)$/, ''],
  [/\(simulated settlement; no signer key\)/g, '(simulated, no money moved)'],
  [/\(simulated refund; no signer key\)/g, '(simulated, no money moved)'],
  [/^Escrow locked on-chain at hire$/, 'Hired: the money is held until the work is approved'],
  [/escrow locked on-chain/g, 'the money is held on Arc'],
  [/escrow committed/g, 'the price is agreed'],
  [/escrow (?:completed|paid) on-chain/g, 'the money was paid out on Arc'],
  [/escrow refunded(?: to client)? on-chain/g, 'the money went back on Arc'],
  [/^Settled ([\d.]+) USDC on Arc to (\S+).*$/, 'Paid $1 USDC on Arc to $2'],
  [/^Settlement confirmed late: /, 'Payment arrived late: '],
  [/^Settlement reverted on Arc to /, 'Payment did not go through on Arc to '],
  [/^Batch settlement reverted on Arc to /, 'Payments did not go through on Arc to '],
  [/^Batch settled (\d+) USDC payments \((.+?) total\) to (\S+) in one Arc tx.*$/, 'Paid $1 USDC payments ($2 in all) to $3 on Arc at once'],
  [/^Settlement unconfirmed: .*$/, 'A payment has no receipt yet, so a person has to look at it'],
  [/^Settlement of /, 'Payment of '],
  [/^Held settlement of /, 'The held payment of '],
  [/^On-chain vault settled /, 'Paid from its vault: '],
  [/^On-chain vault payment reverted: /, 'A payment from its vault did not go through: '],
  [/^On-chain vault rejected /, 'Its vault refused '],
  [/^On-chain policy vault deployed (?:on (.+?) )?at (\S+).*$/, 'Got a vault that keeps its limits, at $2'],
  [/^On-chain vault policy synced \(cap (\S+), ceiling (\S+?)(, frozen)?\)$/, 'The limits of its vault were updated ($1 a day, $2 a payment$3)'],
  [/^Stellar vault could not settle /, 'Its Stellar vault could not pay '],
  [/Circle Agent Wallet settled /g, 'Its Circle wallet paid '],
  [/ under a live session key$/, ''],
  [/ was sent and is waiting for its receipt/, ' was sent and has no receipt yet'],
]

/** The day A-Identity checked the wallet's signature, from the agent's own activity. Null when the entry is not there. */
export function proofDay(activity: readonly { at: string; text: string }[] | undefined): string | null {
  // The latest one: the marketplace sends this list newest first, the account's own agents oldest first.
  const entry = (activity ?? []).filter((e) => /^(KYA passed|Claimed by the on-chain owner)/.test(e.text)).sort((a, b) => a.at.localeCompare(b.at)).at(-1)
  const at = entry ? new Date(entry.at) : null
  return at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : null
}

export function plainActivity(text: string): string {
  return WORDS.reduce((t, [from, to]) => t.replace(from, to), humanizeActivity(text))
}
