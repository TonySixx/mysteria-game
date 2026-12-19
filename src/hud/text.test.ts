import { describe, expect, it } from 'vitest';
import { readRewards, signed } from './gameover/rewards';
import { GAME_GONE_NOTICE } from '../net/protocol/SocketGameConnection';
import { REJECTION_MESSAGES } from '../net/rejections';
import { aiLabel, finalBlowText, NET_TEXT, notCountedText, outcomeOf, plainName, resultReasonText } from './text';

const names = { self: 'Ignis', opponent: 'Thorne' };

describe('result texts', () => {
  it('maps the result to the player’s outcome', () => {
    expect(outcomeOf({ winner: 'self', reason: 'heroDefeated' })).toBe('victory');
    expect(outcomeOf({ winner: 'opponent', reason: 'surrender' })).toBe('defeat');
    expect(outcomeOf({ winner: 'draw', reason: 'draw' })).toBe('draw');
  });

  it('infers who surrendered when the server did not say', () => {
    expect(resultReasonText({ winner: 'self', reason: 'surrender' }, names)).toBe('Thorne surrendered.');
    expect(resultReasonText({ winner: 'opponent', reason: 'surrender' }, names)).toBe('You surrendered.');
    expect(resultReasonText({ winner: 'self', reason: 'unknown' }, names)).toBe('The game has ended.');
  });

  it('describes the final blow by card, hero power or fatigue', () => {
    const base = { target: 'self' as const, source: null, card: null, abilityName: null, amount: 3, cause: null };
    expect(finalBlowText({ ...base, cause: 'fatigue' }, names)).toBe('Your deck ran dry: fatigue dealt the final blow.');
    expect(finalBlowText({ ...base, target: 'opponent', cause: 'fatigue' }, names)).toBe("Thorne's deck ran dry: fatigue dealt the final blow.");
    expect(finalBlowText({ ...base, source: { kind: 'hero', side: 'opponent' }, abilityName: 'Fireblast' }, names)).toBe('Final blow: hero power Fireblast dealing 3 damage.');
    expect(finalBlowText(null, names)).toBeNull();
    expect(finalBlowText(base, names)).toBeNull();
  });

  it('explains every "did not count" reason in words', () => {
    expect(notCountedText('leftEarly')).toMatch(/counts as a loss/);
    expect(notCountedText('leftEarly', true)).not.toMatch(/loss/);
    expect(notCountedText('opponentLeftEarly')).toMatch(/opponent left before turn 4/);
    expect(notCountedText('sameOpponentCap')).toMatch(/5 times today/);
    expect(notCountedText('aiDailyCap')).toMatch(/20 rewarded wins/);
    expect(notCountedText('somethingNew')).toBe('This game does not count for rewards.');
  });

  it('labels the AI difficulty', () => {
    expect(aiLabel('hard')).toBe('AI · Hard');
    expect(aiLabel('normal')).toBe('AI · Medium');
    expect(aiLabel(null)).toBe('AI');
  });
});

describe('readRewards', () => {
  it('reads the v2 summary and tolerates a 1.x payload', () => {
    expect(readRewards({ gold: 15, completedChallenges: [], challengeProgress: [] })).toMatchObject({ gold: 15, rank: null, counts: true, recorded: true, delayed: false });
    const full = readRewards({
      gold: 50,
      rank: { before: 1000, after: 1025, delta: 25 },
      completedChallenges: [{ name: 'Win 3', rewardGold: 100 }, { rewardGold: 5 }],
      challengeProgress: [{ name: 'Cast', progress: 2, target: 0 }],
      unlockedCardBacks: [{ id: 4, slug: 'starfall', name: 'Starfall', rarity: 'epic' }],
      countsForRewards: false,
      blockedReason: 'sameOpponentCap',
      recorded: false,
    });
    expect(full).toMatchObject({
      rank: { before: 1000, after: 1025, delta: 25 },
      completedChallenges: [{ name: 'Win 3', rewardGold: 100 }],
      challengeProgress: [{ name: 'Cast', progress: 2, target: 1 }],
      unlockedCardBacks: [{ id: '4', name: 'Starfall', rarity: 'epic' }],
      counts: false,
      blockedReason: 'sameOpponentCap',
      recorded: false,
    });
    expect(readRewards(null)).toBeNull();
    expect(readRewards({ gold: 'lots', rank: { before: 'x' } })).toMatchObject({ gold: 0, rank: null });
  });

  it('signs numbers for display', () => {
    expect(signed(25)).toBe('+25');
    expect(signed(-25)).toBe('\u221225');
    expect(signed(0)).toBe('\u00b10');
  });
});

describe('plainName', () => {
  it('drops the AI suffix only in AI games', () => {
    expect(plainName('Ragna Ironfist (AI)', true)).toBe('Ragna Ironfist');
    expect(plainName('Neo (AI)', false)).toBe('Neo (AI)');
  });
});

describe('NET_TEXT', () => {
  it('matches the texts the connection sends', () => {
    expect(NET_TEXT.gameGone).toBe(GAME_GONE_NOTICE);
    expect(NET_TEXT.unconfirmed).toBe(REJECTION_MESSAGES.unconfirmed);
  });
});
