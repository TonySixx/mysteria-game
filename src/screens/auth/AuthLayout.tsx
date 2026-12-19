import { useId, type ReactNode } from 'react';
import { navigate } from '../../app/router';
import { useAudioScene } from '../../audio/react';
import { Logo } from '../../ui/components/Logo';
import { Panel } from '../../ui/components/Panel';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { Tabs } from '../../ui/components/Tabs';
import { ROUTES } from '../menu/nav';
import { keptNext } from './next';
import styles from './Auth.module.css';

type AuthTab = 'login' | 'register';

export interface AuthLayoutProps {
  /** Heading of the panel (visually hidden when the Log in / Register tabs name it). */
  title: string;
  /** Shows the Log in / Register tabs with this one selected. */
  tab?: AuthTab;
  children: ReactNode;
}

const TABS = [
  { id: 'login' as const, label: 'Log in' },
  { id: 'register' as const, label: 'Register' },
];

/**
 * Logged-out screens: the logo where the home menu has it and an ornate panel in place of the
 * menu buttons, so the sanctum backdrop stays visible on the right (menu.png composition).
 * Phones in landscape put the logo beside the panel; the panel scrolls.
 */
export function AuthLayout({ title, tab, children }: AuthLayoutProps) {
  useAudioScene('menu');
  const headingId = useId();
  const panelId = useId();
  return (
    <ScreenFrame bare width="full">
      <div className={styles.layout}>
        <div className={styles.brand}>
          <Logo className={styles.logo} />
        </div>
        <Panel variant="ornate" padding="lg" className={styles.panel} aria-labelledby={headingId}>
          {tab && (
            <Tabs
              items={TABS}
              value={tab}
              label="Account"
              idPrefix={panelId}
              className={styles.tabs}
              onChange={(tab) => navigate(tab === 'login' ? ROUTES.login : ROUTES.register, undefined, { replace: true, query: keptNext() })}
            />
          )}
          <div id={tab ? `${panelId}-${tab}` : undefined} role={tab ? 'tabpanel' : undefined} aria-labelledby={tab ? `${panelId}-tab-${tab}` : undefined} className={styles.content}>
            <h1 id={headingId} className={tab ? 'v2-visually-hidden' : styles.heading}>
              {title}
            </h1>
            {children}
          </div>
        </Panel>
      </div>
    </ScreenFrame>
  );
}
