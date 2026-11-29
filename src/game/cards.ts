export type Suit = 'S' | 'H' | 'D' | 'C';
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14; // 11=J 12=Q 13=K 14=A
export interface Card {
  suit: Suit;
  rank: Rank;
}
export type DeckSize = 36 | 52;

export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

const FACE: Partial<Record<Rank, string>> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const RANK_BY_LABEL = new Map<string, Rank>();
for (let r = 2; r <= 14; r++) {
  const rank = r as Rank;
  RANK_BY_LABEL.set(FACE[rank] ?? String(rank), rank);
}

export function makeDeck(size: DeckSize): Card[] {
  const minRank = size === 36 ? 6 : 2;
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let r = minRank; r <= 14; r++) deck.push({ suit, rank: r as Rank });
  }
  return deck;
}

export function cardId(c: Card): string {
  return (FACE[c.rank] ?? String(c.rank)) + c.suit;
}

export function parseCardId(id: string): Card {
  const suit = id.slice(-1) as Suit;
  const rank = RANK_BY_LABEL.get(id.slice(0, -1));
  if (!SUITS.includes(suit) || rank === undefined) {
    throw new Error(`Invalid card id: ${JSON.stringify(id)}`);
  }
  return { suit, rank };
}

export function sameCard(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export function beats(defense: Card, attack: Card, trump: Suit): boolean {
  if (defense.suit === attack.suit) return defense.rank > attack.rank;
  return defense.suit === trump;
}
