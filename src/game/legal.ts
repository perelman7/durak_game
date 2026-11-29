import { beats } from './cards';
import type { Action, GameState, PlayerId } from './types';
import { viewFor, type PlayerView } from './view';

/** Следующий активный по view (аналог nextActive). */
function nextActiveInView(v: PlayerView, from: PlayerId): PlayerId {
  const n = v.players.length;
  const start = v.players.findIndex((p) => p.id === from);
  for (let i = 1; i <= n; i++) {
    const p = v.players[(start + i) % n]!;
    if (!p.out) return p.id;
  }
  return from;
}

/**
 * Одиночные attack/transfer каждой подходящей картой, все допустимые defend,
 * take и pass — ровно те действия, для которых applyAction даёт ok.
 */
export function legalActionsFromView(v: PlayerView): Action[] {
  if (v.phase === 'finished') return [];
  const me = v.players.find((p) => p.id === v.me);
  if (!me || me.out) return [];
  const out: Action[] = [];
  const { hand, table } = v;

  if (v.me !== v.defender) {
    // attack
    if (table.length + 1 <= v.roundLimit) {
      if (table.length === 0) {
        if (v.me === v.attacker) for (const c of hand) out.push({ type: 'attack', cards: [c] });
      } else {
        const ranks = new Set(table.flatMap((p) => (p.defense ? [p.attack.rank, p.defense.rank] : [p.attack.rank])));
        for (const c of hand) if (ranks.has(c.rank)) out.push({ type: 'attack', cards: [c] });
      }
    }
    // pass
    if (table.length > 0 && !v.passed.includes(v.me)) out.push({ type: 'pass' });
    return out;
  }

  if (v.taking) return out;

  // defend
  table.forEach((p, i) => {
    if (p.defense !== null) return;
    for (const c of hand) if (beats(c, p.attack, v.trump)) out.push({ type: 'defend', attackIndex: i, card: c });
  });

  // transfer
  if (v.config.mode === 'perevodnoy' && table.length > 0 && table.every((p) => p.defense === null)) {
    const nd = nextActiveInView(v, v.me);
    const ndCount = v.players.find((p) => p.id === nd)!.cardCount;
    const total = table.length + 1;
    if (nd !== v.me && ndCount >= total && (!v.firstRound || total <= 5)) {
      const rank = table[0]!.attack.rank;
      for (const c of hand) if (c.rank === rank) out.push({ type: 'transfer', cards: [c] });
    }
  }

  // take
  if (table.some((p) => p.defense === null)) out.push({ type: 'take' });
  return out;
}

export function legalActions(state: GameState, player: PlayerId): Action[] {
  return legalActionsFromView(viewFor(state, player));
}
