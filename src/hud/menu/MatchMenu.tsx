import { useEffect, useState } from 'react';
import { useMatch, useMatchState } from '../../match/react/matchContext';
import { useSettings } from '../../settings/settingsStore';
import { Button, ConfirmDialog, IconButton, Modal, Toggle, UI_SOUNDS } from '../../ui';
import { SettingsForm } from '../../ui/settings/SettingsForm';
import { useHud } from '../hudContext';
import { SURRENDER_TEXT } from '../text';
import styles from './MatchMenu.module.css';

/** Without an answer to the surrender for this long, the flag works again (lost message). */
export const SURRENDER_RETRY_MS = 8000;

type View = 'closed' | 'menu' | 'settings';

function MatchSettings() {
  const settings = useSettings();
  const { info, actions } = useHud();
  return (
    <SettingsForm
      value={settings}
      onChange={settings.update}
      onVolume={settings.setVolume}
      onPreview={actions.previewVolume}
      detectedTier={info.detectedTier ?? null}
      legal={info.legal}
    />
  );
}

/**
 * The flag at the top-left (style bible: the battlefield's only permanent control) opens a small
 * in-match menu: resume, settings (the shared settings form incl. the Legal section), mute the
 * opponent, surrender (with confirmation). The game keeps running underneath â€” nothing pauses.
 */
export function MatchMenu() {
  const controller = useMatch();
  const { info } = useHud();
  const over = useMatchState((s) => s.presented.result !== null || s.authoritative.result !== null);
  const muted = useMatchState((s) => s.opponentMuted);
  const [view, setView] = useState<View>('closed');
  const [confirming, setConfirming] = useState(false);
  const [surrenderedAt, setSurrenderedAt] = useState<number | null>(null);

  // A surrender without an answer (dropped message) must not leave the flag dead forever.
  useEffect(() => {
    if (surrenderedAt === null || over) return;
    const timer = setTimeout(() => setSurrenderedAt(null), SURRENDER_RETRY_MS);
    return () => clearTimeout(timer);
  }, [surrenderedAt, over]);

  const surrendering = surrenderedAt !== null && !over;
  const canSurrender = !over && !surrendering;

  const confirmSurrender = () => {
    setConfirming(false);
    setView('closed');
    setSurrenderedAt(Date.now());
    controller.input({ type: 'surrender' });
    controller.setInspect(null);
  };

  return (
    <>
      <div className={styles.corner}>
        <IconButton
          icon="flag"
          label="Game menu"
          className={styles.flag}
          aria-haspopup="dialog"
          aria-expanded={view !== 'closed'}
          sound={UI_SOUNDS.click}
          onClick={() => setView('menu')}
        />
        {surrendering && (
          <span className={styles.chip} role="status">
            {SURRENDER_TEXT.pending}
          </span>
        )}
      </div>

      <Modal
        open={view === 'menu'}
        onClose={() => setView('closed')}
        title="Menu"
        size="sm"
        actions={
          <Button variant="cta" size="sm" onClick={() => setView('closed')} autoFocus>
            Resume
          </Button>
        }
      >
        <div className={styles.items}>
          <Button variant="menu" size="md" fullWidth onClick={() => setView('settings')}>
            Settings
          </Button>
          {info.isAIGame === false && (
            <div className={styles.toggleRow}>
              <Toggle label="Mute opponent" description="Hide their chat and emotes" checked={muted} onChange={(on) => controller.setOpponentMuted(on)} />
            </div>
          )}
          {canSurrender && (
            <Button
              variant="cta"
              tone="ruby"
              size="md"
              fullWidth
              onClick={() => {
                setView('closed');
                setConfirming(true);
              }}
            >
              Surrender
            </Button>
          )}
          {!canSurrender && !over && <p className={styles.note}>{SURRENDER_TEXT.pending}</p>}
        </div>
      </Modal>

      <Modal
        open={view === 'settings'}
        onClose={() => setView('menu')}
        title="Settings"
        size="lg"
        actions={
          <Button variant="cta" tone="violet" size="sm" onClick={() => setView('menu')}>
            Back
          </Button>
        }
      >
        <MatchSettings />
      </Modal>

      <ConfirmDialog
        open={confirming}
        danger
        title={SURRENDER_TEXT.title}
        message={SURRENDER_TEXT.message}
        confirmLabel={SURRENDER_TEXT.confirm}
        cancelLabel={SURRENDER_TEXT.cancel}
        onConfirm={confirmSurrender}
        onCancel={() => {
          setConfirming(false);
          setView('menu');
        }}
      />
    </>
  );
}
