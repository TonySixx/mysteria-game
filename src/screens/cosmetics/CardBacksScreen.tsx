import { useState, type KeyboardEvent } from 'react';
import { back } from '../../app/router';
import { useAudioScene } from '../../audio/react';
import { getServices, isDataError, type CardBack, type CardBackCollection, type CardBackRef } from '../../data';
import { useMyCardBacks, useMyGold } from '../../data/react/hooks';
import { CARD_BACK_CATALOGUE } from '../../scene/cardBacks/catalog';
import { CardBackPreview } from '../../scene/cardBacks/preview/CardBackPreview';
import coinUrl from '../../ui/art/coin.webp';
import { Button, ConfirmDialog, cx, Icon, Modal, Panel, ProgressBar, RarityChip, ScreenFrame, Skeleton, toast, toastError } from '../../ui';
import { cardBackFeatures, OPENS_WITH_RELEASE } from '../profile/shared/dataExtras';
import { formatDate, formatNumber } from '../profile/shared/format';
import { HeaderGold, PhoneGold } from '../profile/shared/HeaderGold';
import { playSound } from '../profile/shared/sound';
import { UnlockDialog } from './UnlockDialog';
import { unlockText } from './unlockText';
import styles from './CardBacksScreen.module.css';

interface BackItem extends CardBack {
  equipped: boolean;
}

/** The nine backs in catalogue order. Before the 2.0 backend only the default back is real. */
function backItems(collection: CardBackCollection, available: boolean): BackItem[] {
  if (available) return collection.backs.map((b) => ({ ...b, equipped: b.id === collection.equippedId }));
  const real = new Map(collection.backs.map((b) => [b.id, b]));
  return [...CARD_BACK_CATALOGUE]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((entry) => {
      const known = real.get(entry.id);
      if (known) return { ...known, equipped: known.id === collection.equippedId };
      return {
        id: entry.id,
        slug: entry.slug,
        name: entry.name,
        rarity: entry.rarity,
        unlockType: entry.unlock,
        priceGold: null,
        description: '',
        owned: false,
        unlockedAt: null,
        source: null,
        progress: null,
        equipped: false,
      };
    });
}

const COMING_TEXT: Readonly<Record<CardBack['unlockType'], string>> = {
  default: 'Every player has it.',
  gold: 'Will be for sale for gold.',
  challenge: 'Will be earned by claiming challenge rewards.',
  pack_drop: 'Will be a rare find inside card packs.',
  milestone: 'Will be earned by winning against Hard AI opponents.',
};

const SOURCE_TEXT: Readonly<Record<string, string>> = {
  purchase: 'Bought',
  challenge: 'Earned with challenge rewards',
  pack_drop: 'Found in a card pack',
  milestone: 'Earned with Hard AI wins',
  grant: 'A gift',
};

function ownedText(item: BackItem): string {
  if (item.unlockType === 'default') return 'Every player has it.';
  const how = (item.source && SOURCE_TEXT[item.source]) || 'In your collection';
  const when = formatDate(item.unlockedAt);
  return when ? `${how} on ${when}.` : `${how}.`;
}

function Status({ item }: { item: BackItem }) {
  if (item.equipped)
    return (
      <span className={cx(styles.status, styles.equippedTag)}>
        <Icon name="check" /> Equipped
      </span>
    );
  if (item.owned) return <span className={cx(styles.status, styles.ownedTag)}>Owned</span>;
  return (
    <span className={cx(styles.status, styles.lockedTag)}>
      <Icon name="lock" /> Locked
    </span>
  );
}

function Tile({ item, selected, available, onSelect }: { item: BackItem; selected: boolean; available: boolean; onSelect: () => void }) {
  const text = unlockText(item);
  return (
    <button
      type="button"
      className={cx(styles.tile, selected && styles.selected, item.owned && styles.owned)}
      data-rarity={item.rarity}
      data-back-tile={item.id}
      aria-current={selected ? 'true' : undefined}
      aria-label={`${item.name}, ${item.rarity}, ${item.equipped ? 'equipped' : item.owned ? 'owned' : 'locked'}`}
      onClick={onSelect}
    >
      <span className={styles.tileArt}>
        <CardBackPreview slug={item.slug} width="100%" locked={!item.owned} animated={item.owned} />
        {!item.owned && (
          <span className={styles.lock} aria-hidden="true">
            <Icon name="lock" />
          </span>
        )}
        {item.equipped && (
          <span className={styles.equippedBadge} aria-hidden="true">
            <Icon name="check" />
          </span>
        )}
      </span>
      <span className={styles.tileName}>{item.name}</span>
      <span className={styles.tileMeta} aria-hidden="true">
        {item.owned ? (item.equipped ? 'Equipped' : 'Owned') : available ? (item.progress ? `${item.progress.current} / ${item.progress.target}` : text.short) : 'Coming with 2.0'}
      </span>
    </button>
  );
}

