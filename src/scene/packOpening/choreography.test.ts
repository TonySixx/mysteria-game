import { describe, expect, it } from 'vitest';
import type { Rarity } from '../../domain/types';
import { allEventKeys, arrivalAt, BACK, dueEvents, emptyLog, FLIP, scriptedLog, SETTLE_AT, stagePose, stampFlips, STAGGER, type ChoreoLog } from './choreography';

const rarities: Rarity[] = ['legendary', 'common', 'rare']; // slot 0 centre, 1 left, 2 right
const input = { rarities, hasBack: false, reduced: false, tear: 0 };

/** Runs the event pump from 0 to `until` in 1/60 s steps; returns the fired keys in order. */
function pump(log: ChoreoLog, until: number, opts: Partial<typeof input> = {}) {
  const fired = new Set<string>();
  const order: string[] = [];
  for (let t = 0; t <= until; t += 1 / 60) {
    for (const e of dueEvents(log, t, { ...input, ...opts }, fired)) {
      fired.add(e.key);
      order.push(e.key);
    }
  }
  return order;
}

describe('pack-opening choreography', () => {
  it('sealed: nothing is out of the tome, a tear drag shakes and swells the seal', () => {
    const p = stagePose(emptyLog(3), 1, { ...input, tear: 0.8 });
    expect(p.cards.every((c) => !c.shown)).toBe(true);
    expect(p.pack.shake).toBeGreaterThan(0.3);
    expect(p.pack.seal).toBeCloseTo(0.36);
    expect(stagePose(emptyLog(3), 1, { ...input, reduced: true, tear: 0.8 }).pack.shake).toBe(0);
  });

  it('cards fly out face down and are all in their slots at SETTLE_AT', () => {
    const log = { ...emptyLog(3), openAt: 10 };
    const mid = stagePose(log, 10 + 2, input);
    expect(mid.cards.some((c) => c.shown && c.travel < 1)).toBe(true);
    const done = stagePose(log, 10 + SETTLE_AT, input);
    expect(done.cards.every((c) => c.travel === 1 && c.scale === 1 && c.flip === 0)).toBe(true);
    expect(pump(log, 10 + SETTLE_AT + 0.1)).toEqual(['tear', 'burst', 'settled']);
  });

  it('reveal all turns left, right, then the best (centre) card, never before they arrived', () => {
    const log = stampFlips({ ...emptyLog(3), openAt: 0 }, [true, true, true], 1.0);
    const [centre, left, right] = log.flipAt as number[];
    expect(left).toBeGreaterThanOrEqual(arrivalAt(2, 3));
    expect(right - left).toBeCloseTo(STAGGER);
    expect(centre - right).toBeCloseTo(STAGGER);
  });

  it('the legendary gets its anticipation, a slow turn, a peak of light and a camera push', () => {
    const log = stampFlips({ ...emptyLog(3), openAt: 0 }, [true, false, false], SETTLE_AT);
    const start = log.flipAt[0]!;
    const waiting = stagePose(log, start + FLIP.legendary.wait * 0.8, input).cards[0];
    expect(waiting.flip).toBe(0);
    expect(waiting.anticipation).toBeGreaterThan(0.5);
    expect(waiting.lift).toBeGreaterThan(0.2);
    const peak = stagePose(log, start + FLIP.legendary.wait + FLIP.legendary.turn * 0.5 + 0.2, input);
    expect(peak.cards[0].faceUp).toBe(true);
    expect(peak.cards[0].light).toBeGreaterThan(0.8);
    expect(peak.push).toBeGreaterThan(0.4);
    const rest = stagePose(log, start + 10, input);
    expect(rest.cards[0].flip).toBe(1);
    expect(rest.cards[0].light).toBeCloseTo(0.55, 1);
    // common/rare stay modest
    const all = stampFlips(log, [true, true, true], start + 10);
    const later = stagePose(all, start + 20, input);
    expect(later.cards[1].light).toBeLessThan(later.cards[2].light);
    expect(later.cards[2].light).toBeLessThan(later.cards[0].light);
  });

  it('emits charge, flip and reveal cues per card and flipsDone once every card has turned', () => {
    const log = stampFlips({ ...emptyLog(3), openAt: 0 }, [true, true, true], 1);
    const order = pump(log, 12);
    expect(order.slice(0, 3)).toEqual(['tear', 'burst', 'settled']);
    expect(order.indexOf('face:1')).toBeLessThan(order.indexOf('face:2'));
    expect(order.indexOf('face:2')).toBeLessThan(order.indexOf('face:0'));
    expect(order).toContain('charge:0'); // legendary anticipation
    expect(order).not.toContain('charge:1');
    expect(order[order.length - 1]).toBe('flipsDone');
    const cues = dueEvents(log, 12, input, new Set()).filter((e) => e.key.startsWith('face:'));
    expect(cues.map((e) => e.cue)).toEqual(['pack.reveal.common', 'pack.reveal.rare', 'pack.reveal.legendary']);
  });

  it('a dropped card back rises, is announced, auto-continues and settles after backDone', () => {
    const base = stampFlips({ ...emptyLog(3), openAt: 0 }, [true, true, true], 1);
    const log = { ...base, backAt: 20 };
    const opts = { ...input, hasBack: true };
    expect(stagePose(log, 20 + BACK.rise, opts).back).toMatchObject({ shown: true, rise: 1, settle: 0 });
    const keys = dueEvents(log, 20 + BACK.rise + BACK.hold, opts, new Set(allEventKeys(3).filter((k) => !k.startsWith('back')))).map((e) => e.key);
    expect(keys).toEqual(['backShown', 'backDone']);
    const settled = stagePose({ ...log, backDoneAt: 24 }, 24 + BACK.settle, opts).back;
    expect(settled.settle).toBe(1);
  });

  it('skip: end pose, every face up, nothing fires', () => {
    const log: ChoreoLog = { ...emptyLog(3), skipped: true };
    const p = stagePose(log, 0, { ...input, hasBack: true });
    expect(p.cards.every((c) => c.travel === 1 && c.flip === 1 && c.faceUp)).toBe(true);
    expect(p.back.settle).toBe(1);
    expect(p.pack.seal).toBe(1);
    expect(dueEvents(log, 100, input, new Set())).toEqual([]);
  });

  it('reduced motion: no flight, a short flat turn, no flash, no push', () => {
    const log = stampFlips({ ...emptyLog(3), openAt: 0 }, [true, true, true], 0, true);
    const p = stagePose(log, 0.45, { ...input, reduced: true });
    expect(p.cards.every((c) => c.arc === 0 && c.travel === 1)).toBe(true);
    const end = stagePose(log, 5, { ...input, reduced: true });
    expect(end.cards.every((c) => c.flip === 1)).toBe(true);
    expect(end.push).toBe(0);
    // light never rises above its rest level (no flash)
    for (let t = 0; t < 5; t += 0.05) for (const c of stagePose(log, t, { ...input, reduced: true }).cards) expect(c.light).toBeLessThanOrEqual(0.55 + 1e-9);
  });

  it('scripted logs (pinned screenshots) are deterministic', () => {
    expect(scriptedLog('sealed', [false, false, false], false, false).openAt).toBeNull();
    const a = scriptedLog('revealing', [true, true, true], false, false);
    expect(a).toEqual(scriptedLog('revealing', [true, true, true], false, false));
    expect(a.openAt).toBe(0);
    expect(scriptedLog('summary', [true, true, true], false, true).skipped).toBe(true);
  });

  it('the two decorative backs fly out after the cards and rest in place once settled or skipped', () => {
    const input = { rarities, hasBack: false, reduced: false, tear: 0 };
    const opened = { ...emptyLog(3), openAt: 0 };
    expect(stagePose(emptyLog(3), 1, input).decor.every((d) => !d.shown)).toBe(true);
    const early = stagePose(opened, 1.6, input);
    expect(early.decor[0].travel).toBeLessThanOrEqual(early.cards[0].travel);
    const settled = stagePose(opened, SETTLE_AT + 0.01, input);
    expect(settled.decor.map((d) => d.travel)).toEqual([1, 1]);
    expect(stagePose({ ...emptyLog(3), skipped: true }, 0, input).decor.every((d) => d.shown && d.scale === 1)).toBe(true);
  });

  it('focus: close on the sealed tome, eased back as the covers burst; reduced motion cuts at the tap', () => {
    const input = { rarities, hasBack: false, reduced: false, tear: 0 };
    expect(stagePose(emptyLog(3), 0, input).focus).toBe(1);
    const opened = { ...emptyLog(3), openAt: 0 };
    expect(stagePose(opened, 0.5, input).focus).toBe(1);
    expect(stagePose(opened, 3, input).focus).toBe(0);
    expect(stagePose(opened, 0.01, { ...input, reduced: true }).focus).toBe(0);
    expect(stagePose({ ...emptyLog(3), skipped: true }, 0, input).focus).toBe(0);
  });
});
