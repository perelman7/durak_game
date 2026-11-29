import type { GameState, PlayerId } from './types';

const HAND_SIZE = 6;

export function isActive(state: GameState, p: PlayerId): boolean {
  return state.players.includes(p) && !state.out.includes(p);
}

/** Следующий по часовой активный игрок; `from` может быть в out. Если других активных нет — `from`. */
export function nextActive(state: GameState, from: PlayerId): PlayerId {
  const n = state.players.length;
  const start = state.players.indexOf(from);
  for (let i = 1; i <= n; i++) {
    const p = state.players[(start + i) % n]!;
    if (isActive(state, p)) return p;
  }
  return from;
}

/** Активные игроки, кроме защищающегося, у которых есть карты. */
export function throwers(state: GameState): PlayerId[] {
  return state.players.filter(
    (p) => p !== state.defender && isActive(state, p) && state.hands[p]!.length > 0,
  );
}

/** Места по часовой, начиная с `from`. */
function seatsFrom(state: GameState, from: PlayerId): PlayerId[] {
  const n = state.players.length;
  const start = Math.max(0, state.players.indexOf(from));
  return Array.from({ length: n }, (_, i) => state.players[(start + i) % n]!);
}

/** Мутирует `s`: добор, выход, конец партии, новый раунд. События дописываются в `s.events`. */
export function finishRoundInPlace(s: GameState, nextAttacker: PlayerId): void {
  s.table = [];
  s.passed = [];
  s.taking = false;

  // 1. Добор: attacker → остальные по часовой → defender.
  const order = seatsFrom(s, s.attacker).filter((p) => p !== s.defender);
  order.push(s.defender);
  const counts: Record<PlayerId, number> = {};
  let total = 0;
  for (const p of order) {
    if (!isActive(s, p)) continue;
    const need = Math.max(0, HAND_SIZE - s.hands[p]!.length);
    const got = s.deck.splice(0, need);
    s.hands[p]!.push(...got);
    counts[p] = got.length;
    total += got.length;
  }
  if (total > 0) s.events.push({ type: 'draw', counts });

  // 2. Выход.
  if (s.deck.length === 0) {
    for (const p of seatsFrom(s, s.attacker)) {
      if (isActive(s, p) && s.hands[p]!.length === 0) {
        s.out.push(p);
        s.events.push({ type: 'player-out', player: p });
      }
    }
  }

  // 3. Конец партии.
  const active = s.players.filter((p) => isActive(s, p));
  if (active.length <= 1) {
    s.phase = 'finished';
    s.fool = active[0] ?? null;
    s.events.push({ type: 'game-over', fool: s.fool });
    return;
  }

  // 4. Новый раунд.
  s.attacker = isActive(s, nextAttacker) ? nextAttacker : nextActive(s, nextAttacker);
  s.defender = nextActive(s, s.attacker);
  s.firstRound = false;
  s.roundLimit = s.hands[s.defender]!.length;
}

/**
 * Копия состояния для чистых функций движка. Карты неизменяемы и разделяются по ссылке,
 * все массивы, словари и пары стола копируются.
 */
export function cloneState(state: GameState): GameState {
  const hands: GameState['hands'] = {};
  for (const p of state.players) hands[p] = [...state.hands[p]!];
  return {
    ...state,
    config: { ...state.config },
    players: [...state.players],
    hands,
    deck: [...state.deck],
    table: state.table.map((p) => ({ ...p })),
    passed: [...state.passed],
    out: [...state.out],
    firstMove: state.firstMove && { ...state.firstMove },
    events: [...state.events],
  };
}

export function finishRound(state: GameState, nextAttacker: PlayerId): GameState {
  const s = cloneState(state);
  finishRoundInPlace(s, nextAttacker);
  return s;
}
