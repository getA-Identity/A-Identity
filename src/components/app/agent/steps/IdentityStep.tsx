import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Choice, Field } from '../Field'
import PictureDrop from '../PictureDrop'
import { CARD_STYLES, CATEGORIES } from '../register-constants'

/**
 * Wizard step 1: name, description, category, the optional logo (already resized in the browser
 * by RegisterForm's picker) and the colour behind its picture. Every value lives in
 * RegisterForm, so going back finds it as it was left.
 */
export default function IdentityStep({
  name,
  setName,
  desc,
  setDesc,
  category,
  setCategory,
  logoUrl,
  setLogoUrl,
  logoErr,
  onLogoPick,
  cardStyle,
  setCardStyle,
}: {
  name: string
  setName: (v: string) => void
  desc: string
  setDesc: (v: string) => void
  category: string
  setCategory: (v: string) => void
  logoUrl: string | null
  setLogoUrl: (v: string | null) => void
  logoErr: string | null
  onLogoPick: (file: File | undefined) => void
  cardStyle: number | undefined
  setCardStyle: (v: number | undefined) => void
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 sm:grid-cols-2">
        <Field id="agent-name" label="Agent name">
          <Input id="agent-name" placeholder="Invoice agent" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field id="agent-category" label="Category">
          <select
              id="agent-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="min-h-[52px] w-full cursor-pointer appearance-none rounded-card border border-foreground/20 bg-card px-4 pr-11 text-body transition-colors duration-150 hover:border-foreground/35 focus:border-accent focus:outline-hidden focus:ring-2 focus:ring-ring/35"
            >
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
          </select>
        </Field>
      </div>

      <Field id="agent-desc" label="What does this agent do?" hint="At least 20 characters. Agents that proved their wallet and have a description appear in the marketplace.">
        <Input id="agent-desc" placeholder="Shown in the marketplace" value={desc} onChange={(e) => setDesc(e.target.value)} required minLength={20} />
      </Field>

      <div>
        <p className="text-body font-medium">
          Logo <span className="font-normal text-foreground/75">(optional)</span>
        </p>
        <div className="mt-2">
          <PictureDrop
            preview={logoUrl ? <img src={logoUrl} alt="Agent logo preview" className="h-[72px] w-[72px] shrink-0 rounded-card object-cover" /> : undefined}
            title={logoUrl ? 'Change the logo' : 'Upload a logo'}
            help="Press here or drop an image. Square works best; it is resized to 96px in your browser before anything is sent."
            onFile={onLogoPick}
          />
        </div>
        {logoErr && (
          <p role="alert" className="mt-2 text-small font-medium text-danger">
            {logoErr}
          </p>
        )}
        {logoUrl && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setLogoUrl(null)} className="-ml-3 mt-1">
            Remove the logo
          </Button>
        )}
      </div>

      <div role="group" aria-label="Card style">
        <p className="text-body font-medium">
          Card style <span className="font-normal text-foreground/75">(optional)</span>
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Choice on={cardStyle === undefined} onClick={() => setCardStyle(undefined)}>
            None
          </Choice>
          {CARD_STYLES.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setCardStyle(n)}
              aria-pressed={cardStyle === n}
              aria-label={`Card style ${n}`}
              className={`grid h-11 w-11 place-items-center rounded-full transition-shadow duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
                cardStyle === n ? 'shadow-[inset_0_0_0_3px_var(--foreground)]' : 'hover:shadow-[inset_0_0_0_2px_color-mix(in_srgb,var(--foreground)_35%,transparent)]'
              }`}
            >
              <span className="h-7 w-7 rounded-full" style={{ background: `var(--cat-${n})` }} aria-hidden="true" />
            </button>
          ))}
        </div>
        <p className="mt-2 text-small leading-snug text-foreground/75">The colour behind its picture on its public profile in the marketplace.</p>
      </div>
    </div>
  )
}
