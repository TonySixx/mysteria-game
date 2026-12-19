import { Button } from '../components/Button';
import { CrystalHexButton } from '../components/CrystalHexButton';
import { IconButton } from '../components/IconButton';
import { ManaBar } from '../components/ManaBar';
import { Pill } from '../components/Pill';
import packUrl from '../../assets/images/basic_pack.png';
import styles from './SceneMocks.module.css';

/** UI parts of references/C/battlefield.png (END TURN, mana rail, surrender flag). */
export function HudMock() {
  return (
    <div className={styles.layer}>
      <IconButton className={styles.flag} icon="flag" label="Surrender" />
      <CrystalHexButton className={styles.endTurn} forceState="hover">
        End
        <br />
        Turn
      </CrystalHexButton>
      <ManaBar className={styles.mana} current={7} max={10} />
    </div>
  );
}

/** UI parts of references/C/pack-opening.png (back arrow, pack counter, REVEAL ALL). */
export function PackMock() {
  return (
    <div className={styles.layer}>
      <IconButton className={styles.backArrow} icon="arrowLeft" label="Back" />
      <Pill className={styles.packs} size="lg" lead={<img src={packUrl} alt="" />}>
        x3
      </Pill>
      <div className={styles.reveal}>
        <Button variant="cta" tone="sapphire" size="lg">
          Reveal All
        </Button>
      </div>
    </div>
  );
}
