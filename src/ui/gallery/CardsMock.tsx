import { useState } from 'react';
import wisp from '../../assets/images/card-art/512/arcane-wisp.webp';
import dragon from '../../assets/images/card-art/1024/sacred-dragon.webp';
import giant from '../../assets/images/card-art/512/frost-giant.webp';
import fireball from '../../assets/images/card-art/512/fireball.webp';
import guardian from '../../assets/images/card-art/512/angel-guardian.webp';
import explosion from '../../assets/images/card-art/512/arcane-explosion.webp';
import counterspell from '../../assets/images/card-art/512/counterspell.webp';
import colossus from '../../assets/images/card-art/512/ancient-colossus.webp';
import colossusVideo from '../../assets/videos/ancient-colossus.mp4';
import { CardTile, CardTileSkeleton } from '../components/CardTile';
import type { CardTileCard } from '../components/cardTileModel';
import { IconButton } from '../components/IconButton';
import styles from './CardsMock.module.css';

const card = (c: Partial<CardTileCard> & Pick<CardTileCard, 'name' | 'manaCost'>): CardTileCard => ({
  type: 'unit',
  rarity: 'common',
  attack: null,
  health: null,
  effect: '',
  image: '',
  ...c,
});

const WISP = card({ name: 'Arcane Wisp', manaCost: 1, attack: 1, health: 2, effect: 'Taunt.' });
const DRAGON = card({ name: 'Sacred Dragon', manaCost: 7, attack: 7, health: 7, rarity: 'legendary', effect: 'Battlecry: restore 7 health to your hero.' });
const GIANT = card({ name: 'Frost Giant', manaCost: 5, attack: 4, health: 6, rarity: 'rare', effect: 'Freeze any minion damaged by this.' });
const FIREBALL = card({ name: 'Fireball', manaCost: 4, type: 'spell', rarity: 'common', effect: 'Deal 6 damage.' });
const GUARDIAN = card({ name: 'Angel Guardian', manaCost: 4, attack: 3, health: 6, rarity: 'rare', effect: 'Divine shield. At the end of your turn, restore 2 health to your hero.' });
const EXPLOSION = card({ name: 'Arcane Explosion', manaCost: 2, type: 'spell', rarity: 'epic', effect: 'Deal 1 damage to all enemy minions.' });
const COUNTER = card({ name: 'Counterspell', manaCost: 3, type: 'secret', rarity: 'epic', effect: 'Secret: when your opponent casts a spell, counter it.' });
const COLOSSUS = card({ name: 'Ancient Colossus', manaCost: 9, attack: 10, health: 10, rarity: 'legendary', effect: 'Battlecry: destroy all other minions. Overload: lose your next turn and all of your mana crystals.' });

/** `?v2=1&dev=ui&view=cards`: CardTile look-compare against pack-opening.png, states, rows, inspect. */
const MANY = typeof location !== 'undefined' && new URLSearchParams(location.search).get('many') === '1';
const POOL = [
  [FIREBALL, fireball],
  [GUARDIAN, guardian],
  [EXPLOSION, explosion],
  [COUNTER, counterspell],
  [COLOSSUS, colossus],
  [WISP, wisp],
  [GIANT, giant],
] as const;

export function CardsMock() {
  const [video, setVideo] = useState(false);
  if (MANY) {
    // perf check: 150 tiles at collection size (`&many=1`)
    return (
      <div className={styles.page}>
        <section className={styles.many} aria-label="150 tiles">
          {Array.from({ length: 150 }, (_, i) => {
            const [c, art] = POOL[i % POOL.length];
            return <CardTile key={i} size="grid" card={c} artUrl={art} owned={(i % 3) + 1} as="button" hoverFx />;
          })}
        </section>
      </div>
    );
  }
  return (
    <div className={styles.page}>
      <section className={styles.pack} aria-label="Pack reference layout">
        <div className={styles.wisp}>
          <CardTile size="grid" card={WISP} artUrl={wisp} />
        </div>
        <div className={styles.dragon}>
          <CardTile size="inspect" card={DRAGON} artUrl={dragon} className={styles.fill} />
        </div>
        <div className={styles.giant}>
          <CardTile size="grid" card={GIANT} artUrl={giant} />
        </div>
      </section>
      <section className={styles.grid} aria-label="Grid states">
        <CardTile size="grid" card={FIREBALL} artUrl={fireball} owned={2} as="button" hoverFx />
        <CardTile size="grid" card={GUARDIAN} artUrl={guardian} owned={2} inDeck={1} selected as="button" hoverFx />
        <CardTile size="grid" card={EXPLOSION} artUrl={explosion} owned={1} isNew as="button" hoverFx />
        <CardTile size="grid" card={COUNTER} artUrl={counterspell} owned={1} as="button" hoverFx />
        <CardTile size="grid" card={COLOSSUS} artUrl={colossus} notOwned />
        <CardTile size="grid" card={WISP} artUrl={wisp} owned={2} inDeck={2} atLimit as="button" />
        <CardTile size="grid" card={GIANT} artUrl={giant} invalid as="button" />
        <CardTile size="grid" card={card({ name: 'Unknown Thing', manaCost: 0, rarity: null, attack: 1, health: 1 })} disabled />
        <CardTileSkeleton size="grid" />
      </section>
      <section className={styles.side}>
        <div className={styles.rows} aria-label="Deck list rows">
          {[FIREBALL, GUARDIAN, EXPLOSION, COUNTER, COLOSSUS, WISP].map((c, i) => (
            <CardTile
              key={c.name}
              size="row"
              card={c}
              artUrl={[fireball, guardian, explosion, counterspell, colossus, wisp][i]}
              inDeck={c.rarity === 'legendary' ? 1 : 2}
              atLimit={i === 5}
              selected={i === 1}
              hoverFx
              trailing={
                <>
                  <IconButton icon="minus" label={`Remove ${c.name}`} size="sm" />
                  <IconButton icon="plus" label={`Add ${c.name}`} size="sm" disabled={i === 5} />
                </>
              }
            />
          ))}
          <CardTileSkeleton size="row" />
        </div>
        <div className={styles.inspect}>
          <CardTile
            size="inspect"
            card={COLOSSUS}
            artUrl={colossus}
            videoUrl={colossusVideo}
            playVideo={video}
            owned={1}
            onPointerEnter={() => setVideo(true)}
            onPointerLeave={() => setVideo(false)}
            hoverFx
          />
        </div>
      </section>
    </div>
  );
}
