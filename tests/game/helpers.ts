import { parseCardId, type Card, type Suit } from '../../src/game/cards';
import type { GameConfig, GameEvent, GameState, PlayerId } from '../../src/game/types';

export interface StateSpec {
  hands: Record<PlayerId, string[]>;
  /** По умолчанию — ключи `hands` в порядке объявления. */
  players?: PlayerId[];
  trump?: Suit;
  /** По умолчанию — последняя карта колоды, если её масть = trump, иначе 6 козырной масти. */
  trumpCard?: string;
  deck?: string[];
  /** Пары [атака, защита|null]. */
  table?: [string, string | null][];
  config?: Partial<GameConfig>;
  discardCount?: number;
  attacker?: PlayerId;
  defender?: PlayerId;
  roundLimit?: number;
  firstRound?: boolean;
  passed?: PlayerId[];
  taking?: boolean;
  out?: PlayerId[];
  phase?: GameState['phase'];
  fool?: PlayerId | null;
  events?: GameEvent[];
  version?: number;
}

export const card = (id: string): Card => parseCardId(id);
export const cards = (ids: string[]): Card[] => ids.map(parseCardId);

/** Собирает GameState вручную из cardId-строк для тестов движка. */
export function stateFrom(spec: StateSpec): GameState {
  const players = spec.players ?? Object.keys(spec.hands);
  const hands: Record<PlayerId, Card[]> = {};
  for (const p of players) hands[p] = cards(spec.hands[p] ?? []);
  const deck = cards(spec.deck ?? []);

  let trumpCard: Card;
  if (spec.trumpCard !== undefined) trumpCard = card(spec.trumpCard);
  else {
    const last = deck.at(-1);
    const suit = spec.trump ?? last?.suit ?? 'S';
    trumpCard = last && last.suit === suit ? last : { suit, rank: 6 };
  }
  const trump = spec.trump ?? trumpCard.suit;

  return {
    config: { deckSize: 36, maxPlayers: 6, mode: 'podkidnoy', ...spec.config },
    players,
    hands,
    deck,
    trumpCard,
    trump,
    table: (spec.table ?? []).map(([a, d]) => ({ attack: card(a), defense: d === null ? null : card(d) })),
    discardCount: spec.discardCount ?? 0,
    attacker: spec.attacker ?? players[0]!,
    defender: spec.defender ?? players[1]!,
    roundLimit: spec.roundLimit ?? 6,
    firstRound: spec.firstRound ?? false,
    passed: spec.passed ?? [],
    taking: spec.taking ?? false,
    out: spec.out ?? [],
    phase: spec.phase ?? 'playing',
    fool: spec.fool ?? null,
    firstMove: null,
    events: spec.events ?? [],
    version: spec.version ?? 0,
  };
}
