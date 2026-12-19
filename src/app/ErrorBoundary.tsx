import { Component, type ErrorInfo, type ReactNode } from 'react';
import { log } from '../core/log';
import { Button } from '../ui/components/Button';
import { StatusScreen } from '../ui/components/StatusScreen';
import { isChunkLoadError } from './errors';

interface Props {
  children: ReactNode;
  /** Where it happened, for the log ('app', a route id). */
  scope?: string;
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface State {
  error: Error | null;
}

/**
 * Error boundary of the 2.0 shell (app level, and one per route so a broken screen does not
 * take the shell down). Players see a styled message without internals; dev builds add details.
 */
export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    log.error(this.props.scope ?? 'app', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const reset = () => this.setState({ error: null });
    if (this.props.fallback) return this.props.fallback(error, reset);
    const reload = () => window.location.reload();
    if (isChunkLoadError(error)) {
      return (
        <StatusScreen
          title="A new version is here"
          message="Mysteria was updated while you were playing. Reload to continue with the new version."
          actions={
            <Button variant="cta" size="sm" onClick={reload}>
              Reload
            </Button>
          }
        />
      );
    }
    return (
      <StatusScreen
        tone="error"
        title="Something went wrong"
        message={<p>The arcane weave slipped. Try again — if it keeps happening, reload the game.</p>}
        details={import.meta.env.DEV ? `${error.message}\n\n${error.stack ?? ''}` : undefined}
        actions={
          <>
            <Button variant="cta" tone="violet" size="sm" onClick={reset}>
              Try again
            </Button>
            <Button variant="cta" size="sm" onClick={reload}>
              Reload
            </Button>
          </>
        }
      />
    );
  }
}
