import { beats, cardId, sameCard, type Card } from './cards';
import { cloneState, finishRoundInPlace, isActive, nextActive, throwers } from './end';
import type { Action, ActionError, ActionResult, GameState, PlayerId } from './types';

function fail(error: ActionError): ActionResult {
  return { ok: false, error };
}

function actionCards(action: Action): Card[] {
  switch (action.type) {
    case 'attack':
    case 'transfer':
      return action.cards;
    case 'defend':
      return [action.card];
    default:
      return [];
  }
}

function allInHand(hand: Card[], cards: Card[]): boolean {
  if (new Set(cards.map(cardId)).size !== cards.length) return false;
  return cards.every((c) => hand.some((h) => sameCard(h, c)));
}

function removeFromHand(hand: Card[], cards: Card[]): Card[] {
  return hand.filter((h) => !cards.some((c) => sameCard(h, c)));
}

function validateAttack(s: GameState, player: PlayerId, cards: Card[]): ActionError | null {
  if (player === s.defender) return 'not-your-turn';
  if (s.table.length === 0) {
    if (player !== s.attacker) return 'not-your-turn';
    if (cards.length === 0 || cards.some((c) => c.rank !== cards[0]!.rank)) return 'bad-rank';
  } else {
    const ranks = new Set(s.table.flatMap((p) => (p.defense ? [p.attack.rank, p.defense.rank] : [p.attack.rank])));
    if (cards.length === 0 || cards.some((c) => !ranks.has(c.rank))) return 'bad-rank';
  }
  if (s.table.length + cards.length > s.roundLimit) return 'limit';
  return null;
}

function canTransfer(s: GameState, player: PlayerId, cards: Card[]): boolean {
  if (s.config.mode !== 'perevodnoy') return false;
  if (player !== s.defender || s.taking) return false;
  if (s.table.length === 0 || s.table.some((p) => p.defense !== null)) return false;
  const rank = s.table[0]!.attack.rank;
  if (cards.length === 0 || cards.some((c) => c.rank !== rank)) return false;
  const nd = nextActive(s, s.defender);
  if (nd === s.defender) return false;
  const total = s.table.length + cards.length;
  if (s.hands[nd]!.length < total) return false;
  if (s.firstRound && total > 5) return false;
  return true;
}

/** Мутирует `s` после успешного действия: бито или взятие, если раунд закрылся. */
function autoClose(s: GameState): void {
  const passed = new Set(s.passed);
  const done = throwers(s).every((p) => passed.has(p)) || s.table.length >= s.roundLimit;
  if (!done) return;
  const tableCards = s.table.flatMap((p) => (p.defense ? [p.attack, p.defense] : [p.attack]));
  if (s.taking) {
    s.hands[s.defender]!.push(...tableCards);
    s.events.push({ type: 'taken', player: s.defender, cards: tableCards });
    s.table = [];
    finishRoundInPlace(s, nextActive(s, s.defender));
  } else if (s.table.length > 0 && s.table.every((p) => p.defense !== null)) {
    s.discardCount += tableCards.length;
    s.events.push({ type: 'bito', cards: tableCards });
    s.table = [];
    finishRoundInPlace(s, s.defender);
  }
}

export function applyAction(state: GameState, player: PlayerId, action: Action): ActionResult {
  if (state.phase === 'finished') return fail('game-over');
  if (!isActive(state, player)) return fail('not-your-turn');
  const hand = state.hands[player]!;
  if (!allInHand(hand, actionCards(action))) return fail('not-in-hand');

  const s = cloneState(state);
  s.events = [];

  switch (action.type) {
    case 'attack': {
      const e = validateAttack(s, player, action.cards);
      if (e) return fail(e);
      s.hands[player] = removeFromHand(s.hands[player]!, action.cards);
      for (const c of action.cards) s.table.push({ attack: c, defense: null });
      s.passed = [];
      s.events.push({ type: 'attack', player, cards: action.cards });
      break;
    }
    case 'defend': {
      if (player !== s.defender || s.taking) return fail('not-your-turn');
      const pair = s.table[action.attackIndex];
      if (!pair || pair.defense !== null) return fail('bad-target');
      if (!beats(action.card, pair.attack, s.trump)) return fail('cannot-beat');
      s.hands[player] = removeFromHand(s.hands[player]!, [action.card]);
      pair.defense = action.card;
      s.events.push({ type: 'defend', player, attack: pair.attack, defense: action.card });
      break;
    }
    case 'take': {
      if (player !== s.defender || s.taking) return fail('not-your-turn');
      if (!s.table.some((p) => p.defense === null)) return fail('nothing-to-take');
      s.taking = true;
      s.passed = [];
      s.events.push({ type: 'take-declared', player });
      break;
    }
    case 'pass': {
      if (player === s.defender || s.table.length === 0 || s.passed.includes(player)) return fail('cannot-pass');
      s.passed.push(player);
      s.events.push({ type: 'pass', player });
      break;
    }
    case 'transfer': {
      if (!canTransfer(s, player, action.cards)) return fail('transfer-not-allowed');
      const nd = nextActive(s, s.defender);
      s.hands[player] = removeFromHand(s.hands[player]!, action.cards);
      for (const c of action.cards) s.table.push({ attack: c, defense: null });
      s.attacker = s.defender;
      s.defender = nd;
      s.passed = [];
      const ndCount = s.hands[nd]!.length;
      s.roundLimit = s.firstRound ? Math.min(5, ndCount) : ndCount;
      s.events.push({ type: 'transfer', player, cards: action.cards });
      break;
    }
  }

  s.version = state.version + 1;
  autoClose(s);
  return { ok: true, state: s };
}
