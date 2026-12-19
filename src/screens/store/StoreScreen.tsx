import { useEffect, useMemo, useState } from 'react';
import { audio } from '../../audio';
import { useAudioScene } from '../../audio/react';
import { back, navigate, routeTable } from '../../app/router';
import { getServices, isDataError, userMessage, type CardPack } from '../../data';
import { useMyCardBacks, useMyGold, usePacks, useSession } from '../../data/react/hooks';
import { Button } from '../../ui/components/Button';
import { ConfirmDialog } from '../../ui/components/ConfirmDialog';
import { EmptyState } from '../../ui/components/EmptyState';
import { GoldCounter } from '../../ui/components/GoldCounter';
import { IconButton } from '../../ui/components/IconButton';
import { Panel } from '../../ui/components/Panel';
import { ScreenFrame } from '../../ui/components/ScreenFrame';
import { Skeleton } from '../../ui/components/Skeleton';
import { toast } from '../../ui/components/toastStore';
import { hasUnfinished, packsLeft, useOpeningSession } from '../packs/openingSession';
import { packVariant } from '../packs/packVariant';
import { packContents } from './odds';
import { PackOffer, type Quantity } from './PackOffer';
import { buyPacks, purchaseInFlight } from './purchase';
import styles from './StoreScreen.module.css';

const format = new Intl.NumberFormat('en-US');

interface Pending {
  pack: CardPack;
  quantity: Quantity;
}

const routeExists = (id: string) => routeTable().has(id);

