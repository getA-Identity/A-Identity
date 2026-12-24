import { useSyncExternalStore } from 'react'

const never = () => () => {}

/**
 * False only while React takes over a saved page, and true right after. A saved page was drawn
 * without a question in its address (?q=, ?network=), so a page that reads one waits for this:
 * otherwise React finds another page than the saved one, throws it away and draws everything again.
 * A page opened from another page of the site is awake from the start.
 */
export const useAwake = () => useSyncExternalStore(never, () => true, () => false)
