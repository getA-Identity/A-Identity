import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Github } from 'lucide-react'
import { animate, motion, useInView, useMotionValue, useReducedMotion } from 'framer-motion'
import { Lockup } from '../brand/Logo'
import DiscordIcon from '../icons/DiscordIcon'
import XIcon from '../icons/XIcon'
import LinkedInIcon from '../icons/LinkedInIcon'
import YouTubeIcon from '../icons/YouTubeIcon'
import { Owl } from '../site/Owl'
import { Coin, Rail, RunRail } from '../site/Rail'
import { Button } from '../ui/button'
import { Words } from '../ui/display'
import { Ring } from '../site/Ring'
import { APP_NAME, ASK_AI_LINKS, FOOTER_COLUMNS, SOCIALS, type FooterLink } from '../../lib/brand'
import { MEMBERSHIPS } from '../../lib/memberships'
import { DUR, EASE_GLIDE, driven } from '../../lib/motion'
import { cn } from '../../lib/utils'

/**
 * The end of the line: the footer is the gate, as wide as the window.
 *
 * A page ends with one thing to do, said by the owl on a violet floor: its wing points at the
 * button. A page that has just shown an owl says it in words alone (owl={false}). Under it, on ink, stand the links, on the same twelve columns as the page, and the
 * gate's round window. When a visitor reaches it, the token rolls into the window once and the
 * ring turns green: the page has been read.
 */
const SOCIAL_LINKS = [
  { key: 'x', href: SOCIALS.x, label: 'A-Identity on X', Icon: XIcon },
  { key: 'linkedin', href: SOCIALS.linkedin, label: 'A-Identity on LinkedIn', Icon: LinkedInIcon },
  { key: 'youtube', href: SOCIALS.youtube, label: 'A-Identity on YouTube', Icon: YouTubeIcon },
  { key: 'discord', href: SOCIALS.discord, label: 'Join the A-Identity Discord', Icon: DiscordIcon },
  { key: 'github', href: SOCIALS.github, label: 'A-Identity on GitHub', Icon: Github },
] as const

const onInk = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]'
const legal = `rounded-sm underline-offset-4 hover:text-foreground hover:underline ${onInk}`

