import { Component, type ErrorInfo, type ReactNode } from 'react';
import { log } from '../core/log';

interface Props {
  children: ReactNode;
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface State {
  error: Error | null;
}

/** Top-level boundary of the 2.0 shell; screens may add their own. */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    log.error('app', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const reset = () => this.setState({ error: null });
    if (this.props.fallback) return this.props.fallback(error, reset);
    return (
      <div role="alert" style={{ padding: 24, color: '#AEB6D6', background: '#120F2E', minHeight: '100vh', fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ color: '#FFE9A8' }}>Something went wrong</h1>
        <p>{error.message}</p>
        <button type="button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
