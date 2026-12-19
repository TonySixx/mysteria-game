import { useEffect, useState, type ReactNode } from 'react';
import heroUrl from '../../assets/images/fire-mage-hero.png';
import wispUrl from '../../assets/images/arcane-wisp.png';
import colossusUrl from '../../assets/images/ancient-colossus.png';
import explosionUrl from '../../assets/images/arcane-explosion.png';
import guardianUrl from '../../assets/images/angel-guardian.png';
import { AvatarBadge } from '../components/AvatarBadge';
import { Button, type ButtonTone } from '../components/Button';
import { CardTile } from '../components/CardTile';
import { Checkbox } from '../components/Checkbox';
import { Drawer } from '../components/Drawer';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CountBadge } from '../components/CountBadge';
import { CrystalHexButton } from '../components/CrystalHexButton';
import { EmptyState } from '../components/EmptyState';
import { GoldCounter } from '../components/GoldCounter';
import { Icon, ICON_NAMES } from '../components/Icon';
import { IconButton } from '../components/IconButton';
import { ListRow } from '../components/ListRow';
import { ManaBar } from '../components/ManaBar';
import { Modal } from '../components/Modal';
import { Panel } from '../components/Panel';
import { Pill } from '../components/Pill';
import { ProgressBar } from '../components/ProgressBar';
import { RarityChip, RarityGem } from '../components/RarityGem';
import { ScreenFrame } from '../components/ScreenFrame';
import { Segmented } from '../components/Segmented';
import { Select } from '../components/Select';
import { Skeleton } from '../components/Skeleton';
import { Slider } from '../components/Slider';
import { Spinner } from '../components/Spinner';
import { StatGem } from '../components/StatGem';
import { LoadingScreen, StatusScreen } from '../components/StatusScreen';
import { Tabs } from '../components/Tabs';
import { TextField } from '../components/TextField';
import { TitleBanner } from '../components/TitleBanner';
import { ToastHost } from '../components/Toast';
import { toast } from '../components/toastStore';
import { Toggle } from '../components/Toggle';
import { Tooltip } from '../components/Tooltip';
import { SettingsForm, type SettingsFormValue } from '../settings/SettingsForm';
import { COLORS, RARITY_COLORS, type Rarity } from '../tokens';
import { HomeMock } from './HomeMock';
import { HudMock, PackMock } from './SceneMocks';
import styles from './UiGallery.module.css';

type View = 'components' | 'home' | 'hud' | 'pack' | 'settings' | 'loading' | 'error';
const VIEWS: readonly View[] = ['components', 'home', 'hud', 'pack', 'settings', 'loading', 'error'];

function readView(): View {
  const v = new URLSearchParams(window.location.search).get('view');
  return VIEWS.includes(v as View) ? (v as View) : 'components';
}

function Section({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <Panel variant="plain" padding="md" className={wide ? styles.wide : undefined} aria-label={title}>
      <h2 className={styles.h2}>{title}</h2>
      {children}
    </Panel>
  );
}

const TONES: readonly ButtonTone[] = ['teal', 'violet', 'sapphire', 'ruby'];
const RARITIES: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary'];

