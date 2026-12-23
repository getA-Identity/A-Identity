/**
 * Wizard step 5: everything the person is about to register, read back from the values it is
 * handed. The button that really registers stays in RegisterForm, so this pane can never
 * register anything by itself.
 */
export default function ReviewStep({
  value,
}: {
  value: {
    name: string
    desc: string
    category: string
    caps: string[]
    logoUrl: string | null
    cardStyle: number | undefined
    dailyCap: string
    autoApprove: string
    a2a: boolean
    a2h: boolean
    wallet: { address: string } | null
    /** True when registering will create a hosted wallet, so there is no address to show yet. */
    hostedWallet?: boolean
  }
}) {
  const { name, desc, category, caps, logoUrl, cardStyle, dailyCap, autoApprove, a2a, a2h, wallet, hostedWallet } = value
  const rows: [string, React.ReactNode][] = [
    ['Name', name.trim() || '-'],
    ['Category', category],
    ['What it does', desc.trim()],
    ['Allowed to do', caps.join(', ')],
    ['Daily cap', `$${Number(dailyCap) || 50}`],
    ['Auto-approve under', `$${Number(autoApprove) || 1}`],
    ['Agent-to-agent', a2a ? 'Allowed' : 'Off'],
    ['Agent-to-human', a2h ? 'Allowed' : 'Off'],
    ['Logo', logoUrl ? <img key="logo" src={logoUrl} alt="Agent logo preview" className="h-12 w-12 rounded-[14px] object-cover" /> : 'None'],
    [
      'Card style',
      cardStyle ? (
        <span key="style" className="inline-flex items-center gap-2">
          <span className="h-5 w-5 rounded-full" style={{ background: `var(--cat-${cardStyle})` }} aria-hidden="true" />
          Style {cardStyle}
        </span>
      ) : (
        'None. The profile keeps the default look.'
      ),
    ],
    [
      'Wallet',
      wallet ? (
        <span key="wallet" className="break-all font-mono text-[15px]">
          {wallet.address}
        </span>
      ) : hostedWallet ? (
        'Hosted wallet on Arc testnet, created when you register. No key to save.'
      ) : (
        'None. Go back to the Wallet step to create one, or add a hosted wallet later from Wallet.'
      ),
    ],
  ]
  return (
    <div>
      <dl className="border-t border-foreground/15 text-base">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-x-6 border-b border-foreground/15 py-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <dt className="text-foreground/75">{k}</dt>
            <dd className="font-medium text-foreground [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-[15px] leading-snug">
        Registration writes to the A-Identity registry now; the on-chain anchor is queued and broadcast only after a human approves it.
      </p>
    </div>
  )
}
