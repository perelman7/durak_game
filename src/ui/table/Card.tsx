import { cardId, type Card as CardT } from '../../game/cards';
import { CardBack } from './CardBack';

const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' } as const;
const RANK_LABEL: Record<number, string> = { 11: 'В', 12: 'Д', 13: 'К', 14: 'Т' };

export const suitSymbol = (s: CardT['suit']) => SUIT_SYMBOL[s];
export const cardLabel = (c: CardT) => (RANK_LABEL[c.rank] ?? String(c.rank)) + SUIT_SYMBOL[c.suit];
export const cardSrc = (c: CardT) => `${import.meta.env.BASE_URL}cards/${cardId(c)}.svg`;

export function CardFace({ card }: { card: CardT }) {
  return <img className="card-img" src={cardSrc(card)} alt={cardLabel(card)} draggable={false} />;
}

/**
 * Двусторонняя карта. Лицо видно при rotateY = 0, рубашка — при 180°
 * (поворачивает родитель или сам элемент через motion).
 */
export function Card({ card, className }: { card: CardT; className?: string }) {
  return (
    <div className={'card ' + (className ?? '')} data-card-id={cardId(card)}>
      <div className="card-side card-front">
        <CardFace card={card} />
      </div>
      <div className="card-side card-back">
        <CardBack />
      </div>
    </div>
  );
}
