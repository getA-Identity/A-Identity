import { localized, type BlogPost, type Lang } from '../../lib/blog'
import type { FooterCall } from '../sections/SiteFooter'

/** How the blog ends, on its list and under every post. */
export const CALL: Record<Lang, FooterCall> = {
  en: { title: 'Know who gets the money.', to: '/contact', label: 'Talk to us', second: { href: '/how-it-works', label: 'See how it works' } },
  tr: { title: 'Parayı kimin aldığını bilin.', to: '/contact', label: 'Bize yazın', second: { href: '/how-it-works', label: 'Nasıl çalıştığını görün' } },
}

/** The topics that exist in this language, so a Turkish reader is never offered an empty one. */
export const topicsOf = (posts: readonly BlogPost[], lang: Lang) => Array.from(new Set(posts.map((p) => localized(p, lang).chain)))
