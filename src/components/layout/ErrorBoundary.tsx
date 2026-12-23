import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { error: Error | null }

/**
 * App-root error boundary. Without it, an unexpected render throw anywhere in the tree
 * blanks the whole page (React unmounts the root). This catches it and shows the owl at rest on
 * its rail, one sentence and a way to try again.
 *
 * It is shown exactly when something else has failed, so it leans on nothing: no other component,
 * no router, no theme provider. The picture is one plain file, and the page reads without it.
 */
const darkChosen = () => {
  try {
    return window.localStorage.getItem('a-identity-theme') === 'dark'
  } catch {
    return false
  }
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Surface it in the console for debugging; no remote logging on testnet.
    console.error('[A-Identity] render error:', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className={`${darkChosen() ? 'dark ' : ''}flex min-h-screen flex-col justify-center overflow-x-clip bg-background pb-16 text-foreground`}>
        <div className="relative mx-auto h-[230px] w-[254px] sm:h-[280px] sm:w-[310px]">
          <div aria-hidden="true" className="absolute inset-x-[7%] top-[-5%] aspect-square rounded-full bg-disc" />
          <img src="/owl/resting-520.webp" alt="" width={520} height={470} className="absolute inset-x-0 bottom-[-5px] h-auto w-full" />
        </div>
        <div aria-hidden="true" className="rail w-full" />
        <div className="mx-auto w-full max-w-[560px] px-6 pt-12 text-center">
          <h1 className="text-[clamp(2rem,1.5rem+2vw,3rem)] font-semibold leading-[1.05] tracking-[-0.033em]">This page stopped working.</h1>
          <p className="mx-auto mt-4 max-w-[40ch] text-[17px] leading-relaxed text-foreground/80">
            A part of it hit an error we did not expect. Your data is safe, and loading the page again usually fixes it.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex min-h-[52px] items-center rounded-full bg-accent px-7 text-base font-medium text-white transition-colors duration-150 hover:bg-accent-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Load it again
            </button>
            <a
              href="/"
              className="inline-flex min-h-[52px] items-center rounded-full bg-foreground/[0.07] px-7 text-base font-medium transition-colors duration-150 hover:bg-foreground/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              Go to the home page
            </a>
          </div>
        </div>
      </main>
    )
  }
}
