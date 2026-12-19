import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useSettings } from '../../settings/settingsStore';
import { audio, type AudioScene } from '../index';
import { activeMatchAudio, onMatchAudioChange } from '../match';
import { SOUND_IDS, SOUND_PACK, PACK_BYTES, type PackName, type SoundId } from '../soundIds';
import { BUSES, type Bus } from '../types';

/** Only `clock.time` is read (the match clock shown next to the scheduled sounds). */
interface ControllerLike {
  readonly clock: { readonly time: number };
}

export interface AudioDevPanelProps {
  /** The playground's match controller (null between sessions). */
  controller: ControllerLike | null;
}

const SCENES: AudioScene[] = ['menu', 'match', 'store', 'silent'];
const PACKS: PackName[] = ['ui', 'menu', 'match', 'store', 'music'];
const VOLUME_KEYS = ['master', 'music', 'sfx', 'voice', 'ui'] as const;

const S: Record<string, CSSProperties> = {
  root: { font: '11px/1.35 ui-monospace, Consolas, monospace', color: '#e8e2d0', background: 'rgba(14,12,20,0.92)', padding: 8, borderRadius: 6, width: 420, maxHeight: '90vh', overflow: 'auto' },
  h: { margin: '8px 0 4px', fontSize: 11, color: '#c9a45c', textTransform: 'uppercase', letterSpacing: 1 },
  row: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
  btn: { font: 'inherit', color: '#e8e2d0', background: '#2a2438', border: '1px solid #4a4160', borderRadius: 3, padding: '1px 5px', cursor: 'pointer' },
  on: { background: '#5b4a1e', borderColor: '#c9a45c' },
  bar: { height: 6, background: '#2a2438', borderRadius: 2, overflow: 'hidden', flex: 1 },
  table: { width: '100%', borderCollapse: 'collapse' },
  dim: { color: '#8c84a0' },
};