function FooterItem({ link }: { link: FooterLink }) {
  const className = cn('inline-flex min-h-11 items-center rounded-md text-small text-foreground/80 sm:min-h-9 transition-colors hover:text-foreground', onInk)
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

/** The last word of a page, said by the owl on the footer: its wing points at the button. */
export type FooterCall = {
  title: string
  /** One sentence under the button. */
  text?: string
  to: string
  label: string
  /** A second, quieter way to do the same thing. */
  second?: { href: string; label: string; external?: boolean }
}

function Call({ call, owl }: { call: FooterCall; owl: boolean }) {
  // Without the owl the second way has an edge of its own, so the two line up where they stack.
  const second = { size: 'lg', variant: owl ? 'ghost' : 'outline', className: owl ? 'hidden sm:inline-flex' : 'max-sm:px-6' } as const
  return (
    <section aria-label="Next" className={cn('footer-end tone tone-violet relative overflow-x-clip pt-[var(--band)]', !owl && 'footer-end-plain')}>
      <div className="frame">
        <div className="footer-call">
          <div className="footer-call-head">
            <h2 className="words max-w-[15ch] text-display font-semibold [text-wrap:balance]">
              <Words text={call.title} />
            </h2>
          </div>
          {owl && (
            <div className="footer-call-owl rise">
              <Owl pose="pointing" decorative className="w-full" />
            </div>
          )}
          <div className="footer-call-act">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {/* Beside the owl on a phone there is room for about 14 letters: a longer label wraps. */}
              <Button asChild size="lg" className={cn('max-sm:px-6', owl && 'max-sm:whitespace-normal max-sm:text-center max-sm:leading-tight max-[359px]:min-w-[118px] max-[359px]:!px-3.5')}>
                <Link to={call.to}>
                  {call.label}
                  <ArrowRight size={18} aria-hidden="true" className={cn(owl && 'max-sm:hidden')} />
                </Link>
              </Button>
              {call.second &&
                (call.second.external ? (
                  <Button asChild {...second}>
                    <a href={call.second.href} target="_blank" rel="noopener noreferrer">
                      {call.second.label}
                    </a>
                  </Button>
                ) : (
                  <Button asChild {...second}>
                    <Link to={call.second.href}>{call.second.label}</Link>
                  </Button>
                ))}
            </div>
            {call.text && <p className="footer-call-text max-w-[40ch] text-body text-foreground/85">{call.text}</p>}
          </div>
        </div>
      </div>
      <RunRail height={24} className="footer-end-rail" />
    </section>
  )
}

/**
 * `call` ends the page with one action. `owl={false}` leaves the bird out, with a call and
 * without one: for a page that has the same owl on its stage or right above.
 */
export default function SiteFooter({ owl = true, call }: { owl?: boolean; call?: FooterCall }) {
  return (
    <footer className="relative w-full overflow-x-clip text-foreground print:hidden">
      {call ? (
        <Call call={call} owl={owl} />
      ) : (
        <div className={cn('relative', !owl && 'footer-bare')}>
          {owl && (
            <div className="frame flex justify-end pt-10">
              <span className="relative -mb-[3px] block w-[220px] sm:w-[280px]">
                <span aria-hidden="true" className="absolute bottom-0 left-1/2 hidden aspect-[1/0.9] w-[92%] -translate-x-1/2 overflow-hidden dark:block">
                  <span className="absolute inset-x-0 top-0 aspect-square rounded-full bg-disc" />
                </span>
                <Owl pose="down" decorative className="z-[2] w-full" />
              </span>
            </div>
          )}
          <RunRail height={24} />
        </div>
      )}

      <div className="tone tone-ink relative overflow-hidden">
        <div className="frame relative">
          <div className="grid-12 pt-14 sm:pt-20">
            <div className="lg:col-span-4">
              <Lockup height={46} on="colour" className="-ml-1.5" />
              <p className="mt-5 max-w-[24ch] text-lead leading-snug text-foreground/85">Before an agent pays, we check who gets the money.</p>
              <div className="-ml-3 mt-6 flex items-center">
                {SOCIAL_LINKS.map(({ key, href, label, Icon }) => (
                  <a
                    key={key}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    title={label}
                    className={cn('grid h-11 w-11 place-items-center rounded-full text-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground', onInk)}
                  >
                    <Icon size={19} />
                  </a>
                ))}
              </div>
            </div>

            <nav aria-label="Footer" className="grid grid-cols-2 gap-x-[var(--gap)] gap-y-8 sm:grid-cols-3 lg:col-span-6 lg:pb-16">
              {FOOTER_COLUMNS.map((col) => (
                <div key={col.title}>
                  <h3 className="text-small font-medium text-foreground/65">{col.title}</h3>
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

            <div className="flex items-end justify-end lg:col-span-2">
              <div className="w-[200px] lg:w-full lg:shrink-0 xl:-ml-10 xl:w-[208px]">
                <Arrival />
              </div>
            </div>
          </div>
        </div>
        <div className="relative z-[1] mt-[-9px]">
          <Rail height={20} />
        </div>
        {/* The right-hand room is the feedback button's: it sits in that corner of the window. */}
        <div className="frame">
          <div className="flex flex-col gap-x-10 gap-y-3 pb-24 pt-9 text-small text-foreground/75 lg:flex-row lg:flex-wrap lg:pb-10 lg:pr-[88px]">
            <p>
              © {new Date().getFullYear()} {APP_NAME}
            </p>
            {MEMBERSHIPS.length > 0 && (
              <p>
                Member of{' '}
                {MEMBERSHIPS.map((m) => (
                  <a key={m.id} href={m.href} target="_blank" rel="noopener noreferrer" className={legal}>
                    {m.org} {m.program}
                  </a>
                ))}
              </p>
            )}
            <p>
              <a href="/.well-known/ai-agent-manifest.json" className={legal}>
                For AI readers
              </a>
            </p>
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              <span>Ask an AI about us:</span>
              {ASK_AI_LINKS.map(({ key, label, href }) => (
                <a key={key} href={href} target="_blank" rel="noopener noreferrer" className={legal}>
                  {label}
                </a>
              ))}
            </p>
            <p className="w-full">Other names and logos on this site belong to their owners. Naming a network does not mean it endorses us.</p>
          </div>
        </div>
      </div>
    </footer>
  )
}
