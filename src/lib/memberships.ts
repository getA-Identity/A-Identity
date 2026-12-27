/**
 * Programs A-Identity is a member of, in the order the site shows them.
 *
 * One list, read by the row under the network cards on the home page and by the footer line, so
 * a membership is stated in one place and nowhere else. Only confirmed memberships belong
 * here: an application in flight is not a membership, and a badge for a program that has
 * not admitted us is exactly the kind of claim this site does not make. The Organization
 * node in index.html carries the same list as schema.org memberOf and is kept by hand,
 * because that file is static HTML.
 */
export type Membership = {
  id: string
  /** The organisation that runs the program. The home page's row names it together with the program. */
  org: string
  /** The program itself. */
  program: string
  /** The program's own page. */
  href: string
  /** The full-colour mark, a square file under /public/logos, with its intrinsic size. */
  mark: { src: string; width: number; height: number }
  /** The accessible name of the whole badge. */
  label: string
}

export const MEMBERSHIPS: readonly Membership[] = [
  {
    id: 'circle-alliance',
    org: 'Circle',
    program: 'Alliance Program',
    href: 'https://www.circle.com/alliance-program',
    // Shown at 22 to 28 px: a copy of circle-mark.webp at three times the larger size, for the sharpest screens.
    mark: { src: '/logos/circle-mark-88.webp', width: 88, height: 88 },
    label: 'Member of the Circle Alliance Program',
  },
]
