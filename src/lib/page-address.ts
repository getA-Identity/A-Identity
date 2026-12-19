/**
 * The page address analytics may see: the path, plus the campaign tags of a link we shared.
 *
 * Left alone, the Google tag reads the address bar itself and sends all of it, and the page
 * before it as the referrer. Our checks keep what is being looked up in `?q=`, a vault page
 * keeps its contract in `?contract=`, and an emailed sign-in link carries a one-time `?token=`.
 * None of that is ours to hand to a third party.
 *
 * An allow list on purpose: a parameter nobody named here is dropped, so a new page cannot leak
 * one by forgetting about this file. The utm_ tags stay because they say which link of ours
 * brought a visitor, and nothing about the visitor.
 */
const CAMPAIGN_TAGS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_id', 'utm_term', 'utm_content']

export function publicAddress(href: string): string {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    // No referrer, or not an address at all: nothing to report.
    return ''
  }
  const kept = new URLSearchParams()
  for (const tag of CAMPAIGN_TAGS) {
    const value = url.searchParams.get(tag)
    if (value) kept.set(tag, value)
  }
  const query = kept.toString()
  return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`
}
