import { motion } from 'motion/react';
import { cardId, type Card as CardT } from '../../game/cards';
import type { TablePair } from '../../game/types';
import { jitter, seatKey } from './anchors';
import { Card } from './Card';
import { useFlyIn } from './useFlyIn';

const SPRING = { type: 'spring', duration: 0.35, bounce: 0.2 } as const;

interface Props {
  table: TablePair[];
  /** cardId → игрок-соперник, который только что положил карту (прилетает от его места). */
  placedBy: Map<string, string>;
  /** Индексы неотбитых карт, по которым сейчас можно кликнуть для защиты. */
  targetable: boolean;
  canDrop: boolean;
  onPair: (index: number) => void;
  onTable: () => void;
}

export function TableArea({ table, placedBy, targetable, canDrop, onPair, onTable }: Props) {
  return (
    <div
      className={'table-area' + (canDrop ? ' droppable' : '')}
      onClick={onTable}
      data-testid="table-area"
      aria-label="Стол"
    >
      {table.length === 0 && <div className="table-empty">{canDrop ? 'Выберите карты и нажмите сюда' : ''}</div>}
      {table.map((p, i) => {
        const open = p.defense === null;
        return (
          <div
            key={cardId(p.attack)}
            className={'pair' + (open && targetable ? ' target' : '')}
            onClick={(e) => {
              if (open && targetable) {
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
          </div>
        );
      })}
    </div>
  );
}

function TableCard({ card, from, rotate, defense }: { card: CardT; from: string | null; rotate: number; defense?: boolean }) {
  const id = cardId(card);
  const inner = useFlyIn<HTMLDivElement>({ from: from ? seatKey(from) : null, scale: 0.6, flip: true });
  return (
    <motion.div
      layoutId={id}
      className={'table-card' + (defense ? ' defense' : '')}
      initial={false}
      animate={{ rotate }}
      transition={SPRING}
    >
      <div ref={inner} className="fly-inner">
        <Card card={card} />
      </div>
    </motion.div>
  );
}
