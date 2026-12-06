import { Component, type ErrorInfo, type ReactNode } from 'react'
import { BrandMark } from './BrandMark'
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Codic UI error', error, info.componentStack) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="cx-error-screen" role="alert">
        <BrandMark size="large" decorative />
        <h1 className="cx-page-title">Codic could not load this screen</h1>
        <p className="cx-muted">{this.state.error.message}</p>
        <div className="cx-actions">
          <button type="button" className="cx-button primary" onClick={() => this.setState({ error: null })}>Try again</button>
          <button type="button" className="cx-button" onClick={() => window.location.reload()}>Reload Codic</button>
        </div>
      </div>
    )
  }
}
