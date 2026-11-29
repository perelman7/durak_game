import { describe, expect, it } from 'vitest';
import { viewFor } from '../../src/game/view';
import { seatPositions } from '../../src/ui/table/layout';
import { stateFrom } from '../game/helpers';

function viewOf(players: string[], me: string) {
  const hands: Record<string, string[]> = {};
  for (const p of players) hands[p] = [];
  return viewFor(stateFrom({ hands, players }), me);
}

describe('seatPositions', () => {
  it('two players: opponent on top centre', () => {
    const pos = seatPositions(viewOf(['a', 'b'], 'a'));
    expect(pos.a).toEqual({ x: 0.5, y: 1 });
    expect(pos.b!.x).toBeCloseTo(0.5);
    expect(pos.b!.y).toBeCloseTo(0, 5);
  });

  it('six players: five seats, x strictly increasing clockwise from me', () => {
    const v = viewOf(['p1', 'p2', 'me', 'p4', 'p5', 'p6'], 'me');
    const pos = seatPositions(v);
    expect(Object.keys(pos)).toHaveLength(6);
    expect(pos.me).toEqual({ x: 0.5, y: 1 });
    // по часовой после меня: p4, p5, p6, p1, p2
    const xs = ['p4', 'p5', 'p6', 'p1', 'p2'].map((id) => pos[id]!.x);
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
    for (const id of ['p4', 'p5', 'p6', 'p1', 'p2']) {
      expect(pos[id]!.y).toBeGreaterThanOrEqual(0);
      expect(pos[id]!.y).toBeLessThan(1);
    }
  });
});
