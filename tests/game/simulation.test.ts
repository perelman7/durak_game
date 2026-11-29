import { describe, expect, it } from 'vitest';
import { cardId, type DeckSize } from '../../src/game/cards';
import type { GameConfig, GameState, Mode } from '../../src/game/types';
import { MAX_STEPS, playRandomGame } from './bots';

const GAMES = 300;
const DECKS: DeckSize[] = [36, 52];
const PLAYERS = [2, 3, 4, 6] as const;
const MODES: Mode[] = ['podkidnoy', 'perevodnoy'];

function checkInvariant(s: GameState): void {
  const all = [
    ...Object.values(s.hands).flat(),
    ...s.deck,
    ...s.table.flatMap((p) => (p.defense ? [p.attack, p.defense] : [p.attack])),
  ];
  if (all.length + s.discardCount !== s.config.deckSize) {
    throw new Error(`card count ${all.length} + ${s.discardCount} ≠ ${s.config.deckSize}`);
  }
  if (new Set(all.map(cardId)).size !== all.length) throw new Error('duplicate cards');
}

describe('simulation', () => {
  for (const deckSize of DECKS)
    for (const n of PLAYERS)
      for (const mode of MODES) {
        it(`${deckSize} cards × ${n} players × ${mode}`, () => {
          const config: GameConfig = { deckSize, mode, maxPlayers: n <= 2 ? 2 : n <= 4 ? 4 : 6 };
          for (let g = 0; g < GAMES; g++) {
            let steps = -1;
            const end = playRandomGame(config, n, g * 7919 + n * 31 + deckSize, (s) => {
              steps++;
              checkInvariant(s);
            });
            expect(steps).toBeLessThanOrEqual(MAX_STEPS);
            expect(end.phase, `game ${g} not finished after ${steps} steps`).toBe('finished');
          }
        });
      }
});
