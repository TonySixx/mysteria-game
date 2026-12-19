import type { ReactNode } from 'react';
import { cx } from '../cx';
import { Logo } from './Logo';
import { Panel } from './Panel';
import { ProgressBar } from './ProgressBar';
import { Spinner } from './Spinner';
import styles from './StatusScreen.module.css';

export interface StatusScreenProps {
  title: ReactNode;
  message?: ReactNode;
  /** Buttons (Reload, Back). */
  actions?: ReactNode;
  /** Technical details (shown collapsed; dev builds only should pass them). */
  details?: string;
  tone?: 'info' | 'error';
  className?: string;
}

/**
 * Full-screen message on the painted backdrop: app error, "graphics unavailable", maintenance.
 * Uses no 3D and no data, so it works when everything else failed.
 */
export function StatusScreen({ title, message, actions, details, tone = 'info', className }: StatusScreenProps) {
  return (
    <div className={cx(styles.screen, className)} role={tone === 'error' ? 'alert' : 'status'}>
      <Logo width="min(60vw, max(220px, calc(480 * var(--u))))" glow={false} className={styles.logo} />
      <Panel variant="ornate" padding="lg" className={styles.panel}>
        <h1 className={cx(styles.title, tone === 'error' && styles.error)}>{title}</h1>
        {message && <div className={styles.message}>{message}</div>}
        {actions && <div className={styles.actions}>{actions}</div>}
        {details && (
          <details className={styles.details}>
            <summary>Technical details</summary>
            <pre>{details}</pre>
          </details>
        )}
      </Panel>
    </div>
  );
}

export interface LoadingScreenProps {
  /** What is loading ("Summoning the arena…"). */
  label?: string;
  /** 0..1 when known (3D assets); spinner only when undefined. */
  progress?: number;
  /** Transparent over the current backdrop instead of the solid painted one. */
  overlay?: boolean;
  className?: string;
}

/** Styled loading state: rune spinner, label and an optional crystal progress bar. */
export function LoadingScreen({ label = 'Loading…', progress, overlay = false, className }: LoadingScreenProps) {
  return (
    <div className={cx(styles.loading, overlay && styles.overlay, className)} role="status" aria-live="polite" aria-busy="true">
      <Spinner size="lg" label={label} />
      <p className={styles.loadingLabel}>{label}</p>
      {progress !== undefined && <ProgressBar className={styles.progress} value={Math.round(progress * 100)} max={100} label={label} text={`${Math.round(progress * 100)}%`} />}
    </div>
  );
}
