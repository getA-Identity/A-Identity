import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Github } from 'lucide-react'
import DiscordIcon from '../icons/DiscordIcon'
import XIcon from '../icons/XIcon'
import LinkedInIcon from '../icons/LinkedInIcon'
import YouTubeIcon from '../icons/YouTubeIcon'
import { Button } from '../ui/button'
import MoodPicker from './MoodPicker'
import { Coin } from './Rail'
import { useGlide } from './useGlide'
import { openFeedback } from '../../lib/feedback'
import { MENU_MAIN, MENU_MORE, SOCIALS, type NavLink } from '../../lib/brand'

/**
 * What the bar holds when it is open: five pages with the reason to go there, everything else
 * the site has in four short lists, and the five moods. The bar around it (SiteHeader) opens and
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
  // Close together for a mouse in a wide window, a full 44 px for a finger at any width.
  const cls = `inline-flex min-h-11 min-w-11 items-center gap-1 rounded-md pr-2 text-[15px] text-foreground/75 transition-colors duration-150 hover:text-foreground md:pointer-fine:min-h-[34px] ${ring}`
  if (link.feedback)
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          // The menu closes under the dialog and takes this line with it, so the focus goes back
          // to the button that opens the menu.
          onFollow()
          openFeedback(document.querySelector<HTMLElement>('[aria-controls="site-menu"]'))
        }}
        className={`cursor-pointer ${cls}`}
      >
        {link.label}
      </button>
    )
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

export default function SiteMenu({ onFollow }: { onFollow: () => void }) {
  const { pathname } = useLocation()
  const { row, light, follow } = useGlide<HTMLUListElement, HTMLLIElement>(pathname)

  return (
    <div className="bar-menu no-scrollbar">
      <div className="bar-menu-in px-2 pb-2 pt-1.5">
        <div className="grid gap-x-6 md:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:gap-x-8">
          <nav aria-label="Pages">
            <ul ref={row} className="relative" {...follow}>
              <li ref={light} aria-hidden="true" className="glide !rounded-[18px]" />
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
                    <li key={l.label} className={l.feedback ? 'md:hidden' : undefined}>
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
            <MoodPicker className="-ml-0.5" />
            {/* Between a phone and a wide window the bar has no room for it. */}
            <Link to="/login" onClick={onFollow} className="bar-link max-md:hidden min-[1120px]:hidden pointer-coarse:min-h-11">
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
                className={`grid h-11 w-10 place-items-center pointer-coarse:w-11 rounded-full text-foreground/65 transition-colors duration-150 hover:text-foreground ${ring}`}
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
