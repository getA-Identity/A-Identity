import { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '../ui/button'
import { CHAINS } from '../../lib/chains'
import { cn } from '../../lib/utils'

/*
 * The logo and its files.
 *
 * The gradient mark is the logo. The one-colour cuts exist for places that cannot carry a
 * gradient; the file for each colour is rendered by scripts/gen-brand-logos.mjs, so the preview
 * and the download are the same file. A new live chain gets its cut by running that script
 * again, not by editing this page.
 */
const FORMS = [
  { name: 'Horizontal', on: 'light', img: '/brand/lockup-horizontal-full-ink.png', cls: 'max-h-16', w: 1812, h: 480 },
  { name: 'Horizontal, for dark', on: 'dark', img: '/brand/lockup-horizontal-full-cream.png', cls: 'max-h-16', w: 1812, h: 480 },
  { name: 'Mark', on: 'light', img: '/logo/mark-1024.png', cls: 'max-h-28', w: 1024, h: 1024 },
  { name: 'Stacked', on: 'light', img: '/brand/lockup-vertical-full-ink.png', cls: 'max-h-36', w: 1000, h: 1000 },
  { name: 'Stacked, for dark', on: 'dark', img: '/brand/lockup-vertical-full-cream.png', cls: 'max-h-36', w: 1000, h: 1000 },
] as const

const TINTS: readonly { key: string; name: string; hex: string }[] = [
  { key: 'ink', name: 'Ink', hex: '#192837' },
  { key: 'accent', name: 'Violet', hex: '#7342e2' },
  { key: 'cream', name: 'Cream', hex: '#f2f2ee' },
  ...CHAINS.filter((c) => c.status === 'live').map((c) => ({ key: c.id, name: c.shortName, hex: c.color })),
]

/** Perceived brightness: a light cut is shown on ink and a dark one on cream. */
const isLight = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150
}

export default function LogoDesk() {
  const [tint, setTint] = useState(TINTS[0])
  return (
    <div className="grid gap-5 lg:grid-cols-6">
      {FORMS.map((f, i) => (
        <a
          key={f.name}
          href={f.img}
          download
          className={cn(
            'group flex min-h-[230px] flex-col rounded-[32px] p-6 transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring',
            i < 2 ? 'lg:col-span-3 lg:min-h-[290px]' : 'lg:col-span-2',
            f.on === 'dark' ? 'bg-ink text-cream hover:bg-[#213549]' : 'bg-white text-ink ring-1 ring-ink/10 hover:bg-[#fbfbf9]',
          )}
        >
          <span className="grid flex-1 place-items-center px-4">
            <img src={f.img} alt={`A-Identity logo, ${f.name.toLowerCase()}`} loading="lazy" decoding="async" width={f.w} height={f.h} className={cn('h-auto w-auto max-w-full', f.cls)} />
          </span>
          <span className="flex items-center justify-between text-base font-medium">
            {f.name}
            <span className={cn('inline-flex items-center gap-2 text-[15px]', f.on === 'dark' ? 'text-cream/85' : 'text-ink/80')}>
              PNG <Download size={16} aria-hidden="true" />
            </span>
          </span>
        </a>
      ))}
      <div className={cn('flex flex-col rounded-[32px] p-6 transition-colors duration-200 sm:p-8 lg:col-span-6', isLight(tint.hex) ? 'bg-ink text-cream' : 'bg-white text-ink ring-1 ring-ink/10')}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2">
          <h3 className="text-2xl font-semibold tracking-[-0.02em]">In one colour</h3>
          <p className="max-w-[56ch] text-base opacity-80">For print, engraving and places that cannot carry the gradient. Next to a network, use the cut in that network&apos;s colour.</p>
        </div>
        <div className="grid place-items-center py-12">
          <img src={`/brand/lockup-horizontal-${tint.key}.png`} alt={`A-Identity logo in ${tint.name}`} width={1812} height={480} loading="lazy" decoding="async" className="h-auto max-h-20 w-auto max-w-full" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-5">
          <ul className="flex flex-wrap gap-1">
            {TINTS.map((t) => (
              <li key={t.key}>
                <button
                  type="button"
                  onClick={() => setTint(t)}
                  aria-pressed={t.key === tint.key}
                  aria-label={t.name}
                  title={t.name}
                  className="grid h-11 w-11 place-items-center rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]"
                >
                  <span className={cn('block h-7 w-7 rounded-full ring-1 ring-current/25', t.key === tint.key && 'outline-2 outline-offset-[3px] outline-current')} style={{ backgroundColor: t.hex }} />
                </button>
              </li>
            ))}
          </ul>
          <p className="flex flex-wrap items-center gap-x-5 text-[15px] font-medium">
            <span className="opacity-80">
              {tint.name} <span className="font-mono text-sm">{tint.hex}</span>
            </span>
            {(['mark', 'lockup-horizontal', 'lockup-vertical'] as const).map((k) => (
              <a key={k} href={`/brand/${k}-${tint.key}.png`} download className="inline-flex min-h-11 items-center underline underline-offset-4 hover:no-underline">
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
