import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Github, X } from 'lucide-react'
import DiscordIcon from '../icons/DiscordIcon'
import XIcon from '../icons/XIcon'
import LinkedInIcon from '../icons/LinkedInIcon'
import YouTubeIcon from '../icons/YouTubeIcon'
import { Lockup } from '../brand/Logo'
import ThemeToggle from '../ThemeToggle'
import { Button } from '../ui/button'
import { Coin } from './Rail'
import { Owl } from './Owl'
import { MENU_MAIN, MENU_MORE, SOCIALS, type NavLink } from '../../lib/brand'

/**
 * The menu: one full sheet of ink, the same on a phone and on a desktop.
 *
 * It is the browser's own modal dialog, so the keyboard stays inside it, Escape closes it and
 * the page behind it cannot be reached, without any code of ours for that. A token rolls up to
 * the link under the pointer or the focus: the same token that marks your place in the page.
 */
const SOCIAL = [
  { href: SOCIALS.x, label: 'A-Identity on X', Icon: XIcon },
  { href: SOCIALS.linkedin, label: 'A-Identity on LinkedIn', Icon: LinkedInIcon },
  { href: SOCIALS.youtube, label: 'A-Identity on YouTube', Icon: YouTubeIcon },
  { href: SOCIALS.discord, label: 'Join the A-Identity Discord', Icon: DiscordIcon },
  { href: SOCIALS.github, label: 'A-Identity on GitHub', Icon: Github },
]

function Small({ link, onNavigate }: { link: NavLink; onNavigate: () => void }) {
  const cls = 'inline-flex min-h-11 items-center gap-1.5 rounded-md text-[15px] text-cream/80 lg:min-h-10 transition-colors hover:text-cream focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]'
  return link.external ? (
    <a href={link.href} target="_blank" rel="noopener noreferrer" className={cls}>
      {link.label} <ArrowUpRight size={14} aria-hidden="true" className="text-cream/45" />
    </a>
  ) : (
    <Link to={link.href} onClick={onNavigate} className={cls}>
      {link.label}
    </Link>
  )
}

export default function SiteMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const { pathname } = useLocation()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      close.current?.focus()
      document.documentElement.style.overflow = 'hidden'
    } else if (!open && d.open) d.close()
    return () => {
      document.documentElement.style.overflow = ''
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-label="Site menu"
      onClose={onClose}
      className="site-menu m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto overscroll-contain bg-[#192837] p-0 text-cream"
    >
      {open && (
        <div className="relative flex min-h-full flex-col">
          <div className="mx-auto flex h-16 w-full max-w-[1400px] shrink-0 items-center justify-between px-5 sm:px-8">
            <Lockup height={40} on="dark" className="-ml-1" />
            <div className="flex items-center gap-1.5">
              <ThemeToggle className="text-cream hover:bg-white/10 hover:text-cream" />
              <button
                ref={close}
                type="button"
                onClick={onClose}
                className="inline-flex min-h-11 items-center gap-2.5 rounded-full pl-4 pr-1.5 text-[15px] font-medium transition-colors hover:bg-white/10 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]"
              >
                Close
                <span className="grid h-8 w-8 place-items-center rounded-full bg-white/10">
                  <X size={17} aria-hidden="true" />
                </span>
              </button>
            </div>
          </div>

          <div className="mx-auto grid w-full max-w-[1400px] flex-1 content-center gap-x-16 gap-y-12 px-5 pb-10 pt-6 sm:px-8 lg:grid-cols-[1.15fr_1fr]">
            <nav aria-label="Pages">
              <ul>
                {MENU_MAIN.map((l, i) => (
                  <li key={l.label} className="site-menu-item" style={{ animationDelay: `${60 + i * 45}ms` }}>
                    <Link
                      to={l.href}
                      onClick={onClose}
                      aria-current={pathname === l.href ? 'page' : undefined}
                      className="group flex items-center rounded-xl py-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff] sm:py-2.5"
                    >
                      <span className="relative w-0 overflow-visible transition-[width] duration-300 ease-[var(--ease-enter)] group-hover:w-[3.75rem] group-focus-visible:w-[3.75rem] group-aria-[current=page]:w-[3.75rem] motion-reduce:transition-none">
                        <Coin
                          size={40}
                          className="absolute -top-5 left-0 h-10 w-10 max-w-none opacity-0 transition-[opacity,rotate,translate] duration-300 ease-[var(--ease-enter)] [rotate:-200deg] [translate:-28px_0] group-hover:opacity-100 group-hover:[rotate:0deg] group-hover:[translate:0_0] group-focus-visible:opacity-100 group-focus-visible:[rotate:0deg] group-focus-visible:[translate:0_0] group-aria-[current=page]:opacity-100 group-aria-[current=page]:[rotate:0deg] group-aria-[current=page]:[translate:0_0]"
                        />
                      </span>
                      <span className="flex flex-wrap items-baseline gap-x-4">
                        <span className="text-[clamp(1.9rem,1.2rem+3vw,3.5rem)] font-semibold leading-[1.12] tracking-[-0.03em]">{l.label}</span>
                        <span className="text-[15px] text-cream/70">{l.desc}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="grid grid-cols-2 content-start gap-x-8 gap-y-8 sm:grid-cols-4 lg:grid-cols-2 lg:pt-3">
              {MENU_MORE.map((g) => (
                <div key={g.label}>
                  <h2 className="text-sm font-medium text-cream/65">{g.label}</h2>
                  <ul className="mt-1.5">
                    {g.items.map((l) => (
                      <li key={l.label}>
                        <Small link={l} onNavigate={onClose} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>

          <div className="relative shrink-0">
            <div className="mx-auto flex w-full max-w-[1400px] items-end justify-between gap-6 px-5 sm:px-8">
              <div className="flex flex-wrap items-center gap-3 pb-6">
                <Button asChild>
                  <Link to="/login" onClick={onClose}>
                    Sign in
                  </Link>
                </Button>
                <span className="flex items-center gap-1">
                  {SOCIAL.map(({ href, label, Icon }) => (
                    <a
                      key={label}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={label}
                      className="grid h-11 w-11 place-items-center rounded-full text-cream/70 transition-colors hover:bg-white/10 hover:text-cream focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]"
                    >
                      <Icon size={18} />
                    </a>
                  ))}
                </span>
              </div>
              <span className="relative hidden h-[150px] w-[190px] shrink-0 overflow-hidden sm:block">
                <span className="absolute left-1/2 top-[6px] h-[190px] w-[190px] -translate-x-1/2 rounded-full bg-cream" />
                <Owl pose="neutral" width={158} decorative className="absolute bottom-[-3px] left-1/2 -translate-x-1/2" />
              </span>
            </div>
            <div aria-hidden="true" className="rail [--rail-cast:transparent] [--rail-h:14px]" />
          </div>
        </div>
      )}
    </dialog>
  )
}
