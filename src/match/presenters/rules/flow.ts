import { heroRef } from '../../../domain/entities';
import type { GameEvent, GameEventOf } from '../../../domain/events';
import { otherSide, type Side } from '../../../domain/types';
import { cue } from '../../cues';
import type { BeatRule, BeatSpec, TimedCue } from '../../director/planner';
import { at, fx, sfx } from '../compose';
import { TIMINGS } from '../timings';

/** Game intro: heroes arrive, the first player's hero speaks first, then the other. */
export const gameStartRule: BeatRule = {
  id: 'gameStart',
  match: (queue) => (queue[0].type === 'gameStarted' ? 1 : 0),
  build(events, ctx) {
    const e = events[0] as GameEventOf<'gameStarted'>;
    const t = TIMINGS.intro;
    const first = e.firstSide;
    const second = otherSide(first);
    const heroImage = (side: Side) => ctx.presented.players[side].hero.image;
    return {
      kind: 'gameStart',
      duration: t.duration,
      hold: t.hold,
      cues: [
        at(0, cue('game.start', { firstSide: first, duration: t.duration })),
        at(t.firstLineAt, cue('voice.line', { side: first, heroImage: heroImage(first), line: 'intro' })),
        at(t.secondLineAt, cue('voice.line', { side: second, heroImage: heroImage(second), line: 'intro' })),
      ],
    };
  },
};

function isThaw(e: GameEvent | undefined): e is GameEventOf<'keywordLost'> {
  return e !== undefined && e.type === 'keywordLost' && e.keyword === 'frozen' && e.source === null;
}

/**
 * Turn change as one moment: [turnEnded] + turnStarted + the turn-start mana refill + units that
 * thaw. The banner and the ley-line flow happen together; mana fills as the banner settles.
 */
export const turnRule: BeatRule = {
  id: 'turn',
  match(queue) {
    let i = 0;
    if (queue[i]?.type === 'turnEnded') i += 1;
    const started = queue[i];
    if (started?.type !== 'turnStarted') return i; // a lone turnEnded
    i += 1;
    const mana = queue[i];
    if (mana?.type === 'manaChanged' && mana.side === started.side && mana.reason === 'turnStart') i += 1;
    while (isThaw(queue[i])) i += 1;
    return i;
  },
  build(events, ctx) {
    const ended = events.find((e): e is GameEventOf<'turnEnded'> => e.type === 'turnEnded');
    const started = events.find((e): e is GameEventOf<'turnStarted'> => e.type === 'turnStarted');
    const cues: TimedCue[] = [];
    const commitAt: number[] = [];
    if (!started) {
      const side = ended?.side ?? ctx.presented.activeSide;
      return {
        kind: 'turnEnd',
        ...TIMINGS.turnEnd,
        cues: [at(0, cue('turn.end', { side })), sfx(0, 'turn.end')],
        claimsOwnAction: side === 'self' && ctx.expect?.kind === 'endTurn',
      };
    }
    const t = started.side === 'self' ? TIMINGS.turn.self : TIMINGS.turn.opponent;
    const startAt = ended ? 0.05 : 0;
    let thawIndex = 0;
    let end = t.duration;
    for (const e of events) {
      switch (e.type) {
        case 'turnEnded':
          commitAt.push(0);
          cues.push(at(0, cue('turn.end', { side: e.side })), sfx(0, 'turn.end'));
          break;
        case 'turnStarted':
          commitAt.push(startAt);
          cues.push(
            at(startAt, cue('turn.start', { side: e.side, turn: e.turn, bannerFor: t.banner })),
            sfx(startAt, e.side === 'self' ? 'turn.start.self' : 'turn.start.opponent'),
          );
          break;
        case 'manaChanged':
          commitAt.push(TIMINGS.turn.manaAt);
          cues.push(at(TIMINGS.turn.manaAt, cue('mana.change', { side: e.side, delta: e.delta, reason: e.reason, mana: e.mana, maxMana: e.maxMana })));
          break;
        case 'keywordLost': {
          const time = TIMINGS.turn.thawAt + TIMINGS.turn.thawGap * thawIndex;
          thawIndex += 1;
          commitAt.push(time);
          cues.push(
            at(time, cue('unit.keyword', { unit: e.unit, keyword: e.keyword, gained: false, refreshed: false })),
            fx(time, 'keyword.thaw', null, [e.unit], 'frost'),
          );
          end = Math.max(end, time + 0.5);
          break;
        }
        default:
          commitAt.push(commitAt.length > 0 ? commitAt[commitAt.length - 1] : 0);
          break;
      }
    }
    if (thawIndex > 0) cues.push(sfx(TIMINGS.turn.thawAt, 'unit.thaw'));
    return {
      kind: 'turnStart',
      duration: end,
      hold: Math.max(t.hold, commitAt[commitAt.length - 1] ?? 0),
      commitAt,
      cues,
      claimsOwnAction: ended?.side === 'self' && ctx.expect?.kind === 'endTurn',
    };
  },
};

/**
 * The end. The lethal blow already played its slow motion in the beat that dealt it; here the
 * fallen hero(es) break, the camera settles on them, and the result is revealed (`revealAt`).
 */
export const gameOverRule: BeatRule = {
  id: 'gameOver',
  match: (queue) => (queue[0].type === 'gameOver' ? 1 : 0),
  build(events, ctx): BeatSpec {
    const e = events[0] as GameEventOf<'gameOver'>;
    const t = TIMINGS.gameOver;
    const losers: Side[] = e.winner === 'draw' ? ['self', 'opponent'] : [otherSide(e.winner)];
    const cues: TimedCue[] = [];
    for (const side of losers) {
      cues.push(at(0, cue('hero.defeat', { side, reason: e.reason, duration: t.defeatFor })));
      if (e.reason === 'heroDefeated') cues.push(fx(0, 'hero.defeat', null, [heroRef(side)]));
    }
    cues.push(sfx(0.15, 'hero.defeat'));
    if (losers.length === 1) cues.push(at(0, cue('camera.focus', { on: heroRef(losers[0]), strength: 'subtle', duration: t.revealAt })));
    const finalBlow = e.reason === 'heroDefeated' ? ctx.finalBlow : null;
    cues.push(
      at(0, cue('game.over', { result: { winner: e.winner, reason: e.reason, surrenderedBy: e.surrenderedBy }, finalBlow, revealAt: t.revealAt })),
      sfx(t.revealAt, e.winner === 'draw' ? 'game.draw' : e.winner === 'self' ? 'game.victory' : 'game.defeat'),
    );
    return { kind: 'gameOver', duration: t.duration, hold: t.hold, commitAt: t.revealAt, cues, accents: ['gameOver'] };
  },
};
