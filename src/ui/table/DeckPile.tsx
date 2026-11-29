import type { Card as CardT } from '../../game/cards';
import { DECK, useAnchor } from './anchors';
import { CardFace, suitSymbol } from './Card';
import { CardBack } from './CardBack';

export function DeckPile({ count, trumpCard }: { count: number; trumpCard: CardT }) {
  const anchor = useAnchor(DECK);
  const backs = Math.min(Math.max(count - 1, 0), 4);
  const red = trumpCard.suit === 'H' || trumpCard.suit === 'D';
  return (
    <div className="deck-pile" aria-label={`Колода: ${count}`}>
      <div className="deck-stack" ref={anchor}>
        {count > 0 ? (
          <div className="deck-trump">
            <CardFace card={trumpCard} />
          </div>
        ) : (
          <div className={'deck-suit' + (red ? ' red' : '')} title="Козырь">
            {suitSymbol(trumpCard.suit)}
          </div>
        )}
        {Array.from({ length: backs }, (_, i) => (
          <div key={i} className="deck-back" style={{ transform: `translate(${-i * 1.5}px, ${-i * 1.5}px)` }}>
            <CardBack />
          </div>
        ))}
      </div>
      <span className="pile-count">{count}</span>
    </div>
  );
}
