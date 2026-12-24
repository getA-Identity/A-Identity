import type { Lang } from './blog'

/**
 * The blog's own chrome, in both languages.
 *
 * Deliberately not a general i18n framework. Two languages and one section of
 * the site do not justify a runtime, a loader and a key namespace; a typed
 * record fails at compile time if a string is missing from either language,
 * which is the only guarantee a framework would have bought us here.
 */
export const T = {
  en: {
    home: 'Home',
    blog: 'Blog',
    blogTitle: 'Blog',
    blogHead: 'What we learn about agents that pay.',
    blogIntro: 'What we built, what it cost and what went wrong, in plain words.',
    inShort: 'In short',
    forDevelopers: 'The rest of this post is written for developers, with the exact names.',
    whatYoullLearn: "What you'll learn",
    author: 'Author',
    share: 'Share',
    copyLink: 'Copy link',
    shareOnX: 'Share on X',
    shareOnLinkedIn: 'Share on LinkedIn',
    keepReading: 'Keep reading',
    readInTurkish: 'Türkçe oku',
    readInEnglish: 'Read in English',
    metaSuffix: 'A-Identity',
  },
  tr: {
    home: 'Ana sayfa',
    blog: 'Blog',
    blogTitle: 'Blog',
    blogHead: 'Ödeme yapan ajanlar hakkında öğrendiklerimiz.',
    blogIntro: 'Ne yaptık, kaça mal oldu ve ne ters gitti; sade sözlerle.',
    inShort: 'Kısaca',
    forDevelopers: 'Yazının geri kalanı geliştiriciler için, kullanılan adların kendisiyle yazıldı.',
    whatYoullLearn: 'Bu yazıda ne var',
    author: 'Yazar',
    share: 'Paylaş',
    copyLink: 'Bağlantıyı kopyala',
    shareOnX: "X'te paylaş",
    shareOnLinkedIn: "LinkedIn'de paylaş",
    keepReading: 'Okumaya devam et',
    readInTurkish: 'Türkçe oku',
    readInEnglish: 'Read in English',
    metaSuffix: 'A-Identity',
  },
} satisfies Record<Lang, Record<string, string>>

export const t = (lang: Lang) => T[lang]
