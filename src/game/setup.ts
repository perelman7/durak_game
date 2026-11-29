import { makeDeck, type Card } from './cards';
import { shuffle } from './rng';
import type { GameConfig, GameEvent, GameState, PlayerId } from './types';

const HAND_SIZE = 6;
const PLAYER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function createGame(
  config: GameConfig,
  players: PlayerId[],
  seed: Uint8Array,
  prevFool: PlayerId | null,
): GameState {
  const n = players.length;
  if (n < 2) throw new Error('Need at least 2 players');
  if (n > config.maxPlayers) throw new Error(`Too many players: ${n} > ${config.maxPlayers}`);
  if (n * HAND_SIZE > config.deckSize) throw new Error(`Deck ${config.deckSize} too small for ${n} players`);
  if (new Set(players).size !== n) throw new Error('Duplicate player ids');
  // id приходят от пиров и используются как ключи объектов — отсекаем __proto__ и прочий мусор
  if (players.some((p) => typeof p !== 'string' || !PLAYER_ID_RE.test(p) || p in Object.prototype)) {
    throw new Error('Invalid player id');
  }

  const shuffled = shuffle(makeDeck(config.deckSize), seed);
  const trumpCard = shuffled[shuffled.length - 1]!;
  const trump = trumpCard.suit;

  const hands: Record<PlayerId, Card[]> = {};
  for (const p of players) hands[p] = [];
  for (let i = 0; i < n * HAND_SIZE; i++) hands[players[i % n]!]!.push(shuffled[i]!);
  const deck = shuffled.slice(n * HAND_SIZE);

  const events: GameEvent[] = [{ type: 'deal' }];
  let attackerIdx = 0;
  let firstMove: GameState['firstMove'] = null;

  const foolIdx = prevFool === null ? -1 : players.indexOf(prevFool);
  if (foolIdx >= 0) {
    attackerIdx = (foolIdx - 1 + n) % n;
  } else {
    let best: { idx: number; card: Card } | null = null;
    players.forEach((p, idx) => {
      for (const c of hands[p]!) {
        if (c.suit === trump && (best === null || c.rank < best.card.rank)) best = { idx, card: c };
      }
    });
    if (best !== null) {
      const { idx, card } = best as { idx: number; card: Card };
      attackerIdx = idx;
      firstMove = { player: players[idx]!, card };
      events.push({ type: 'reveal-trump', player: players[idx]!, card });
    }
  }

  const attacker = players[attackerIdx]!;
  const defender = players[(attackerIdx + 1) % n]!;

  return {
    config,
    players: [...players],
    hands,
    deck,
    trumpCard,
    trump,
    table: [],
    discardCount: 0,
    attacker,
    defender,
    roundLimit: Math.min(5, hands[defender]!.length),
    firstRound: true,
    passed: [],
    taking: false,
    out: [],
    phase: 'playing',
    fool: null,
    firstMove,
    events,
    version: 0,
  };
}
