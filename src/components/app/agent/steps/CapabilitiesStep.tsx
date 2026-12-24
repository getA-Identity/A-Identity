import { CAPABILITIES } from '../register-constants'
import { Choice } from '../Field'

/**
 * Wizard step 2: what the agent is allowed to do. Each pick becomes a service the agent can be
 * hired for. The selection and its toggle live in RegisterForm.
 */
export default function CapabilitiesStep({ caps, toggleCap }: { caps: string[]; toggleCap: (c: string) => void }) {
  return (
    <div role="group" aria-label="What it is allowed to do">
      <p className="text-body">What it is allowed to do. Pick at least one: each becomes a service this agent can be hired for.</p>
      <div className="mt-4 flex flex-wrap gap-2.5">
        {CAPABILITIES.map((c) => (
          <Choice key={c} on={caps.includes(c)} onClick={() => toggleCap(c)}>
            {c}
          </Choice>
        ))}
      </div>
    </div>
  )
}
