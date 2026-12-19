import { Button } from '../ui/components/Button';
import { StatusScreen } from '../ui/components/StatusScreen';
import { devToolNames } from './devTools';
import { navigate, routeTable } from './router';
import styles from './ShellPlaceholder.module.css';

/**
 * Answers an unknown `?dev=` name in sandbox-enabled builds (production ignores `?dev=`, see
 * V2Root) and stands in for `menu.home` if no screen registers it. Lists the dev tools compiled
 * into this build.
 */
export function ShellPlaceholder({ unknownDevTool = null }: { unknownDevTool?: string | null }) {
  const tools = devToolNames();
  const hasSettings = routeTable().has('settings');
  return (
    <StatusScreen
      title="Mysteria 2.0"
      message={
        <>
          {unknownDevTool && <p role="alert">There is no dev tool called “{unknownDevTool}” in this build.</p>}
          {tools.length > 0 && (
            <nav aria-label="Dev tools" className={styles.tools}>
              {tools.map((name) => (
                <a key={name} href={`/?dev=${name}`}>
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
            Legacy 1.x client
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
