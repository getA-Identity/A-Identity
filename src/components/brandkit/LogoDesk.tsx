import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '../ui/button'
import { nth } from '../site/Band'
import { Named } from '../company/Named'
import { CHAINS } from '../../lib/chains'
import { cn } from '../../lib/utils'

/*
 * The logo and its files.
 *
 * The gradient mark is the logo. The one-colour cuts exist for places that cannot carry a
 * gradient; the file for each colour is rendered by scripts/gen-brand-logos.mjs. A new live chain
 * gets its cut by running that script again, not by editing this page. On a dark ground the left
 * leg of the gradient mark is lost, so there the light cut is the logo, here as in our own bar.
 *
 * A download is the full PNG. What is drawn here is a small copy of the same file where there is
 * one, because the large ones weigh up to 360 KB each. Every tile keeps the ground its file was
 * made for in every theme: a logo for a light place cannot be judged on a dark one.
 */
const FORMS = [
  { name: 'Horizontal', on: 'light', file: '/brand/lockup-horizontal-full-ink.png', show: '/brand/lockup-horizontal-full-ink-160.webp', cls: 'max-h-20', w: 607, h: 160 },
  { name: 'Horizontal, for dark', on: 'dark', file: '/brand/lockup-horizontal-cream.png', show: '/brand/lockup-horizontal-cream-160.webp', cls: 'max-h-20', w: 607, h: 160 },
  { name: 'Mark', on: 'light', file: '/logo/mark-1024.png', show: '/logos/mark-256.webp', cls: 'max-h-24', w: 256, h: 256 },
  { name: 'Stacked', on: 'light', file: '/brand/lockup-vertical-full-ink.png', show: '/logos/lockup-vertical-full-ink-400.webp', cls: 'max-h-28', w: 400, h: 427 },
  { name: 'Stacked, for dark', on: 'dark', file: '/brand/lockup-vertical-cream.png', show: '/logos/lockup-vertical-cream-400.webp', cls: 'max-h-28', w: 400, h: 427 },
] as const

const TINTS: readonly { key: string; name: string; hex: string }[] = [
  { key: 'ink', name: 'Ink', hex: '#192837' },
  { key: 'accent', name: 'Violet', hex: '#7342e2' },
  { key: 'cream', name: 'Cream', hex: '#f2f2ee' },
  ...CHAINS.filter((c) => c.status === 'live').map((c) => ({ key: c.id, name: c.shortName.replace(' Mainnet', ''), hex: c.color })),
]

/** Perceived brightness: a light cut is shown on ink and a dark one on cream. */
const isLight = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150
}

export default function LogoDesk() {
  const [tint, setTint] = useState(TINTS[0])
  return (
    <div className="grid gap-[var(--gap)] lg:grid-cols-6">
      {FORMS.map((f, i) => (
        <a
          key={f.name}
          href={f.file}
          download
          style={nth(i < 2 ? i : i - 2)}
          className={cn(
            'rise block-hit group flex min-h-[210px] sm:min-h-[260px] flex-col rounded-panel p-6 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:p-8',
            i < 2 ? 'lg:col-span-3 lg:min-h-[320px]' : 'lg:col-span-2',
            f.on === 'dark' ? 'specimen-dark' : 'specimen-light',
          )}
        >
          <span className="grid flex-1 place-items-center px-4">
            <img src={f.show} alt={`A-Identity logo, ${f.name.toLowerCase()}`} loading="lazy" decoding="async" width={f.w} height={f.h} className={cn('block-pic h-auto w-auto max-w-full', f.cls)} />
          </span>
          <span className="flex items-center justify-between gap-4 text-body font-medium">
            {f.name}
            <span className="inline-flex items-center gap-2 text-small">
              PNG <Download size={16} aria-hidden="true" className="transition-[translate] duration-200 group-hover:translate-y-[3px] motion-reduce:transition-none" />
            </span>
          </span>
        </a>
      ))}
      <div className={cn('rise flex flex-col rounded-panel p-6 transition-colors duration-300 sm:p-8 lg:col-span-6', isLight(tint.hex) ? 'specimen-dark' : 'specimen-light')}>
        <div className="grid gap-x-[var(--gap)] gap-y-2 lg:grid-cols-2">
          <h3 className="text-title font-semibold">In one colour</h3>
          <p className="max-w-[56ch] text-small opacity-80">For print, engraving and places that cannot carry the gradient. Next to a network, use the cut in that network&apos;s colour.</p>
        </div>
        <div className="grid min-h-[200px] place-items-center py-10">
          <img key={tint.key} src={`/brand/lockup-horizontal-${tint.key}.png`} alt={`A-Identity logo in ${tint.name}`} width={1820} height={480} loading="lazy" decoding="async" className="h-auto max-h-24 w-auto max-w-full" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-5">
          <ul className="-ml-2 flex flex-wrap gap-1">
            {TINTS.map((t) => (
              <li key={t.key}>
                <button
                  type="button"
                  onClick={() => setTint(t)}
                  aria-pressed={t.key === tint.key}
                  aria-label={t.name}
                  title={t.name}
                  data-names={t.name === 'Robinhood Chain' || undefined}
                  className="grid h-11 w-11 cursor-pointer place-items-center rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-current"
                >
                  <span className={cn('block h-7 w-7 rounded-full ring-1 ring-current/25 transition-[scale] duration-200 hover:scale-110 motion-reduce:transition-none', t.key === tint.key && 'outline-2 outline-offset-[3px] outline-current')} style={{ backgroundColor: t.hex }} />
                </button>
              </li>
            ))}
          </ul>
          <p className="flex flex-wrap items-center gap-x-5 text-small font-medium">
            <span className="opacity-80">
              <Named text={tint.name} /> <span className="font-mono text-tiny">{tint.hex}</span>
            </span>
            {(['mark', 'lockup-horizontal', 'lockup-vertical'] as const).map((k) => (
              <a key={k} href={`/brand/${k}-${tint.key}.png`} download className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-current">
                {k === 'mark' ? 'Mark' : k === 'lockup-horizontal' ? 'Horizontal' : 'Stacked'}
              </a>
            ))}
          </p>
        </div>
      </div>
      <div className="lg:col-span-6">
        <Button asChild size="lg">
          <a href="/brand/a-identity-logo-kit.zip" download>
            <Download size={18} aria-hidden="true" /> All logo files, one zip
          </a>
        </Button>
      </div>
    </div>
  )
}
