import { Button } from '../ui/components/Button';
import { StatusScreen } from '../ui/components/StatusScreen';
import { devToolNames } from './devTools';
import { navigate, routeTable } from './router';
import styles from './ShellPlaceholder.module.css';

/**
 * Home of the 2.0 shell until WP-MENUS-A registers `menu.home`; also answers an unknown
 * `?dev=` name. Lists the dev tools compiled into this build.
 */
export function ShellPlaceholder({ unknownDevTool = null }: { unknownDevTool?: string | null }) {
  const tools = devToolNames();
  const hasSettings = routeTable().has('settings');
  return (
    <StatusScreen
      title="Mysteria 2.0"
      message={
        <>
          <p>The new client is under construction.</p>
          {unknownDevTool && <p role="alert">There is no dev tool called “{unknownDevTool}” in this build.</p>}
          {tools.length > 0 && (
            <nav aria-label="Dev tools" className={styles.tools}>
              {tools.map((name) => (
                <a key={name} href={`/?v2=1&dev=${name}`}>
                  {name}
                </a>
              ))}
            </nav>
          )}
        </>
      }
      actions={
        <>
          <Button variant="cta" size="sm" tone="violet" onClick={() => window.location.assign('/?v2=0')}>
            Current game
          </Button>
          {hasSettings && !unknownDevTool && (
            <Button variant="cta" size="sm" onClick={() => navigate('settings')}>
              Settings
            </Button>
          )}
        </>
      }
    />
  );
}