function ComponentsView() {
  const [tab, setTab] = useState<'heroes' | 'cards' | 'backs'>('cards');
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [vol, setVol] = useState(0.7);
  const [on, setOn] = useState(true);
  const [agree, setAgree] = useState(false);
  const [name, setName] = useState('Seer');
  const [deck, setDeck] = useState('fire');
  const [modal, setModal] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [gold, setGold] = useState(1250);
  const [selected, setSelected] = useState(1);
  const [loading, setLoading] = useState(false);

  return (
    <div className={styles.grid}>
      <Section title="Menu buttons" wide>
        <div className={styles.row}>
          <Button variant="menu" size="lg" tone="teal">
            Play vs AI
          </Button>
          <Button variant="menu" size="lg" tone="teal" forceState="hover">
            Hover
          </Button>
          <Button variant="menu" size="lg" tone="teal" forceState="active">
            Pressed
          </Button>
        </div>
        <div className={styles.row}>
          <Button variant="menu" size="md" tone="violet">
            Deck Builder
          </Button>
          <Button variant="menu" size="md" tone="violet" forceState="focus">
            Focused
          </Button>
          <Button variant="menu" size="md" tone="ruby">
            Logout
          </Button>
          <Button variant="menu" size="md" tone="violet" disabled>
            Disabled
          </Button>
          <Button variant="menu" size="sm" tone="violet">
            Small
          </Button>
        </div>
      </Section>
      <Section title="Call-to-action buttons" wide>
        <div className={styles.row}>
          {TONES.map((tone) => (
            <Button key={tone} variant="cta" size="md" tone={tone}>
              {tone === 'sapphire' ? 'Reveal All' : tone === 'ruby' ? 'Concede' : tone === 'violet' ? 'Cancel' : 'Confirm'}
            </Button>
          ))}
        </div>
        <div className={styles.row}>
          <Button variant="cta" size="lg" tone="sapphire" forceState="hover">
            Reveal All
          </Button>
          <Button variant="cta" size="sm" loading={loading} onClick={() => setLoading((l) => !l)}>
            {loading ? 'Saving' : 'Save'}
          </Button>
          <Button variant="cta" size="sm" disabled>
            Disabled
          </Button>
          <Button variant="plain" icon={<Icon name="refresh" />}>
            Plain
          </Button>
        </div>
      </Section>
      <Section title="Cards" wide>
        <div className={styles.row} style={{ alignItems: 'flex-start', gap: 28 }}>
          <CardTile name="Arcane Wisp" cost={1} attack={1} health={2} rarity="common" artUrl={wispUrl} text="Taunt." onClick={() => undefined} />
          <CardTile name="Angel Guardian" cost={4} attack={3} health={6} rarity="rare" artUrl={guardianUrl} text="Divine shield. Heal your hero for 2 at the end of your turn." count={2} selected onClick={() => undefined} />
          <CardTile name="Arcane Explosion" cost={2} rarity="epic" kind="spell" artUrl={explosionUrl} text="Deal 1 damage to all enemy minions." isNew />
          <CardTile name="Ancient Colossus" cost={9} attack={10} health={10} rarity="legendary" artUrl={colossusUrl} text="Battlecry: destroy all other minions." />
          <CardTile name="Ancient Colossus" cost={9} attack={10} health={10} rarity="legendary" artUrl={colossusUrl} owned={false} />
          <CardTile name="Arcane Wisp" cost={1} attack={1} health={2} rarity="common" artUrl={wispUrl} compact count={2} className={styles.small} />
        </div>
      </Section>
      <Section title="Round buttons & END TURN">
        <div className={styles.row}>
          <IconButton icon="gear" label="Settings" />
          <IconButton icon="sound" label="Sound" pressed />
          <IconButton icon="flag" label="Surrender" tone="violet" />
          <IconButton icon="arrowLeft" label="Back" size="md" />
          <IconButton icon="community" label="Friends" size="md" badge={3} />
          <IconButton icon="close" label="Close" size="sm" disabled />
        </div>
        <div className={styles.row}>
          <CrystalHexButton>
            End
            <br />
            Turn
          </CrystalHexButton>
          <CrystalHexButton pulse>
            End
            <br />
            Turn
          </CrystalHexButton>
          <CrystalHexButton tone="violet" disabled>
            Enemy
            <br />
            Turn
          </CrystalHexButton>
        </div>
      </Section>
      <Section title="Counters, avatar, badges">
        <div className={styles.row}>
          <GoldCounter amount={gold} />
          <Button variant="plain" onClick={() => setGold((g) => g + 150)}>
            +150
          </Button>
          <Pill size="sm">x3</Pill>
          <AvatarBadge imageUrl={heroUrl} name="Pyra" level={7} />
          <AvatarBadge name="Guest" level={1} size="sm" />
        </div>
        <div className={styles.row}>
          <CountBadge count={2} times />
          <CountBadge count={5} tone="teal" label="5 new" />
          <CountBadge count={1} tone="ruby" label="1 unread" />
          {RARITIES.map((r) => (
            <RarityGem key={r} rarity={r} />
          ))}
        </div>
        <div className={styles.row}>
          {RARITIES.map((r) => (
            <RarityChip key={r} rarity={r} />
          ))}
        </div>
        <div className={styles.row}>
          <StatGem kind="mana" value={7} />
          <StatGem kind="attack" value={5} />
          <StatGem kind="health" value={9} />
          <StatGem kind="attack" value={7} delta="up" />
          <StatGem kind="health" value={2} delta="down" />
          <ManaBar current={7} max={10} />
        </div>
      </Section>
      <Section title="Progress & loading">
        <ProgressBar value={3} max={10} label="Challenge" text="3 / 10" />
        <ProgressBar value={0.72} label="XP" tone="gold" />
        <ProgressBar value={0.4} label="Pack" tone="violet" size="sm" />
        <ProgressBar label="Loading" />
        <div className={styles.row}>
          <Spinner size="sm" />
          <Spinner />
          <Spinner size="lg" />
          <div style={{ flex: 1, minWidth: 160 }}>
            <Skeleton shape="text" lines={3} />
          </div>
          <Skeleton shape="round" />
        </div>
      </Section>
      <Section title="Tabs & choices">
        <Tabs
          label="Collection"
          value={tab}
          onChange={setTab}
          items={[
            { id: 'heroes', label: 'Heroes' },
            { id: 'cards', label: 'Cards', badge: 142 },
            { id: 'backs', label: 'Card backs', badge: 'NEW' },
          ]}
        />
        <Segmented
          label="Animation speed"
          value={speed}
          onChange={setSpeed}
          options={[
            { value: 1, label: '1×' },
            { value: 1.5, label: '1.5×' },
            { value: 2, label: '2×', hint: 'fast' },
          ]}
        />
      </Section>
      <Section title="Form controls">
        <Slider label="Music" value={vol} onChange={setVol} />
        <Slider label="Disabled" value={0.3} onChange={() => undefined} disabled />
        <Toggle label="Colour-blind palette" description="Shapes as well as colours." checked={on} onChange={setOn} />
        <Checkbox label={<>I accept the <a href="/terms">Terms of Service</a></>} checked={agree} onChange={setAgree} error={agree ? undefined : 'Required to create an account.'} />
        <TextField label="Player name" value={name} onChange={(e) => setName(e.currentTarget.value)} hint="3–16 letters." />
        <TextField label="E-mail" type="email" defaultValue="not-an-email" error="Enter a valid e-mail address." />
        <Select
          label="Deck"
          value={deck}
          onChange={setDeck}
          options={[
            { value: 'fire', label: 'Fire Mage — Inferno' },
            { value: 'frost', label: 'Frost Mage — Glacier' },
            { value: 'priest', label: 'Priest — Radiance' },
          ]}
        />
      </Section>
      <Section title="Lists & empty states">
        <div className={styles.list}>
          {['Inferno', 'Glacier', 'Radiance'].map((d, i) => (
            <ListRow
              key={d}
              leading={<AvatarBadge name={d} size="sm" imageUrl={i === 0 ? heroUrl : null} />}
              title={d}
              subtitle={`${30 - i} cards · ${['Fire Mage', 'Frost Mage', 'Priest'][i]}`}
              trailing={<CountBadge count={30 - i} />}
              selected={selected === i}
              onClick={() => setSelected(i)}
            />
          ))}
          <ListRow title="Not clickable" subtitle="Plain information row" trailing={<RarityGem rarity="epic" />} />
        </div>
        <EmptyState icon="cards" title="No decks yet" message="Build your first deck from the cards you own." action={<Button variant="cta" size="sm">New deck</Button>} />
      </Section>
      <Section title="Dialogs, toasts, tooltips">
        <div className={styles.row}>
          <Button variant="cta" size="sm" tone="violet" onClick={() => setModal(true)}>
            Open modal
          </Button>
          <Button variant="cta" size="sm" tone="ruby" onClick={() => setConfirm(true)}>
            Concede…
          </Button>
          <Button variant="cta" size="sm" tone="violet" onClick={() => setDrawer(true)}>
            Drawer
          </Button>
          <Tooltip content="Opens the toast demo">
            <Button variant="plain" onClick={() => toast({ title: 'Deck saved', message: 'Inferno is ready for battle.', tone: 'success' })}>
              Toast
            </Button>
          </Tooltip>
          <Button variant="plain" onClick={() => toast({ message: 'Could not reach the server. Retrying…', tone: 'error', action: { label: 'Retry', onClick: () => undefined } })}>
            Error toast
          </Button>
          <Button variant="plain" onClick={() => toast({ message: 'Your opponent is thinking…' })}>
            Info toast
          </Button>
        </div>
        <Modal
          open={modal}
          onClose={() => setModal(false)}
          title="Daily reward"
          actions={
            <>
              <Button variant="cta" size="sm" tone="violet" onClick={() => setModal(false)}>
                Later
              </Button>
              <Button variant="cta" size="sm" onClick={() => setModal(false)}>
                Claim
              </Button>
            </>
          }
        >
          <p>You won 3 matches today. Claim 150 gold and a Basic pack.</p>
          <div className={styles.row} style={{ justifyContent: 'center' }}>
            <GoldCounter amount={150} animate={false} />
          </div>
        </Modal>
        <Drawer open={drawer} onClose={() => setDrawer(false)} title="Filters">
          <Toggle label="Owned only" checked={on} onChange={setOn} />
        </Drawer>
        <ConfirmDialog open={confirm} title="Concede?" message="The match counts as a loss." confirmLabel="Concede" danger onCancel={() => setConfirm(false)} onConfirm={() => setConfirm(false)} />
      </Section>
      <Section title="Panels & banners" wide>
        <div className={styles.row} style={{ alignItems: 'stretch' }}>
          <Panel variant="ornate" padding="md" className={styles.ornate}>
            <TitleBanner as="h3" size="sm">
              Ornate panel
            </TitleBanner>
            <p>Gilded frame with crescent-and-star corners for dialogs and feature panels.</p>
          </Panel>
          <div className={styles.column}>
            <Panel variant="plain">Plain panel — slim gold rim, teal hairline.</Panel>
            <Panel variant="inset">Inset panel — recessed glass for fields and lists.</Panel>
            <TitleBanner as="h3">Card Store</TitleBanner>
          </div>
        </div>
      </Section>
      <Section title="Type">
        <p className={styles.specimenTitle}>Cinzel — Reveal All · 1,250</p>
        <p className={styles.specimenLabel}>Ysabeau Office — Deck Builder</p>
        <p className={styles.specimenNumbers}>Lilita One 0123456789</p>
        <p>Nunito body — Žluťoučký kůň úpěl ďábelské ódy. The quick brown fox jumps over the lazy dog.</p>
      </Section>
      <Section title="Palette & icons">
        <div className={styles.swatches}>
          {Object.entries(COLORS)
            .filter(([, v]) => v.startsWith('#'))
            .map(([k, v]) => (
              <span key={k} className={styles.swatch} style={{ background: v }} title={`${k} ${v}`} />
            ))}
          {Object.entries(RARITY_COLORS).map(([k, v]) => (
            <span key={k} className={styles.swatch} style={{ background: v, borderRadius: '50%' }} title={`${k} ${v}`} />
          ))}
        </div>
        <div className={styles.icons}>
          {ICON_NAMES.map((n) => (
            <span key={n} title={n}>
              <Icon name={n} tone="gold" size={30} />
            </span>
          ))}
        </div>
      </Section>
    </div>
  );
}

