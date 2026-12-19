import { useState } from 'react';
import { audio, type SoundId } from '../../audio';
import { useAudioScene } from '../../audio/react';
import { back } from '../../app/router';
import { useQuality } from '../../quality/qualityStore';
import { DEFAULT_SETTINGS, useSettings } from '../../settings/settingsStore';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { useShellSlots } from '../../ui/components/shellSlots';
import { toast } from '../../ui/components/toastStore';
import { SettingsForm, type VolumeBus } from '../../ui/settings/SettingsForm';

const PREVIEW: Partial<Record<VolumeBus, SoundId>> = { master: 'meta.gold', sfx: 'meta.gold', ui: 'ui.click', voice: 'voice.intro.mage' };

/** Settings screen (`/settings`): audio, graphics tier, motion, colour-blind, speed, legal. */
export default function SettingsScreen() {
  useAudioScene('menu');
  const settings = useSettings();
  const detected = useQuality((s) => s.detected);
  const { legalLinks } = useShellSlots();
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <ScreenFrame title="Settings" onBack={() => back('menu.home')} width="wide">
      <SettingsForm
        value={settings}
        onChange={settings.update}
        onVolume={settings.setVolume}
        onPreview={(bus) => {
          const id = PREVIEW[bus];
          if (id === 'voice.intro.mage') void audio().loadPack('match');
          if (id) audio().play(id);
        }}
        detectedTier={detected}
        legal={legalLinks}
        onReset={() => setConfirmReset(true)}
      />
      <ConfirmDialog
        open={confirmReset}
        title="Restore defaults?"
        message="Sound, graphics, motion and gameplay settings go back to their defaults on this device."
        confirmLabel="Restore"
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          settings.update({ ...DEFAULT_SETTINGS, volume: { ...DEFAULT_SETTINGS.volume } });
          setConfirmReset(false);
          toast({ message: 'Settings restored to defaults.', tone: 'success' });
        }}
      />
    </ScreenFrame>
  );
}
