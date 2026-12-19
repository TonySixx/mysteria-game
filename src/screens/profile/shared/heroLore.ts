/**
 * Flavour text of the six heroes that the database does not hold: the hero-picker quotes of the
 * 1.x client (PARITY §3.5, checklist 92) and an element label. Names, power names, costs and
 * power descriptions always come from the data (`HeroDef`). Keyed by `HeroDef.image`.
 */
import type { SoundId } from '../../../audio';

export interface HeroLore {
  /** Picker quote, verbatim from 1.x `HeroSelector`. */
  quote: string;
  /** School of magic shown as a small tag (PARITY §3.5 suggested elements). */
  element: string;
  /** Intro voice line (WP-AUDIO, `match` pack). */
  voice: SoundId;
}

const LORE: Readonly<Record<string, HeroLore>> = {
  mage: { quote: 'Knowledge is power, and I have plenty of both.', element: 'Fire', voice: 'voice.intro.mage' },
  priest: { quote: 'The Light shall bring victory!', element: 'Holy', voice: 'voice.intro.priest' },
  seer: { quote: "I see your future... and it's going to cost you 2 mana.", element: 'Arcane', voice: 'voice.intro.seer' },
  defender: { quote: "Hide behind me! No, seriously, that's literally my job.", element: 'Earth', voice: 'voice.intro.defender' },
  warrior: { quote: "I don't always hit things... but when I do, I hit them harder!", element: 'Might', voice: 'voice.intro.warrior' },
  frostmage: { quote: "Winter is coming... and it's going to freeze your board!", element: 'Frost', voice: 'voice.intro.frostmage' },
};

export function heroLore(image: string | null | undefined): HeroLore | null {
  return (image && LORE[image]) || null;
}
