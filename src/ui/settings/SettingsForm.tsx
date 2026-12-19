import type { ReactNode } from 'react';
import { Button } from '../components/Button';
import { Panel } from '../components/Panel';
import { Segmented } from '../components/Segmented';
import { Slider } from '../components/Slider';
import { Toggle } from '../components/Toggle';
import styles from './SettingsForm.module.css';

/** Shape of the player settings this form edits (structurally equal to `settings/Settings`). */
export type VolumeBus = 'master' | 'music' | 'sfx' | 'voice' | 'ui' | 'ambience';
export interface SettingsFormValue {
  volume: Record<VolumeBus, number>;
  muted: boolean;
  quality: 'auto' | 'low' | 'medium' | 'high';
  reducedMotion: 'system' | 'on' | 'off';
  colorBlind: boolean;
  animationSpeed: 1 | 1.5 | 2;
  showCombatLog: boolean;
}

export type SettingsSection = 'audio' | 'graphics' | 'accessibility' | 'gameplay' | 'legal';

export interface SettingsFormProps {
  value: SettingsFormValue;
  onChange: (patch: Partial<Omit<SettingsFormValue, 'volume'>>) => void;
  onVolume: (bus: VolumeBus, value: number) => void;
  /** Plays a sample on a bus after a slider is released. */
  onPreview?: (bus: VolumeBus) => void;
  /** Tier auto mode picked for this device (shown under "Auto"). */
  detectedTier?: 'low' | 'medium' | 'high' | null;
  /** Legal links (WP-LEGAL); the section is omitted without them. */
  legal?: ReactNode;
  onReset?: () => void;
  /** Subset/order of sections (the in-match menu shows fewer). */
  sections?: readonly SettingsSection[];
}

const VOLUMES: ReadonlyArray<{ bus: VolumeBus; label: string }> = [
  { bus: 'master', label: 'Master' },
  { bus: 'music', label: 'Music' },
  { bus: 'sfx', label: 'Effects' },
  { bus: 'voice', label: 'Voices' },
  { bus: 'ui', label: 'Interface' },
  { bus: 'ambience', label: 'Ambience' },
];

const TIER_LABEL = { low: 'Low', medium: 'Medium', high: 'High' } as const;

/**
 * The player settings form (settings screen, in-match menu). Presentational: the caller wires
 * the settings store; every change applies immediately and is saved on this device.
 */
export function SettingsForm({ value, onChange, onVolume, onPreview, detectedTier, legal, onReset, sections = ['audio', 'graphics', 'accessibility', 'gameplay', 'legal'] }: SettingsFormProps) {
  const blocks: Record<SettingsSection, ReactNode> = {
    audio: (
      <Panel key="audio" as="section" variant="plain" padding="md" className={styles.section} aria-labelledby="settings-audio">
        <h2 id="settings-audio" className={styles.heading}>
          Sound
        </h2>
        <Toggle label="Mute all" checked={value.muted} onChange={(muted) => onChange({ muted })} />
        <div className={styles.sliders}>
          {VOLUMES.map(({ bus, label }) => (
            <Slider key={bus} label={label} value={value.volume[bus]} disabled={value.muted} onChange={(v) => onVolume(bus, v)} onCommit={() => onPreview?.(bus)} />
          ))}
        </div>
      </Panel>
    ),
    graphics: (
      <Panel key="graphics" as="section" variant="plain" padding="md" className={styles.section} aria-labelledby="settings-graphics">
        <h2 id="settings-graphics" className={styles.heading}>
          Graphics
        </h2>
        <Segmented
          label="Quality"
          value={value.quality}
          onChange={(quality) => onChange({ quality })}
          options={[
            { value: 'auto', label: 'Auto', hint: detectedTier ? TIER_LABEL[detectedTier] : undefined },
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' },
          ]}
          description="Auto picks the best quality your device runs smoothly and steps down if frames drop."
        />
      </Panel>
    ),
    accessibility: (
      <Panel key="accessibility" as="section" variant="plain" padding="md" className={styles.section} aria-labelledby="settings-access">
        <h2 id="settings-access" className={styles.heading}>
          Motion &amp; colour
        </h2>
        <Segmented
          label="Reduce motion"
          value={value.reducedMotion}
          onChange={(reducedMotion) => onChange({ reducedMotion })}
          options={[
            { value: 'system', label: 'System' },
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ]}
          description="Fewer camera moves, particles and screen shakes."
        />
        <Toggle label="Colour-blind palette" description="Distinct colours and shapes for friend/foe and valid/invalid targets." checked={value.colorBlind} onChange={(colorBlind) => onChange({ colorBlind })} />
      </Panel>
    ),
    gameplay: (
      <Panel key="gameplay" as="section" variant="plain" padding="md" className={styles.section} aria-labelledby="settings-gameplay">
        <h2 id="settings-gameplay" className={styles.heading}>
          Gameplay
        </h2>
        <Segmented
          label="Animation speed"
          value={value.animationSpeed}
          onChange={(animationSpeed) => onChange({ animationSpeed })}
          options={[
            { value: 1, label: '1×' },
            { value: 1.5, label: '1.5×' },
            { value: 2, label: '2×' },
          ]}
        />
        <Toggle label="Combat log" description="Show the list of recent actions during a match." checked={value.showCombatLog} onChange={(showCombatLog) => onChange({ showCombatLog })} />
      </Panel>
    ),
    legal: legal ? (
      <Panel key="legal" as="section" variant="plain" padding="md" className={styles.section} aria-labelledby="settings-legal">
        <h2 id="settings-legal" className={styles.heading}>
          Legal
        </h2>
        {legal}
      </Panel>
    ) : null,
  };

  return (
    <div className={styles.form}>
      <div className={styles.grid}>{sections.map((s) => blocks[s])}</div>
      {onReset && (
        <div className={styles.footer}>
          <Button variant="cta" tone="violet" size="sm" sound={false} onClick={onReset}>
            Restore defaults
          </Button>
        </div>
      )}
    </div>
  );
}