/** Re-renders every `ms` and returns the time of that refresh (performance.now ms). */
function useRefresh(ms = 100): number {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setAt(performance.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return at;
}

function Meter({ label, value, gain }: { label: string; value: number | undefined; gain?: number }) {
  const v = Math.max(0, Math.min(1, value ?? 0));
  const db = v > 0 ? (20 * Math.log10(v)).toFixed(0) : '−∞';
  return (
    <div style={S.row}>
      <span style={{ width: 62 }}>{label}</span>
      <div style={S.bar}>
        <div style={{ width: `${v * 100}%`, height: '100%', background: v > 0.89 ? '#d0503c' : v > 0.5 ? '#c9a45c' : '#58a06a' }} />
      </div>
      <span style={{ width: 70, textAlign: 'right', ...S.dim }}>
        {value === undefined ? 'n/a' : `${db} dB`}
        {gain !== undefined ? ` ×${gain.toFixed(2)}` : ''}
      </span>
    </div>
  );
}

/**
 * Dev soundboard and mixer view (playground): every sound by id, active voices, bus meters,
 * the mixer's play log and the match timeline (due time, timing error, outcome).
 */
export function AudioDevPanel({ controller }: AudioDevPanelProps) {
  const now = useRefresh(100);
  const service = audio();
  const manager = service.manager;
  const settings = useSettings();
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<'board' | 'voices' | 'log' | 'timeline'>('board');
  const [, setBound] = useState(0);
  useEffect(() => onMatchAudioChange(() => setBound((n) => n + 1)), []);
  const matchAudio = activeMatchAudio();

  const ids = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return SOUND_IDS.filter((id) => !f || id.includes(f));
  }, [filter]);

  const byPack = useMemo(() => {
    const groups = new Map<PackName, SoundId[]>();
    for (const id of ids) {
      const pack = SOUND_PACK[id];
      groups.set(pack, [...(groups.get(pack) ?? []), id]);
    }
    return groups;
  }, [ids]);

  const meter = manager?.meter() ?? null;
  const voices = manager?.activeVoices() ?? [];

  const play = (id: SoundId) => {
    if (!manager) void service.boot();
    const def = SOUND_PACK[id];
    if (def === 'music') manager?.playMusic(manager.currentMusic === id ? null : id);
    else if (id.startsWith('amb.')) manager?.playAmbience(manager.currentAmbience === id ? null : id);
    else service.play(id);
  };

  return (
    <div style={S.root} data-testid="audio-dev-panel">
      <div style={S.row}>
        <strong style={{ color: '#c9a45c' }}>Audio</strong>
        <span style={S.dim}>
          {manager ? (manager.isUnlocked ? 'unlocked' : 'locked: click anywhere') : 'not booted'}
          {manager?.isHidden ? ' · hidden' : ''}
          {settings.muted ? ' · muted' : ''}
        </span>
        <button type="button" style={S.btn} onClick={() => settings.update({ muted: !settings.muted })}>
          {settings.muted ? 'unmute' : 'mute'}
        </button>
        <button type="button" style={S.btn} onClick={() => manager?.stopBus(BUSES as Bus[], 150)}>
          stop all
        </button>
      </div>

      <div style={S.h}>scene</div>
      <div style={S.row}>
        {SCENES.map((scene) => (
          <button key={scene} type="button" style={{ ...S.btn, ...(service.currentScene === scene ? S.on : {}) }} onClick={() => service.setScene(scene)}>
            {scene}
          </button>
        ))}
        <span style={S.dim}>
          ♪ {manager?.currentMusic ?? '—'} · ≈ {manager?.currentAmbience ?? '—'}
        </span>
      </div>
      <div style={{ ...S.row, ...S.dim }}>
        {PACKS.map((pack) => (
          <span key={pack}>
            {pack}:{service.isPackReady(pack) ? 'ready' : 'not loaded'} {pack in PACK_BYTES ? `(${Math.round((PACK_BYTES as Record<string, { ogg: number }>)[pack].ogg / 1024)} KB)` : ''}
          </span>
        ))}
      </div>

      <div style={S.h}>buses</div>
      <Meter label="master" value={meter?.master} />
      {BUSES.map((bus) => (
        <Meter key={bus} label={bus === 'music' ? 'music*' : bus} value={meter && bus !== 'music' ? (meter.buses[bus] ?? 0) : undefined} gain={manager?.busGain(bus)} />
      ))}
      <div style={S.dim}>* music streams through an HTML5 media element: not metered (gain shown).</div>
      <div style={S.h}>volumes (settings)</div>
      {VOLUME_KEYS.map((key) => (
        <label key={key} style={S.row}>
          <span style={{ width: 62 }}>{key}</span>
          <input type="range" min={0} max={1} step={0.05} value={settings.volume[key]} onChange={(e) => settings.setVolume(key, Number(e.target.value))} style={{ flex: 1 }} />
          <span style={{ width: 34, textAlign: 'right' }}>{settings.volume[key].toFixed(2)}</span>
        </label>
      ))}

      <div style={{ ...S.row, marginTop: 8 }}>
        {(['board', 'voices', 'log', 'timeline'] as const).map((tab) => (
          <button key={tab} type="button" style={{ ...S.btn, ...(open === tab ? S.on : {}) }} onClick={() => setOpen(tab)}>
            {tab === 'voices' ? `voices (${voices.length})` : tab}
          </button>
        ))}
      </div>

      {open === 'board' && (
        <>
          <input placeholder="filter ids…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ ...S.btn, width: '100%', margin: '6px 0', cursor: 'text' }} />
          {[...byPack].map(([pack, list]) => (
            <div key={pack}>
              <div style={S.h}>
                {pack} ({list.length})
              </div>
              <div style={S.row}>
                {list.map((id) => (
                  <button key={id} type="button" style={S.btn} onClick={() => play(id)} title={id}>
                    {id}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      {open === 'voices' && (
        <table style={S.table}>
          <tbody>
            {voices.map((v) => (
              <tr key={v.handle}>
                <td>{v.id}</td>
                <td style={S.dim}>{v.bus}</td>
                <td>{v.gain.toFixed(2)}</td>
                <td style={S.dim}>pan {v.pan.toFixed(2)}</td>
                <td style={S.dim}>{((now - v.startedAt) / 1000).toFixed(1)}s</td>
                <td>
                  <button type="button" style={S.btn} onClick={() => manager?.stop(v.handle, 100)}>
                    ■
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {open === 'log' && (
        <table style={S.table}>
          <tbody>
            {(manager?.log() ?? [])
              .slice(-40)
              .reverse()
              .map((e, i) => (
                <tr key={`${e.t}-${i}`}>
                  <td style={S.dim}>{(e.t / 1000).toFixed(2)}</td>
                  <td>{e.id}</td>
                  <td style={{ color: e.outcome === 'played' ? '#58a06a' : '#d0a050' }}>{e.outcome}</td>
                  <td style={S.dim}>{e.volume !== undefined ? `v${e.volume}` : ''}</td>
                  <td style={S.dim}>{e.pan ? `p${e.pan}` : ''}</td>
                </tr>
              ))}
          </tbody>
        </table>
      )}

      {open === 'timeline' && (
        <>
          <div style={S.dim}>
            {matchAudio ? `match bound · clock ${controller ? controller.clock.time.toFixed(2) : '?'} s · queued ${matchAudio.timeline.size}` : 'no match bound (bindMatchAudio)'}
          </div>
          <table style={S.table}>
            <tbody>
              {(matchAudio?.timeline.log() ?? [])
                .slice(-40)
                .reverse()
                .map((e, i) => (
                  <tr key={`${e.due}-${i}`}>
                    <td style={S.dim}>{e.due.toFixed(2)}</td>
                    <td>{e.id}</td>
                    <td style={{ color: e.outcome === 'started' ? '#58a06a' : '#d0a050' }}>{e.outcome}</td>
                    <td style={S.dim}>{`${e.error >= 0 ? '+' : ''}${(e.error * 1000).toFixed(0)} ms`}</td>
                    <td style={S.dim}>{e.offset > 0 ? `skip ${e.offset.toFixed(2)}` : ''}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
