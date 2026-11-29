import type { Card, Suit } from './cards';
import { isActive, throwers } from './end';
import type { GameConfig, GameEvent, GameState, PlayerId, TablePair } from './types';

export interface PlayerView {
  me: PlayerId;
  hand: Card[];
  config: GameConfig;
  /** В порядке мест. */
  players: { id: PlayerId; cardCount: number; out: boolean }[];
  table: TablePair[];
  deckCount: number;
  trumpCard: Card;
  trump: Suit;
  discardCount: number;
  attacker: PlayerId;
  defender: PlayerId;
  crown: PlayerId | null;
  passed: PlayerId[];
  taking: boolean;
  roundLimit: number;
  firstRound: boolean;
  phase: 'playing' | 'finished';
  fool: PlayerId | null;
  firstMove: { player: PlayerId; card: Card } | null;
  events: GameEvent[];
  version: number;
}

/** Чей сейчас ход «по смыслу» (для подсветки), или null. */
export function crownHolder(state: GameState): PlayerId | null {
  if (state.phase === 'finished') return null;
  if (state.table.length === 0) return state.attacker;
  if (!state.taking && state.table.some((p) => p.defense === null)) return state.defender;
  const candidates = new Set(throwers(state).filter((p) => !state.passed.includes(p)));
  const n = state.players.length;
  const start = state.players.indexOf(state.attacker);
  for (let i = 0; i < n; i++) {
    const p = state.players[(start + i) % n]!;
    if (candidates.has(p)) return p;
  }
  return null;
}

/** Представление для игрока `me`: чужие руки и колода скрыты. */
export function viewFor(state: GameState, me: PlayerId): PlayerView {
  // карты неизменяемы, копируем только контейнеры
  return {
    me,
    hand: [...(state.hands[me] ?? [])],
    config: { ...state.config },
    players: state.players.map((id) => ({
      id,
      cardCount: state.hands[id]!.length,
      out: !isActive(state, id),
    })),
    table: state.table.map((p) => ({ ...p })),
    deckCount: state.deck.length,
    trumpCard: state.trumpCard,
    trump: state.trump,
    discardCount: state.discardCount,
    attacker: state.attacker,
    defender: state.defender,
    crown: crownHolder(state),
    passed: [...state.passed],
    taking: state.taking,
    roundLimit: state.roundLimit,
    firstRound: state.firstRound,
    phase: state.phase,
    fool: state.fool,
    firstMove: state.firstMove && { ...state.firstMove },
    events: [...state.events],
    version: state.version,
  };
}
