import { localized, type BlogPost, type Lang } from '../../lib/blog'
import type { FooterCall } from '../sections/SiteFooter'

/** How the blog ends, on its list and under every post. */
export const CALL: Record<Lang, FooterCall> = {
  en: { title: 'Check before you pay.', to: '/check', label: 'Check now', second: { href: '/login', label: 'Get your Agent ID' } },
  tr: { title: 'Ödemeden önce kontrol edin.', to: '/check', label: 'Kontrol edin', second: { href: '/login', label: 'Ajan kimliği alın' } },
}

/** The topics that exist in this language, so a Turkish reader is never offered an empty one. */
export const topicsOf = (posts: readonly BlogPost[], lang: Lang) => Array.from(new Set(posts.map((p) => localized(p, lang).chain)))
