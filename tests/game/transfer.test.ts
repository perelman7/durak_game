import { describe, expect, it } from 'vitest';
import { applyAction } from '../../src/game/round';
import type { Action, ActionResult, GameState } from '../../src/game/types';
import { card, cards, stateFrom } from './helpers';

const atk = (...ids: string[]): Action => ({ type: 'attack', cards: cards(ids) });
const tr = (...ids: string[]): Action => ({ type: 'transfer', cards: cards(ids) });
const def = (attackIndex: number, id: string): Action => ({ type: 'defend', attackIndex, card: card(id) });
const PEREVOD = { mode: 'perevodnoy' } as const;

function ok(r: ActionResult): GameState {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.state;
}
function err(r: ActionResult): string {
  if (r.ok) throw new Error('expected error');
  return r.error;
}

describe('transfer', () => {
  it('transfer moves defense to next', () => {
    const s0 = stateFrom({
      hands: { a: ['7H', '8D'], b: ['7S', '9C'], c: ['6C', '6D', 'JH'] },
      config: PEREVOD,
      trump: 'D',
    });
    const s1 = ok(applyAction(s0, 'a', atk('7H')));
    const s2 = ok(applyAction(s1, 'b', tr('7S')));
    expect(s2.defender).toBe('c');
    expect(s2.attacker).toBe('b');
    expect(s2.table).toEqual([
      { attack: card('7H'), defense: null },
      { attack: card('7S'), defense: null },
    ]);
    expect(s2.hands.b).toEqual(cards(['9C']));
    expect(s2.passed).toEqual([]);
    expect(s2.roundLimit).toBe(3);
    expect(s2.events).toEqual([{ type: 'transfer', player: 'b', cards: cards(['7S']) }]);
    expect(s2.version).toBe(s1.version + 1);
  });

  it('first round limit is capped at 5', () => {
    const s = stateFrom({
      hands: { a: ['8H'], b: ['7S', '7C'], c: ['6C', '6D', 'JH', 'QH', 'KH', 'AH'] },
      table: [['7H', null], ['7D', null]],
      config: PEREVOD,
      firstRound: true,
      roundLimit: 5,
      trump: 'D',
    });
    const r = ok(applyAction(s, 'b', tr('7S', '7C')));
    expect(r.table).toHaveLength(4);
    expect(r.roundLimit).toBe(5); // min(5, 6)
    expect(ok(applyAction({ ...s, firstRound: false }, 'b', tr('7S'))).roundLimit).toBe(6);
  });

  it('transfer blocked when defended', () => {
    const s = stateFrom({
      hands: { a: ['8D'], b: ['7S', '9H'], c: ['6C', '6D', 'JH'] },
      table: [['7H', null], ['7C', null]],
      config: PEREVOD,
      trump: 'D',
    });
    const s1 = ok(applyAction(s, 'b', def(0, '9H')));
    expect(err(applyAction(s1, 'b', tr('7S')))).toBe('transfer-not-allowed');
  });

  it('transfer blocked when next has too few cards', () => {
    const s = stateFrom({
      hands: { a: ['8D'], b: ['7S'], c: ['6C'] },
      table: [['7H', null]],
      config: PEREVOD,
    });
    expect(err(applyAction(s, 'b', tr('7S')))).toBe('transfer-not-allowed');
  });

  it('transfer blocked: wrong rank, not defender, taking, empty table', () => {
    const base = {
      hands: { a: ['7D', '8D'], b: ['7S', '8S'], c: ['6C', '6D', 'JH'] },
      table: [['7H', null]] as [string, null][],
      config: PEREVOD,
    };
    expect(err(applyAction(stateFrom(base), 'b', tr('8S')))).toBe('transfer-not-allowed');
    expect(err(applyAction(stateFrom(base), 'a', tr('7D')))).toBe('transfer-not-allowed');
    expect(err(applyAction(stateFrom({ ...base, taking: true }), 'b', tr('7S')))).toBe(
      'transfer-not-allowed',
    );
    expect(err(applyAction(stateFrom({ ...base, table: [] }), 'b', tr('7S')))).toBe(
      'transfer-not-allowed',
    );
    expect(err(applyAction(stateFrom(base), 'b', tr()))).toBe('transfer-not-allowed');
  });

  it('transfer in podkidnoy', () => {
    const s = stateFrom({
      hands: { a: ['8D'], b: ['7S'], c: ['6C', '6D', 'JH'] },
      table: [['7H', null]],
    });
    expect(err(applyAction(s, 'b', tr('7S')))).toBe('transfer-not-allowed');
  });

  it('transfer back in 2 players', () => {
    const s0 = stateFrom({
      hands: { a: ['7H', '8D', '9D'], b: ['7S', '9C'] },
      config: PEREVOD,
      trump: 'D',
    });
    const s1 = ok(applyAction(s0, 'a', atk('7H')));
    const s2 = ok(applyAction(s1, 'b', tr('7S')));
    expect(s2.attacker).toBe('b');
    expect(s2.defender).toBe('a');
    expect(s2.roundLimit).toBe(2);
    // теперь отбивается a
    const s3 = ok(applyAction(s2, 'a', def(0, '8D')));
    expect(s3.table[0]!.defense).toEqual(card('8D'));
  });

  it('transfer skips out players', () => {
    const s = stateFrom({
      hands: { a: ['8D'], b: ['7S'], c: [], d: ['6C', '6D'] },
      table: [['7H', null]],
      out: ['c'],
      config: PEREVOD,
    });
    const r = ok(applyAction(s, 'b', tr('7S')));
    expect(r.defender).toBe('d');
    expect(r.attacker).toBe('b');
  });
});
