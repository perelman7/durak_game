import { describe, expect, it } from 'vitest';
import { cardId } from '../../src/game/cards';
import { legalActions } from '../../src/game/legal';
import { applyAction } from '../../src/game/round';
import type { GameConfig, GameState } from '../../src/game/types';
import { crownHolder, viewFor } from '../../src/game/view';
import { playRandomGame } from './bots';
import { cards, stateFrom } from './helpers';

describe('crownHolder', () => {
  const base = { hands: { a: ['7H', '9S'], b: ['8D', '6C'], c: ['10S', '7C'] }, trump: 'D' as const };

  it('empty table → attacker', () => {
    expect(crownHolder(stateFrom(base))).toBe('a');
  });
  it('undefended card → defender', () => {
    expect(crownHolder(stateFrom({ ...base, table: [['7S', null]] }))).toBe('b');
  });
  it('all defended → attacker', () => {
    expect(crownHolder(stateFrom({ ...base, table: [['7S', '8S']] }))).toBe('a');
  });
  it('attacker passed → next thrower', () => {
    expect(crownHolder(stateFrom({ ...base, table: [['7S', '8S']], passed: ['a'] }))).toBe('c');
  });
  it('taking → attacker', () => {
    expect(crownHolder(stateFrom({ ...base, table: [['7S', null]], taking: true }))).toBe('a');
  });
  it('everyone passed → null; finished → null', () => {
    expect(crownHolder(stateFrom({ ...base, table: [['7S', null]], taking: true, passed: ['a', 'c'] }))).toBe(
      null,
    );
    expect(crownHolder(stateFrom({ ...base, phase: 'finished' }))).toBe(null);
  });
  it('order of seats starts from attacker', () => {
    const s = stateFrom({ ...base, attacker: 'c', defender: 'a', table: [['7S', '8S']] });
    expect(crownHolder(s)).toBe('c');
    expect(crownHolder({ ...s, passed: ['c'] })).toBe('b');
  });
});

describe('viewFor', () => {
  it('view hides others', () => {
    const s = stateFrom({
      hands: { a: ['7H', '9S'], b: ['8D', '6C', 'AS'], c: ['10S', '7C', 'QH', 'KH'] },
      deck: ['JD', 'JC', '6D'],
      table: [['6S', null]],
      trump: 'D',
    });
    const v = viewFor(s, 'a');
    const json = JSON.stringify(v);
    for (const p of ['b', 'c']) {
      for (const c of s.hands[p]!) {
        expect(json).not.toContain(JSON.stringify(c));
        expect(json).not.toContain(`"${cardId(c)}"`);
      }
    }
    for (const c of ['JD', 'JC']) expect(json).not.toContain(JSON.stringify(cards([c])[0]));
    expect(v.me).toBe('a');
    expect(v.hand).toEqual(s.hands.a);
    expect(v.players).toEqual([
      { id: 'a', cardCount: 2, out: false },
      { id: 'b', cardCount: 3, out: false },
      { id: 'c', cardCount: 4, out: false },
    ]);
    expect(v.deckCount).toBe(3);
    expect(v.trumpCard).toEqual(s.trumpCard);
    expect(v.crown).toBe('b');
  });

  it('view is detached from state', () => {
    const s = stateFrom({ hands: { a: ['7H'], b: ['8D'] }, table: [['6S', null]] });
    const v = viewFor(s, 'a');
    v.hand.pop();
    v.table[0]!.defense = v.table[0]!.attack;
    expect(s.hands.a).toHaveLength(1);
    expect(s.table[0]!.defense).toBe(null);
  });
});

describe('legalActions', () => {
  const configs: GameConfig[] = [
    { deckSize: 36, maxPlayers: 4, mode: 'podkidnoy' },
    { deckSize: 36, maxPlayers: 4, mode: 'perevodnoy' },
  ];

  it('legalActions matches applyAction', () => {
    const states: GameState[] = [];
    let seed = 1;
    while (states.length < 200) {
      const cfg = configs[seed % 2]!;
      const n = 2 + (seed % 3);
      let i = 0;
      playRandomGame(cfg, n, seed++, (s) => {
        if (s.phase === 'playing' && i++ % 7 === 3 && states.length < 200) states.push(s);
      });
    }
    let checked = 0;
    for (const s of states) {
      for (const p of s.players) {
        const legal = legalActions(s, p);
        for (const a of legal) {
          const r = applyAction(s, p, a);
          expect(r.ok, `${p} ${JSON.stringify(a)} → ${r.ok ? '' : r.error}`).toBe(true);
          checked++;
        }
        const attackIds = new Set(
          legal.flatMap((a) => (a.type === 'attack' && a.cards.length === 1 ? [cardId(a.cards[0]!)] : [])),
        );
        for (const c of s.hands[p]!) {
          if (attackIds.has(cardId(c))) continue;
          expect(applyAction(s, p, { type: 'attack', cards: [c] }).ok).toBe(false);
        }
        // остальные одиночные ходы тоже исчерпывающие
        const has = (t: string) => legal.some((a) => a.type === t);
        expect(applyAction(s, p, { type: 'take' }).ok).toBe(has('take'));
        expect(applyAction(s, p, { type: 'pass' }).ok).toBe(has('pass'));
        for (const c of s.hands[p]!) {
          const tr = legal.some((a) => a.type === 'transfer' && cardId(a.cards[0]!) === cardId(c));
          expect(applyAction(s, p, { type: 'transfer', cards: [c] }).ok).toBe(tr);
          s.table.forEach((_, i) => {
            const d = legal.some(
              (a) => a.type === 'defend' && a.attackIndex === i && cardId(a.card) === cardId(c),
            );
            expect(applyAction(s, p, { type: 'defend', attackIndex: i, card: c }).ok).toBe(d);
          });
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
  });
});