/**
 * Card-back collection (PARITY 105): the nine backs in catalogue order with rarity, owned or
 * locked with how to unlock them, buy (gold backs), equip, and a large inspect view. Before the
 * 2.0 backend it is a read-only preview.
 */
export default function CardBacksScreen() {
  useAudioScene('menu');
  const backs = useMyCardBacks();
  const gold = useMyGold();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [inspect, setInspect] = useState(false);
  const [confirmBuy, setConfirmBuy] = useState(false);
  const [busy, setBusy] = useState<'buy' | 'equip' | null>(null);
  const [unlocked, setUnlocked] = useState<CardBackRef[]>([]);

  const collection = backs.data;
  const features = cardBackFeatures(collection);
  const items = collection ? backItems(collection, features.available) : [];
  const selected = items.find((i) => i.id === selectedId) ?? items.find((i) => i.equipped) ?? items[0] ?? null;
  const goldAmount = gold.data ?? null;

  const equip = async (item: BackItem) => {
    if (busy !== null) return;
    setBusy('equip');
    try {
      await getServices().cosmetics.equipCardBack(item.id);
      playSound('meta.cardBack.unlock');
      toast({ tone: 'success', message: `${item.name} is now your card back.` });
    } catch (error) {
      if (isDataError(error, 'unavailable')) toast({ tone: 'info', message: `Equipping card backs ${OPENS_WITH_RELEASE}` });
      else toastError(error, `Could not equip ${item.name}. Please try again.`);
    } finally {
      setBusy(null);
    }
  };

  const buy = async (item: BackItem) => {
    if (busy !== null) return;
    setBusy('buy');
    try {
      const purchase = await getServices().cosmetics.buyCardBack(item.id);
      setConfirmBuy(false);
      playSound('meta.purchase');
      setUnlocked([purchase.cardBack]);
    } catch (error) {
      setConfirmBuy(false);
      if (isDataError(error, 'insufficientGold')) {
        const missing = Number(error.details.missing ?? 0);
        toast({ tone: 'warning', message: missing > 0 ? `You need ${formatNumber(missing)} more gold for ${item.name}.` : `Not enough gold for ${item.name}.` });
      } else if (isDataError(error, 'unavailable')) toast({ tone: 'info', message: `Buying card backs ${OPENS_WITH_RELEASE}` });
      else toastError(error, `Could not buy ${item.name}. Please try again.`);
    } finally {
      setBusy(null);
    }
  };

  // Short windows (phones in landscape) stack the showcase above the grid: after a tap, bring the
  // selected back's actions into view instead of changing only the tile border (review M13).
  const select = (id: number) => {
    setSelectedId(id);
    requestAnimationFrame(() => {
      const actions = document.querySelector<HTMLElement>('[data-back-actions]');
      if (!actions || typeof actions.scrollIntoView !== 'function') return;
      const box = actions.getBoundingClientRect();
      if (box.top >= 0 && box.bottom <= window.innerHeight) return;
      actions.scrollIntoView({ block: 'nearest', behavior: document.documentElement.dataset.motion === 'reduce' ? 'auto' : 'smooth' });
    });
  };

  // Arrow keys move through the 3 × 3 grid.
  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!selected) return;
    const index = items.findIndex((i) => i.id === selected.id);
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[event.key];
    if (delta === undefined) return;
    const next = items[index + delta];
    if (!next) return;
    event.preventDefault();
    setSelectedId(next.id);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-back-tile="${next.id}"]`)?.focus());
  };

  let content;
  if (backs.loading) {
    content = (
      <div className={styles.layout} aria-busy="true" aria-label="Loading card backs">
        <Panel variant="ornate" padding="lg" className={styles.showcase}>
          <Skeleton width="max(180px, calc(380 * var(--u)))" height="max(252px, calc(532 * var(--u)))" />
          <Skeleton shape="text" width="60%" />
        </Panel>
        <div className={styles.grid}>
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} height="max(160px, calc(300 * var(--u)))" />
          ))}
        </div>
      </div>
    );
  } else if (backs.error && !collection) {
    content = (
      <Panel variant="ornate" padding="lg" className={styles.failed} role="alert">
        <Icon name="alert" size="2.2em" tone="gold" />
        <h2>We couldn't load your card backs</h2>
        <p>{backs.error.message}</p>
        <Button variant="cta" icon={<Icon name="refresh" />} onClick={() => void backs.reload()}>
          Try again
        </Button>
      </Panel>
    );
  } else if (selected) {
    const text = unlockText(selected);
    const price = selected.priceGold;
    const canBuyThis = features.canBuy && !selected.owned && selected.unlockType === 'gold' && price !== null;
    const short = canBuyThis && goldAmount !== null && price !== null ? Math.max(0, price - goldAmount) : 0;
    // Buying and equipping open with the 2.0 release lock-down (the data layer's flags).
    const closed =
      features.available && !selected.owned && selected.unlockType === 'gold' && !features.canBuy
        ? 'Buying card backs'
        : features.available && selected.owned && !selected.equipped && !features.canEquip
          ? 'Equipping card backs'
          : null;
    content = (
      <div className={styles.layout}>
        <Panel variant="ornate" padding="lg" className={styles.showcase} data-rarity={selected.rarity} aria-labelledby="back-name">
          <div className={styles.stage}>
            <span className={styles.halo} aria-hidden="true" />
            <button type="button" className={styles.inspectButton} onClick={() => setInspect(true)} aria-label={`Inspect ${selected.name}`}>
              <CardBackPreview key={selected.id} slug={selected.slug} large interactive width="min(max(170px, calc(340 * var(--u))), 33vh)" locked={!selected.owned} className={styles.showcaseCard} />
            </button>
          </div>
          <div className={styles.details}>
            <h2 id="back-name" className={styles.backName}>
              {selected.name}
            </h2>
            <div className={styles.chips}>
              <RarityChip rarity={selected.rarity} />
              <Status item={selected} />
            </div>
            <p className={styles.how}>{!features.available ? COMING_TEXT[selected.unlockType] : selected.owned ? ownedText(selected) : text.how}</p>
            {features.available && !selected.owned && selected.progress && (
              <ProgressBar
                value={selected.progress.current}
                max={selected.progress.target}
                label={text.progressLabel ?? 'Progress'}
                text={`${formatNumber(selected.progress.current)} / ${formatNumber(selected.progress.target)}`}
                tone="violet"
                className={styles.progress}
              />
            )}
            <div className={styles.actions} data-back-actions="">
              {selected.owned && !selected.equipped && features.canEquip && (
                <Button variant="cta" tone="teal" loading={busy === 'equip'} disabled={busy === 'buy'} onClick={() => void equip(selected)}>
                  Equip
                </Button>
              )}
              {/* Not enough gold: the price shows, the button is off (review L1); one action at a time (L2). */}
              {canBuyThis && price !== null && (
                <Button variant="cta" tone="teal" icon={<img src={coinUrl} alt="" className={styles.coin} />} disabled={short > 0 || busy !== null} onClick={() => setConfirmBuy(true)}>
                  Buy for {formatNumber(price)}
                </Button>
              )}
              <Button variant="plain" size="sm" onClick={() => setInspect(true)}>
                Inspect <Icon name="eye" />
              </Button>
            </div>
            {closed && (
              <p className={styles.closed}>
                <Icon name="lock" /> {closed} {OPENS_WITH_RELEASE}
              </p>
            )}
            {short > 0 && <p className={styles.short}>You need {formatNumber(short)} more gold. Win games and claim challenge rewards to earn it.</p>}
          </div>
        </Panel>

        <Panel variant="plain" padding="md" className={styles.gridArea} aria-labelledby="collection-title">
          <div className={styles.gridHead}>
            <h2 id="collection-title" className={styles.gridTitle}>
              Collection
            </h2>
            <p className={styles.count}>
              {items.filter((i) => i.owned).length} of {items.length} collected
            </p>
          </div>
          {!features.available && (
            <p className={styles.coming}>
              <Icon name="sparkle" /> Collecting card backs starts with Mysteria 2.0. Until then everyone plays with the Sanctum Seal — have a look at what is coming.
            </p>
          )}
          <div className={styles.grid} role="group" aria-label="Card backs" onKeyDown={onGridKey}>
            {items.map((item) => (
              <Tile key={item.id} item={item} selected={item.id === selected.id} available={features.available} onSelect={() => select(item.id)} />
            ))}
          </div>
        </Panel>

        <Modal open={inspect} onClose={() => setInspect(false)} title={selected.name} size="lg">
          <div className={styles.inspect} data-rarity={selected.rarity}>
            <CardBackPreview slug={selected.slug} large interactive width="min(max(200px, calc(520 * var(--u))), 58vh)" locked={!selected.owned} />
          </div>
        </Modal>

        <ConfirmDialog
          open={confirmBuy}
          title={`Buy ${selected.name}?`}
          message={
            price !== null && (
              <>
                <p>
                  {selected.name} costs {formatNumber(price)} gold.
                </p>
                {goldAmount !== null && <p>{goldAmount >= price ? `You will have ${formatNumber(goldAmount - price)} gold left.` : `You have ${formatNumber(goldAmount)} gold — ${formatNumber(price - goldAmount)} short.`}</p>}
              </>
            )
          }
          confirmLabel={`Buy for ${price !== null ? formatNumber(price) : ''} gold`}
          busy={busy === 'buy'}
          // A purchase: Cancel takes the focus, and the kit ignores the opener's repeated Enter (review H1).
          costly
          onConfirm={() => void buy(selected)}
          onCancel={() => setConfirmBuy(false)}
        />
      </div>
    );
  }

  return (
    <ScreenFrame title="Card backs" onBack={() => back('profile.home')} actions={<HeaderGold />} width="wide">
      <PhoneGold />
      {content}
      {unlocked.length > 0 && <UnlockDialog backs={unlocked} title="Yours!" canEquip={features.canEquip} inCollection onClose={() => setUnlocked([])} />}
    </ScreenFrame>
  );
}
