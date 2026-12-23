/**
 * Keeps one vault's panel from taking the page with it. A contract can answer anything, this page
 * renders what it answers, and a link can be shared, so a value nothing here expected must leave a
 * message about that vault, with the page and the box to pick another still working. Without this,
 * only the app's root boundary catches it, and its Reload button crashes again on the same link.
 * Give it key={the vault} so another vault starts clean.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Notice } from '../../site/Notice'
import { Button } from '../../ui/button'

type Props = { what: string; children: ReactNode }
type State = { failed: boolean }

export default class VaultBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[A-Identity] Arc vault panel:', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <Notice
        tone="stop"
        role="alert"
        title={`${this.props.what} could not be shown.`}
        action={
          <Button variant="secondary" onClick={() => this.setState({ failed: false })}>
            Try again
          </Button>
        }
      >
        This page hit a value it could not display. Nothing was sent, and nothing in your wallet changed. Do not send USDC to this vault from
        here. Pick another vault, or try again.
      </Notice>
    )
  }
}