/** Store (`/store`): pack offers, gold, buy with confirm, then straight into the opening. */
export default function StoreScreen() {
  useAudioScene('store');
  const { session } = useSession();
  const userId = session?.userId ?? null;
  const packs = usePacks();
  const gold = useMyGold(userId !== null);
  const backs = useMyCardBacks(userId !== null);
  const record = useOpeningSession((s) => s.record);
  const hydrate = useOpeningSession((s) => s.hydrate);
  const startOpening = useOpeningSession((s) => s.start);

  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<{ packId: number; done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});

  useEffect(() => {
    if (userId) hydrate(userId);
  }, [userId, hydrate]);

  const sorted = useMemo(() => (packs.data ? [...packs.data].sort((a, b) => a.price - b.price || a.id - b.id) : []), [packs.data]);
  const goldAmount = gold.data ?? null;
  // A pack-drop back the player does not own yet exists → packs can still drop one (2.0 backend).
  const backDropHint = !!backs.data?.backs.some((b) => b.unlockType === 'pack_drop' && !b.owned);
  const unfinished = record && record.userId === userId && hasUnfinished(record) ? record : null;
  const canEarn = routeExists('challenges.home');

  async function purchase({ pack, quantity }: Pending) {
    if (!userId || purchaseInFlight()) return;
    setErrors((e) => ({ ...e, [pack.id]: '' }));
    setBusy({ packId: pack.id, done: 0, total: quantity });
    const outcome = await buyPacks(pack, quantity, (id) => getServices().store.buyPack(id), (done, total) => setBusy({ packId: pack.id, done, total }));
    setConfirm(null);
    setBusy(null);
    if (!outcome) return;
    const { bought, error, requested } = outcome;
    if (bought.length > 0) {
      audio().play('meta.purchase');
      startOpening(userId, bought, sorted);
      if (error) {
        toast({
          tone: 'warning',
          title: `Bought ${bought.length} of ${requested} packs`,
          message: `${userMessage(error)} The packs you bought are opening now.`,
          duration: 7000,
        });
      }
      navigate('packs.open');
      return;
    }
    const message = failureText(error);
    setErrors((e) => ({ ...e, [pack.id]: message }));
    toast({ tone: 'error', title: 'Purchase failed', message, key: 'store-purchase' });
  }

  const actions = (
    <div className={styles.actions}>
      {routeExists('collection.home') && <IconButton icon="cards" label="Collection" size="md" onClick={() => navigate('collection.home')} />}
      {goldAmount !== null ? <GoldCounter amount={goldAmount} size="md" /> : gold.error ? null : <Skeleton width="9em" height="2.4em" shape="round" />}
    </div>
  );

  return (
    <ScreenFrame title="Card Store" onBack={() => back('menu.home')} actions={actions} width="wide">
      {unfinished && (
        <Panel variant="plain" padding="sm" className={styles.resume} role="region" aria-label="Unopened packs">
          <span className={styles.resumeText}>
            {packsLeft(unfinished) > 0 ? `You have ${packsLeft(unfinished)} unopened ${packsLeft(unfinished) === 1 ? 'pack' : 'packs'}.` : 'Your last pack is waiting for you.'}
          </span>
          <Button variant="cta" tone="sapphire" size="sm" onClick={() => navigate('packs.open')}>
            Continue opening
          </Button>
        </Panel>
      )}

      {packs.loading ? (
        <div className={styles.shelf} aria-busy="true" aria-label="Loading packs">
          {[0, 1].map((i) => (
            <Panel key={i} variant="ornate" padding="md" className={styles.skeleton}>
              <Skeleton width="60%" height="45%" shape="rect" />
              <Skeleton width="70%" height="1.6em" shape="text" />
              <Skeleton width="85%" shape="text" lines={2} />
              <Skeleton width="60%" height="2.6em" shape="round" />
            </Panel>
          ))}
        </div>
      ) : packs.error && !packs.data ? (
        <EmptyState
          icon="alert"
          title="The store could not be loaded"
          message={userMessage(packs.error)}
          action={
            <Button variant="cta" size="sm" onClick={() => void packs.reload()}>
              Try again
            </Button>
          }
        />
      ) : sorted.length === 0 ? (
        <EmptyState
          icon="pack"
          title="No packs on sale right now"
          message="Check back later — new packs arrive with updates."
          action={
            <Button variant="cta" tone="violet" size="sm" onClick={() => back('menu.home')}>
              Back to the menu
            </Button>
          }
        />
      ) : (
        <div className={styles.shelf}>
          {sorted.map((pack) => (
            <PackOffer
              key={pack.id}
              pack={pack}
              variant={packVariant(pack, sorted)}
              contents={packContents(pack)}
              gold={goldAmount}
              busy={busy?.packId === pack.id}
              locked={busy !== null}
              progress={busy?.packId === pack.id ? { done: busy.done, total: busy.total } : null}
              backDropHint={backDropHint}
              error={errors[pack.id] || null}
              onBuy={(quantity) => setConfirm({ pack, quantity })}
              onEarnGold={canEarn ? () => navigate('challenges.home') : undefined}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        costly
        open={confirm !== null}
        title={confirm ? (confirm.quantity === 1 ? `Buy ${confirm.pack.name}?` : `Buy ${confirm.quantity} × ${confirm.pack.name}?`) : ''}
        message={confirm ? <ConfirmText pending={confirm} gold={goldAmount} progress={busy} /> : null}
        confirmLabel={confirm ? `Pay ${format.format(confirm.pack.price * confirm.quantity)} gold` : 'Pay'}
        busy={busy !== null}
        onCancel={() => {
          if (busy === null) setConfirm(null);
        }}
        onConfirm={() => {
          if (confirm && busy === null) void purchase(confirm);
        }}
      />
    </ScreenFrame>
  );
}

function ConfirmText({ pending, gold, progress }: { pending: Pending; gold: number | null; progress: { done: number; total: number } | null }) {
  const total = pending.pack.price * pending.quantity;
  return (
    <>
      <p className={styles.confirmLine}>
        {pending.quantity > 1 ? `${pending.quantity} × ${format.format(pending.pack.price)} gold = ` : ''}
        <strong>{format.format(total)} gold</strong>
      </p>
      {progress ? (
        <p className={styles.confirmMuted} role="status">
          {progress.total > 1 ? `Buying pack ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : 'Buying…'}
        </p>
      ) : (
        <>
          {gold !== null && <p className={styles.confirmMuted}>You will have {format.format(Math.max(0, gold - total))} gold left.</p>}
          <p className={styles.confirmMuted}>{pending.quantity > 1 ? 'The packs open one after another right away.' : 'The pack opens right away.'}</p>
        </>
      )}
    </>
  );
}

function failureText(error: unknown): string {
  if (isDataError(error, 'insufficientGold')) return userMessage(error);
  if (isDataError(error, 'network')) return `${userMessage(error)} If your gold went down, the cards are already in your collection.`;
  return userMessage(error);
}
