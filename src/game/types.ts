import type { Card, DeckSize, Suit } from './cards';

export type PlayerId = string;
export type Mode = 'podkidnoy' | 'perevodnoy';

export interface GameConfig {
  deckSize: DeckSize;
  maxPlayers: 2 | 4 | 6;
  mode: Mode;
}

export interface TablePair {
  attack: Card;
  defense: Card | null;
}

export type GameEvent =
  | { type: 'deal' }
  | { type: 'reveal-trump'; player: PlayerId; card: Card }
  | { type: 'attack'; player: PlayerId; cards: Card[] }
  | { type: 'defend'; player: PlayerId; attack: Card; defense: Card }
  | { type: 'transfer'; player: PlayerId; cards: Card[] }
  | { type: 'take-declared'; player: PlayerId }
  | { type: 'pass'; player: PlayerId }
  | { type: 'bito'; cards: Card[] }
  | { type: 'taken'; player: PlayerId; cards: Card[] }
  | { type: 'draw'; counts: Record<PlayerId, number> }
  | { type: 'player-out'; player: PlayerId }
  | { type: 'game-over'; fool: PlayerId | null };

export interface GameState {
  config: GameConfig;
  /** Порядок мест по часовой. */
  players: PlayerId[];
  hands: Record<PlayerId, Card[]>;
  /** deck[0] берут первым; последний элемент — открытый козырь. */
  deck: Card[];
  /** Остаётся известен и после того, как колода кончилась. */
  trumpCard: Card;
  trump: Suit;
  table: TablePair[];
  discardCount: number;
  attacker: PlayerId;
  defender: PlayerId;
  /** Максимум карт атаки на столе в этом раунде. */
  roundLimit: number;
  firstRound: boolean;
  passed: PlayerId[];
  taking: boolean;
  /** В порядке выхода. */
  out: PlayerId[];
  phase: 'playing' | 'finished';
  /** finished && null → ничья. */
  fool: PlayerId | null;
  /** Показ младшего козыря. */
  firstMove: { player: PlayerId; card: Card } | null;
  /** События последнего применённого действия (для анимаций). */
  events: GameEvent[];
  /** +1 за каждое успешное действие. */
  version: number;
}

export type Action =
  | { type: 'attack'; cards: Card[] }
  | { type: 'defend'; attackIndex: number; card: Card }
  | { type: 'transfer'; cards: Card[] }
  | { type: 'take' }
  | { type: 'pass' };

export type ActionError =
  | 'game-over'
  | 'not-your-turn'
  | 'not-in-hand'
  | 'bad-rank'
  | 'limit'
  | 'cannot-beat'
  | 'bad-target'
  | 'transfer-not-allowed'
  | 'nothing-to-take'
  | 'cannot-pass';

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: ActionError };
