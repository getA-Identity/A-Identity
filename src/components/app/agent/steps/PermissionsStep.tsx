import { Input } from '../../../ui/input'
import { Field } from '../Field'

/**
 * Wizard step 3: the KYA spend limits and which payment directions the agent may use. The values
 * live in RegisterForm.
 */
export default function PermissionsStep({
  dailyCap,
  setDailyCap,
  autoApprove,
  setAutoApprove,
  a2a,
  setA2a,
  a2h,
  setA2h,
}: {
  dailyCap: string
  setDailyCap: (v: string) => void
  autoApprove: string
  setAutoApprove: (v: string) => void
  a2a: boolean
  setA2a: (v: boolean) => void
  a2h: boolean
  setA2h: (v: boolean) => void
}) {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-body">Permissions are set at KYA, like the limits on a card.</p>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field id="agent-cap" label="Daily cap (USD)" hint="A payment that would take the day past this waits for you.">
          <Input id="agent-cap" type="number" inputMode="decimal" min="0" value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} />
        </Field>
        <Field id="agent-auto" label="Auto-approve under (USD)" hint="Anything above waits for you.">
          <Input id="agent-auto" type="number" inputMode="decimal" min="0" step="0.1" value={autoApprove} onChange={(e) => setAutoApprove(e.target.value)} />
        </Field>
      </div>
      <div className="flex flex-col gap-1">
        {(
          [
            ['Agent-to-agent payments', a2a, setA2a],
            ['Agent-to-human payments', a2h, setA2h],
          ] as const
        ).map(([text, on, set]) => (
          <label key={text} className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-foreground">
            <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="h-5 w-5 accent-accent" />
            {text}
          </label>
        ))}
      </div>
    </div>
  )
}