const SAMPLE_SETTINGS: SettingsFormValue = {
  volume: { master: 0.8, music: 0.5, sfx: 0.9, voice: 0.9, ui: 0.7, ambience: 0.8 },
  muted: false,
  quality: 'auto',
  reducedMotion: 'system',
  colorBlind: false,
  animationSpeed: 1,
  showCombatLog: true,
};

function SettingsView() {
  const [value, setValue] = useState(SAMPLE_SETTINGS);
  return (
    <SettingsForm
      value={value}
      onChange={(patch) => setValue((v) => ({ ...v, ...patch }))}
      onVolume={(bus, x) => setValue((v) => ({ ...v, volume: { ...v.volume, [bus]: x } }))}
      detectedTier="high"
      legal={
        <nav className={styles.column}>
          <a href="/privacy">Privacy Policy</a>
          <a href="/terms">Terms of Service</a>
        </nav>
      }
      onReset={() => setValue(SAMPLE_SETTINGS)}
    />
  );
}

/** Component gallery (`?v2=1&dev=ui`, `&view=home|hud|pack|settings|loading|error`). */
export default function UiGallery() {
  const [view, setView] = useState<View>(readView);
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (reduce) root.dataset.motion = 'reduce';
    else delete root.dataset.motion;
  }, [reduce]);

  const go = (next: View) => {
    const url = new URL(window.location.href);
    url.searchParams.set('view', next);
    window.history.replaceState(null, '', url);
    setView(next);
  };

  const scene = view === 'home' || view === 'hud' || view === 'pack';
  return (
    <div className={`${styles.gallery} ${scene ? styles.painted : styles.plain}`}>
      {view === 'home' && <HomeMock />}
      {view === 'hud' && <HudMock />}
      {view === 'pack' && <PackMock />}
      {view === 'loading' && <LoadingScreen label="Summoning the arena…" progress={0.62} />}
      {view === 'error' && (
        <StatusScreen
          tone="error"
          title="3D graphics are unavailable"
          message="Your browser could not start WebGL. Turn on hardware acceleration or try another browser, then reload."
          actions={
            <Button variant="cta" size="sm">
              Reload
            </Button>
          }
        />
      )}
      {(view === 'components' || view === 'settings') && (
        <ScreenFrame
          title={view === 'settings' ? 'Settings' : 'UI Gallery'}
          width="wide"
          footer={<span>Mysteria 2.0 design system · WP-UI</span>}
          actions={
            <>
              <Toggle label="Reduce motion" checked={reduce} onChange={setReduce} />
              <Select label="View" hideLabel value={view} options={VIEWS.map((v) => ({ value: v, label: v }))} onChange={go} />
            </>
          }
        >
          {view === 'settings' ? <SettingsView /> : <ComponentsView />}
        </ScreenFrame>
      )}
      <ToastHost />
    </div>
  );
}
