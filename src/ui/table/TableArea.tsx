import { motion } from 'motion/react';
import { useContext } from 'react';
import { cardId, type Card as CardT } from '../../game/cards';
import type { TablePair } from '../../game/types';
import { AnchorCtx, jitter, seatKey } from './anchors';
import { Card } from './Card';
import { FlightCtx, useFlyIn } from './useFlyIn';

interface Props {
  table: TablePair[];
  /** cardId → соперник, который только что положил карту (прилетает от его места). */
  placedBy: Map<string, string>;
  /** Индексы пар, которые активная карта может побить, — подсвечены. */
  targets: ReadonlySet<number>;
  /** Тап по неотбитой паре — попытка отбиться выбранной картой. */
  pairClickable: boolean;
  /** Сюда сейчас можно бросить карту (подкинуть/перевести). */
  canDrop: boolean;
  /** Индекс пары под перетаскиваемой картой. */
  hoverPair: number | null;
  onPair: (index: number) => void;
  onTable: () => void;
}

export function TableArea({ table, placedBy, targets, pairClickable, canDrop, hoverPair, onPair, onTable }: Props) {
  return (
    <div
      className={'table-area' + (canDrop ? ' droppable' : '')}
      onClick={onTable}
      data-testid="table-area"
      data-drop="table"
      aria-label="Стол"
    >
      {table.length === 0 && <div className="table-empty">{canDrop ? 'Бросьте карту сюда' : ''}</div>}
      {table.map((p, i) => {
        const open = p.defense === null;
        return (
          <motion.div
            layout="position"
            key={cardId(p.attack)}
            className={'pair' + (open && targets.has(i) ? ' target' : '') + (hoverPair === i ? ' hover' : '')}
            data-pair={i}
            data-testid={`table-pair-${i}`}
            data-open={open ? '1' : undefined}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            onClick={(e) => {
              if (open && pairClickable) {
                e.stopPropagation();
                onPair(i);
              }
            }}
          >
            <TableCard card={p.attack} from={placedBy.get(cardId(p.attack)) ?? null} rotate={jitter(cardId(p.attack)) * 4} />
            {p.defense && (
              <TableCard
                card={p.defense}
                from={placedBy.get(cardId(p.defense)) ?? null}
                rotate={8 + jitter(cardId(p.defense)) * 4}
                defense
              />
            )}
          </motion.div>
        );
      })}
    </div>
  );
}

function TableCard({ card, from, rotate, defense }: { card: CardT; from: string | null; rotate: number; defense?: boolean }) {
  const id = cardId(card);
  const anchors = useContext(AnchorCtx);
  const sources = useContext(FlightCtx);
  // Моя карта летит оттуда, где была (рука или точка броска); карта соперника — от его места рубашкой вверх.
  const inner = useFlyIn<HTMLDivElement>(() => {
    if (!sources.live()) return null;
    const prev = sources.prevRect(id);
    if (prev) return { rect: prev };
    const seat = from ? anchors.rect(seatKey(from)) : null;
    return seat ? { rect: seat, scale: 0.45, flip: true } : null;
  });
  return (
    <div className={'table-card' + (defense ? ' defense' : '')} style={{ transform: `rotate(${rotate}deg)` }}>
      <div ref={inner} className="fly-inner">
        <Card card={card} />
      </div>
    </div>
  );
}
