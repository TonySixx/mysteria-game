import { describe, expect, it } from 'vitest';
import { REJECTION_MESSAGES } from '../rejections';
import { classifyServerText, isRejectionText, readServerText, rejectionCodeOf, SERVER_REJECTION_CODES } from './serverText';

describe('server texts', () => {
  it('classifies the engine notifications', () => {
    const cases: Array<[string, string | null]> = [
      ['Not enough mana!', 'notEnoughMana'],
      ['Spell costs 1 more due to enemy Spell Breaker!', 'notEnoughMana'],
      ['No space on the field!', 'boardFull'],
      ['Your field is full!', 'boardFull'],
      ['You already have this secret active!', 'secretActive'],
      ['Hero ability already used this turn!', 'heroPowerUsed'],
      ['Frozen unit cannot attack!', 'frozen'],
      ['This unit has already attacked this turn!', 'alreadyAttacked'],
      ['Cannot attack hero while there is a Taunt unit on the field!', 'mustAttackTaunt'],
      ['You must attack the Taunt unit first!', 'mustAttackTaunt'],
      ['Unit does not exist!', 'stale'],
      ['No enemy minions to control!', 'noValidTarget'],
      ['Not your turn!', 'notYourTurn'],
      ['Card "Fireball" was burned because your hand was full!', null],
    ];
    for (const [text, code] of cases) expect(readServerText(text).code, text).toBe(code);
    expect(isRejectionText('Not enough mana!')).toBe(true);
    expect(isRejectionText('Card "X" was burned because your hand was full!')).toBe(false);
  });

  it('translates the Czech texts (PARITY 76)', () => {
    expect(readServerText('Nejste na tahu!')).toEqual({ code: 'notYourTurn', message: REJECTION_MESSAGES.notYourTurn });
    expect(readServerText('Tato jednotka již v tomto kole útočila!')).toEqual({ code: 'alreadyAttacked', message: REJECTION_MESSAGES.alreadyAttacked });
    expect(readServerText('Nepodařilo se spojit hráče').message).toMatch(/match the players/);
  });

  it('maps every agreed server code to a typed reason with an English text', () => {
    for (const [server, code] of Object.entries(SERVER_REJECTION_CODES)) {
      expect(rejectionCodeOf(server)).toBe(code);
      expect(classifyServerText(server, 'whatever the server says')).toEqual({ code, message: REJECTION_MESSAGES[code] });
    }
    expect(classifyServerText('NOT_ENOUGH_MANA', 'Spell costs 2 more due to enemy Spell Breaker!').message).toBe('Spell costs 2 more due to enemy Spell Breaker!');
    expect(classifyServerText('SOMETHING_NEW', 'Not enough mana!').code).toBe('notEnoughMana');
    expect(rejectionCodeOf(null)).toBeNull();
  });
});
