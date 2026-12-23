import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Github } from 'lucide-react'
import { animate, motion, useInView, useMotionValue, useReducedMotion } from 'framer-motion'
import { Lockup } from '../brand/Logo'
import DiscordIcon from '../icons/DiscordIcon'
import XIcon from '../icons/XIcon'
import LinkedInIcon from '../icons/LinkedInIcon'
import YouTubeIcon from '../icons/YouTubeIcon'
import { Owl } from '../site/Owl'
import { Coin, Rail } from '../site/Rail'
import { Button } from '../ui/button'
import { Ring } from '../site/Ring'
import { APP_NAME, ASK_AI_LINKS, FOOTER_COLUMNS, SOCIALS, type FooterLink } from '../../lib/brand'
import { MEMBERSHIPS } from '../../lib/memberships'
import { DUR, EASE_GLIDE, driven } from '../../lib/motion'
import { cn } from '../../lib/utils'

/**
 * The end of the line: the footer is the gate.
 *
 * It is the same ink block as the one in the picture, drawn wide enough to hold the links, with
 * the round window on the rail and the owl on top looking down at what arrives. When a visitor
 * reaches it, the token rolls into the window once and the ring turns green: the page has been
 * read. Under it, on the floor, the legal lines.
 */
const SOCIAL_LINKS = [
  { key: 'x', href: SOCIALS.x, label: 'A-Identity on X', Icon: XIcon },
  { key: 'linkedin', href: SOCIALS.linkedin, label: 'A-Identity on LinkedIn', Icon: LinkedInIcon },
  { key: 'youtube', href: SOCIALS.youtube, label: 'A-Identity on YouTube', Icon: YouTubeIcon },
  { key: 'discord', href: SOCIALS.discord, label: 'Join the A-Identity Discord', Icon: DiscordIcon },
  { key: 'github', href: SOCIALS.github, label: 'A-Identity on GitHub', Icon: Github },
] as const

const onInk = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]'

function FooterItem({ link }: { link: FooterLink }) {
  const className = cn('inline-flex min-h-11 items-center rounded-md text-[15px] text-cream/80 sm:min-h-9 transition-colors hover:text-cream', onInk)
  return link.external ? (
    <a href={link.href} target="_blank" rel="noopener noreferrer" className={className}>
      {link.label}
    </a>
  ) : (
    <Link to={link.href} className={className}>
      {link.label}
    </Link>
  )
}

/** The window: the token arrives once, when the visitor does. */
function Arrival() {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useInView(ref, { once: true, amount: 0.55 })
  const reduced = useReducedMotion() ?? false
  const x = useMotionValue(0)
  const rotate = useMotionValue(0)
  const [lit, setLit] = useState(false)

  useEffect(() => {
    if (reduced || driven()) return
    if (!seen) {
      // Out of the window, waiting behind the block, long before anyone is here to see it go.
      x.set(-130)
      rotate.set(-150)
      return
    }
    const roll = animate(x, 0, { duration: DUR.scene, ease: EASE_GLIDE })
    const spin = animate(rotate, 0, { duration: DUR.scene, ease: EASE_GLIDE })
    const light = window.setTimeout(() => setLit(true), (DUR.scene + 0.15) * 1000)
    return () => {
      roll.stop()
      spin.stop()
      window.clearTimeout(light)
    }
  }, [seen, reduced, x, rotate])

  return (
    <div ref={ref} aria-hidden="true" className="relative w-full">
      <Ring tone={lit ? 'ok' : 'violet'} tones={['violet', 'ok']} sizes="300px">
        <motion.span className="absolute left-[9.5%] top-[9.5%] block h-[81%] w-[81%]" style={{ x: x, rotate, opacity: 1 }}>
          <Coin size={190} className="h-full w-full" />
        </motion.span>
      </Ring>
    </div>
  )
}

/** The last word of a page, said by the owl on top of the gate: its wing points at the button. */
export type FooterCall = {
  title: string
  /** One sentence under the button. */
  text?: string
  to: string
  label: string
  /** A second, quieter way to do the same thing. */
  second?: { href: string; label: string; external?: boolean }
}

