import { lazy, useState, type ComponentType } from 'react'

/**
 * A page that lives in its own file and can still be on screen in the first render.
 *
 * React.lazy alone always shows the fallback once, even when the file is already here. On a
 * saved page that meant: the words are there, the code arrives, the words go away for a third
 * of a second, the words come back. main.tsx calls `load` for the address it is on before it
 * takes over the saved page, and a page whose file is here renders without waiting.
 */
export function lazyPage<P extends object = object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | null = null
  const fetchPage = () =>
    load().then((m) => {
      ready = m.default
      return m
    })
  const Later = lazy(fetchPage) as unknown as ComponentType<P>
  function Page(props: P) {
    // Settled once, when the page mounts: changing it later would mount the page a second time.
    const [Now] = useState<ComponentType<P>>(() => ready ?? Later)
    return <Now {...props} />
  }
  Page.load = fetchPage
  return Page
}
