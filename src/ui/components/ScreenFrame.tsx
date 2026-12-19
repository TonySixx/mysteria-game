import type { ReactNode } from 'react';
import { cx } from '../cx';
import { UI_SOUNDS } from '../sound';
import { IconButton } from './IconButton';
import { TitleBanner } from './TitleBanner';
import { useShellSlots } from './shellSlots';
import styles from './ScreenFrame.module.css';

export interface ScreenFrameProps {
  /** Screen title in the gilded banner (also used as the main landmark's name). */
  title?: ReactNode;
  /** Shows the round back button (top left). */
  onBack?: () => void;
  backLabel?: string;
  /** Left header area after the back button. */
  leading?: ReactNode;
  /** Right header area: gold counter, avatar, settings. */
  actions?: ReactNode;
  children: ReactNode;
  /**
   * `scroll` (default): body scrolls, header and footer stay. `fill`: body gets the remaining
   * height (screens with their own scroll areas). `center`: content centred (dialog-like screens).
   */
  layout?: 'scroll' | 'fill' | 'center';
  /** Max content width. */
  width?: 'narrow' | 'normal' | 'wide' | 'full';
  /** false hides the shell footer (e.g. full-screen ceremonies); a node replaces it. */
  footer?: ReactNode | false;
  /** Hide the header row entirely (home menu draws its own). */
  bare?: boolean;
  className?: string;
}

/**
 * Standard screen layout over the backdrop: header (back · title · actions), body, footer slot.
 * Renders the page's `<main id="v2-main">`, which the router focuses after navigation.
 */
export function ScreenFrame({ title, onBack, backLabel = 'Back', leading, actions, children, layout = 'scroll', width = 'normal', footer, bare = false, className }: ScreenFrameProps) {
  const slots = useShellSlots();
  const footerNode = footer === false ? null : (footer ?? slots.footer ?? null);
  return (
    <div className={cx(styles.frame, className)}>
      {!bare && (
        <header className={styles.header}>
          <div className={styles.start}>
            {onBack && <IconButton icon="arrowLeft" label={backLabel} size="md" tone="teal" sound={UI_SOUNDS.click} onClick={onBack} />}
            {leading}
          </div>
          <div className={styles.title}>{title && <TitleBanner as="h1">{title}</TitleBanner>}</div>
          <div className={styles.end}>{actions}</div>
        </header>
      )}
      <main id="v2-main" tabIndex={-1} className={cx(styles.body, styles[layout])}>
        <div className={cx(styles.content, styles[`w-${width}`])}>{children}</div>
      </main>
      {footerNode && <footer className={styles.footer}>{footerNode}</footer>}
    </div>
  );
}
