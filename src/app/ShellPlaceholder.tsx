import { devToolNames } from './devTools';

/** Shown by the 2.0 shell until the router and the menus land. Lists the dev tools of this build. */
export function ShellPlaceholder({ unknownDevTool = null }: { unknownDevTool?: string | null }) {
  const tools = devToolNames();
  const link = { color: 'var(--color-arcane-teal, #2EE6D6)' } as const;
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--color-void-indigo, #120F2E)', color: 'var(--color-moonstone, #AEB6D6)', fontFamily: 'system-ui, sans-serif', textAlign: 'center', padding: 24 }}>
      <div>
        <h1 style={{ color: 'var(--color-halo-gold, #FFE9A8)', fontSize: '2rem', margin: 0 }}>Mysteria 2.0</h1>
        <p>The new client is under construction.</p>
        {unknownDevTool && <p role="alert">There is no dev tool called “{unknownDevTool}” in this build.</p>}
        <p>
          <a href="?v2=0" style={link}>
            Back to the current game
          </a>
        </p>
        {tools.length > 0 && (
          <nav aria-label="Dev tools">
            {tools.map((name, i) => (
              <span key={name}>
                {i > 0 && ' · '}
                <a href={`?v2=1&dev=${name}`} style={link}>
                  {name}
                </a>
              </span>
            ))}
          </nav>
        )}
      </div>
    </main>
  );
}