function Call({ call }: { call: FooterCall }) {
  return (
    <div className="footer-call mx-auto max-w-[1240px] px-3 sm:px-8">
      <div className="footer-call-head">
        <h2 className="max-w-[15ch] text-[clamp(2.125rem,1.2rem+3.1vw,4rem)] font-semibold leading-[1.02] tracking-[-0.036em]">{call.title}</h2>
      </div>
      <div className="footer-call-owl">
        <span aria-hidden="true" className="absolute bottom-[6%] left-[-6%] hidden aspect-square w-[92%] rounded-full bg-disc dark:block" />
        <Owl pose="pointing" decorative className="w-full" />
      </div>
      <div className="footer-call-act">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* Beside the owl on a phone there is room for about 14 letters: a longer label wraps. */}
          <Button asChild size="lg" className="max-sm:whitespace-normal max-sm:px-6 max-sm:text-center max-sm:leading-tight">
            <Link to={call.to}>{call.label}</Link>
          </Button>
          {call.second &&
            (call.second.external ? (
              <Button asChild size="lg" variant="ghost" className="hidden sm:inline-flex">
                <a href={call.second.href} target="_blank" rel="noopener noreferrer">
                  {call.second.label}
                </a>
              </Button>
            ) : (
              <Button asChild size="lg" variant="ghost" className="hidden sm:inline-flex">
                <Link to={call.second.href}>{call.second.label}</Link>
              </Button>
            ))}
        </div>
        {call.text && <p className="footer-call-text max-w-[40ch] text-[17px] leading-normal text-foreground/75">{call.text}</p>}
      </div>
    </div>
  )
}

export default function SiteFooter({ owl = true, call }: { owl?: boolean; call?: FooterCall }) {
  return (
    <footer className="relative w-full overflow-x-clip bg-background text-foreground print:hidden">
      <div className={cn('relative mx-auto max-w-[1400px] px-3 sm:px-6', call ? 'pt-20 sm:pt-28' : owl ? 'pt-[210px] sm:pt-[262px]' : 'pt-12')}>
        {call && <Call call={call} />}
        <div className="relative">
          {owl && !call && (
            <div className="pointer-events-none absolute right-[18px] w-[230px] sm:right-[5%] sm:w-[280px]" style={{ bottom: 'calc(100% - 13px)' }}>
              <span aria-hidden="true" className="absolute bottom-[-12%] left-1/2 hidden aspect-square w-[92%] -translate-x-1/2 rounded-full bg-disc dark:block" />
              <Owl pose="down" decorative className="z-[2] w-full" />
            </div>
          )}
        <div className="footer-block relative overflow-hidden rounded-t-[36px] bg-block text-cream sm:rounded-t-[52px]">
          <div className="grid gap-x-14 gap-y-12 px-6 pt-12 sm:px-12 sm:pt-16 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1.6fr)_300px]">
            <div className="lg:pb-16">
              <Lockup height={46} on="dark" className="-ml-1.5" />
              <p className="mt-4 max-w-[26ch] text-lg leading-snug text-cream/85">We check who gets paid, before your AI agent pays.</p>
              <div className="-ml-3 mt-6 flex items-center">
                {SOCIAL_LINKS.map(({ key, href, label, Icon }) => (
                  <a
                    key={key}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    title={label}
                    className={cn('grid h-11 w-11 place-items-center rounded-full text-cream/70 transition-colors hover:bg-white/10 hover:text-cream', onInk)}
                  >
                    <Icon size={19} />
                  </a>
                ))}
              </div>
            </div>

            <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:pb-16">
              {FOOTER_COLUMNS.map((col) => (
                <div key={col.title}>
                  <h3 className="text-sm font-medium text-cream/65">{col.title}</h3>
                  <ul className="mt-2">
                    {col.links.map((l) => (
                      <li key={l.label}>
                        <FooterItem link={l} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>

            <div className="mx-auto -mb-[3.2%] w-[240px] self-end lg:w-full">
              <Arrival />
            </div>
          </div>
        </div>
        </div>
      </div>

      <Rail height={24} />

      {/* The right-hand room is the feedback button's: it sits in that corner of the window. */}
      <div className="mx-auto flex max-w-[1400px] flex-col gap-x-10 gap-y-3 px-6 pb-24 pt-10 text-sm text-foreground/75 sm:px-12 lg:flex-row lg:flex-wrap lg:pb-10 lg:pr-[120px]">
        <p>
          © {new Date().getFullYear()} {APP_NAME}
        </p>
        {MEMBERSHIPS.length > 0 && (
          <p>
            Member of{' '}
            {MEMBERSHIPS.map((m) => (
              <a key={m.id} href={m.href} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">
                {m.org} {m.program}
              </a>
            ))}
          </p>
        )}
        <p>
          For agents:{' '}
          <a href="/.well-known/ai-agent-manifest.json" className="underline-offset-4 hover:text-foreground hover:underline">
            machine-readable manifest
          </a>
        </p>
        <p className="flex flex-wrap gap-x-3 gap-y-1">
          <span>Ask an AI about us:</span>
          {ASK_AI_LINKS.map(({ key, label, href }) => (
            <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">
              {label}
            </a>
          ))}
        </p>
        <p className="w-full">Other names and logos on this site belong to their owners. Naming a network does not mean it endorses us.</p>
      </div>
    </footer>
  )
}
