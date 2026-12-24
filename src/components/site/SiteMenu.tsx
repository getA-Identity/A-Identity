import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Github, Moon, Sun } from 'lucide-react'
import DiscordIcon from '../icons/DiscordIcon'
import XIcon from '../icons/XIcon'
import LinkedInIcon from '../icons/LinkedInIcon'
import YouTubeIcon from '../icons/YouTubeIcon'
import { useTheme } from '../ThemeProvider'
import { Button } from '../ui/button'
import { Coin } from './Rail'
import { useGlide } from './useGlide'
import { MENU_MAIN, MENU_MORE, SOCIALS, type NavLink } from '../../lib/brand'

/**
 * What the bar holds when it is open: five pages with the reason to go there, everything else
 * the site has in four short lists, and the light. The bar around it (SiteHeader) opens and
 * closes; this is only what is inside.
 */
const SOCIAL = [
  { href: SOCIALS.x, label: 'A-Identity on X', Icon: XIcon },
  { href: SOCIALS.linkedin, label: 'A-Identity on LinkedIn', Icon: LinkedInIcon },
  { href: SOCIALS.youtube, label: 'A-Identity on YouTube', Icon: YouTubeIcon },
  { href: SOCIALS.discord, label: 'Join the A-Identity Discord', Icon: DiscordIcon },
  { href: SOCIALS.github, label: 'A-Identity on GitHub', Icon: Github },
]

const ring = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

function Small({ link, onFollow }: { link: NavLink; onFollow: () => void }) {
  const cls = `inline-flex min-h-10 items-center gap-1 rounded-md pr-2 text-[15px] text-foreground/75 transition-colors duration-150 hover:text-foreground md:min-h-[34px] ${ring}`
  return link.external ? (
    <a href={link.href} target="_blank" rel="noopener noreferrer" className={cls}>
      {link.label} <ArrowUpRight size={14} aria-hidden="true" className="text-foreground/45" />
    </a>
  ) : (
    <Link to={link.href} onClick={onFollow} className={cls}>
      {link.label}
    </Link>
  )
}

/** Light or dark, as two words you can read instead of one picture you have to guess. */
function Light() {
  const { theme, setTheme } = useTheme()
  const { row, light, follow } = useGlide<HTMLDivElement>(theme)
  return (
    <div ref={row} role="group" aria-label="Colours" className="relative flex" {...follow}>
      <span ref={light} aria-hidden="true" className="glide" />
      {(
        [
          ['light', 'Light', Sun],
          ['dark', 'Dark', Moon],
        ] as const
      ).map(([t, word, Icon]) => (
        <button
          key={t}
          type="button"
          data-glide
          aria-pressed={theme === t}
          aria-current={theme === t || undefined}
          onClick={() => setTheme(t)}
          className={`relative inline-flex min-h-10 items-center gap-2 rounded-full px-3.5 text-[15px] transition-colors duration-150 hover:text-foreground ${theme === t ? 'text-foreground' : 'text-foreground/70'} ${ring}`}
        >
          <Icon size={16} aria-hidden="true" />
          {word}
        </button>
      ))}
    </div>
  )
}

export default function SiteMenu({ onFollow }: { onFollow: () => void }) {
  const { pathname } = useLocation()
  const { row, light, follow } = useGlide<HTMLUListElement>(pathname)

  return (
    <div className="bar-menu no-scrollbar">
      <div className="bar-menu-in px-2 pb-2 pt-1.5">
        <div className="grid gap-x-6 md:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:gap-x-8">
          <nav aria-label="Pages">
            <ul ref={row} className="relative" {...follow}>
              <span ref={light} aria-hidden="true" className="glide !rounded-[18px]" />
              {MENU_MAIN.map((l) => (
                <li key={l.label}>
                  <Link
                    to={l.href}
                    data-glide
                    onClick={onFollow}
                    aria-current={pathname === l.href ? 'page' : undefined}
                    className={`menu-row relative flex min-h-[60px] items-center justify-between gap-4 rounded-[18px] px-3 py-2 md:min-h-[70px] lg:pr-4 ${ring}`}
                  >
                    <span>
                      <span className="block text-[22px] font-semibold leading-tight tracking-[-0.025em] md:text-[25px]">{l.label}</span>
                      <span className="mt-0.5 block text-[15px] leading-snug text-foreground/70">{l.desc}</span>
                    </span>
                    <Coin size={34} className="coin-in h-[34px] w-[34px] shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="mt-3 grid grid-cols-2 gap-2 px-1 md:hidden">
            <Button asChild>
              <Link to="/contact" onClick={onFollow}>
                Talk to us
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to="/login" onClick={onFollow}>
                Sign in
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-2 content-start gap-x-6 gap-y-5 px-3 pb-2 pt-6 md:gap-x-3 md:gap-y-6 md:pt-4 lg:gap-x-6">
            {MENU_MORE.map((g) => (
              <div key={g.label}>
                <h2 className="text-sm font-medium text-foreground/65">{g.label}</h2>
                <ul className="mt-1">
                  {g.items.map((l) => (
                    <li key={l.label}>
                      <Small link={l} onFollow={onFollow} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div aria-hidden="true" className="mx-3 mt-4 h-px bg-foreground/10" />
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 pt-2">
          <span className="flex items-center">
            <Light />
            {/* Between a phone and a wide window the bar has no room for it. */}
            <Link to="/login" onClick={onFollow} className="bar-link max-md:hidden lg:hidden">
              Sign in
            </Link>
          </span>
          <span className="flex items-center">
            {SOCIAL.map(({ href, label, Icon }) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                className={`grid h-11 w-10 place-items-center rounded-full text-foreground/65 transition-colors duration-150 hover:text-foreground ${ring}`}
              >
                <Icon size={17} />
              </a>
            ))}
          </span>
        </div>
      </div>
    </div>
  )
}
