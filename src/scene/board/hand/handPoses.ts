import type { CardPose } from './handFan';

const KEEP = 40;

/**
 * Where each hand card was last drawn (view units), written every frame by the hand pieces, so a
 * played card's flight (cue `card.play`) leaves from exactly where the card was: own cards by id,
 * the opponent's backs by hand index.
 */
export class HandPoses {
  private readonly own = new Map<string, CardPose>();
  private readonly backs: CardPose[] = [];

  setOwn(id: string, x: number, y: number, roll: number, h: number, z: number): void {
    let p = this.own.get(id);
    if (!p) {
      // Cards that left long ago go first (a played card is read in the frame it leaves).
      if (this.own.size >= KEEP) {
        const oldest = this.own.keys().next().value;
        if (oldest !== undefined) this.own.delete(oldest);
      }
      p = { x, y, roll, h, z };
      this.own.set(id, p);
      return;
    }
    p.x = x;
    p.y = y;
    p.roll = roll;
    p.h = h;
    p.z = z;
  }

  /** A back is drawn turned away: its roll is mirrored into the flight's frame. */
  setBack(index: number, x: number, y: number, roll: number, h: number, z: number): void {
    const p = this.backs[index];
    if (!p) {
      this.backs[index] = { x, y, roll: -roll, h, z };
      return;
    }
    p.x = x;
    p.y = y;
    p.roll = -roll;
    p.h = h;
    p.z = z;
  }

  /** Copies the own card's last pose into `out`; false when it was never drawn. */
  ownPose(id: string, out: CardPose): boolean {
    const p = this.own.get(id);
    if (!p) return false;
    Object.assign(out, p);
    return true;
  }

  backPose(index: number, out: CardPose): boolean {
    const p = this.backs[index];
    if (!p) return false;
    Object.assign(out, p);
    return true;
  }
}
