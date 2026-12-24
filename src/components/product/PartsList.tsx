import { STATIONS } from './stations'

/** The four stations once more, with the exact names of the pieces and standards behind each. For developers. */
export default function PartsList() {
  return (
    <div>
      {STATIONS.map((s) => (
        <section key={s.id} className="border-t border-border py-8">
          <h3 className="text-sub font-semibold text-foreground">Behind {s.name.toLowerCase()}</h3>
          <dl className="mt-5 grid gap-x-[var(--gap)] gap-y-6 md:grid-cols-3">
            {s.parts.map((p) => (
              <div key={p.name}>
                <dt className="text-body font-semibold text-foreground">{p.name}</dt>
                <dd className="mt-1 text-small">{p.text}</dd>
                <dd className="mt-1 font-mono text-tiny text-foreground/75">{p.meta}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 font-mono text-tiny text-foreground/75">{s.ref}</p>
        </section>
      ))}
    </div>
  )
}
