/** Shown by the 2.0 shell until WP-MENUS-A lands the real app shell and menus. */
export function ShellPlaceholder() {
  const sandbox = __MYSTERIA_3D_SANDBOX__;
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--color-void-indigo, #120F2E)', color: 'var(--color-moonstone, #AEB6D6)', fontFamily: 'system-ui, sans-serif', textAlign: 'center', padding: 24 }}>
      <div>
        <h1 style={{ color: 'var(--color-halo-gold, #FFE9A8)', fontSize: '2rem', margin: 0 }}>Mysteria 2.0</h1>
        <p>The new client is under construction.</p>
        <p>
          <a href="?v2=0" style={{ color: 'var(--color-arcane-teal, #2EE6D6)' }}>
            Back to the current game
          </a>
          {sandbox && (
            <>
              {' · '}
              <a href="?v2=1&dev=playground" style={{ color: 'var(--color-arcane-teal, #2EE6D6)' }}>
                Match playground
              </a>
            </>
          )}
        </p>
      </div>
    </main>
  );
}
