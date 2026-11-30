import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react';
import { useContext, useEffect, useRef, useState } from 'react';
import { cardId, type Card as CardT, type Suit } from '../../game/cards';
import { AnchorCtx, DECK } from './anchors';
import { Card } from './Card';
import { FlightCtx, useFlyIn } from './useFlyIn';

const SUIT_ORDER: Suit[] = ['S', 'H', 'C', 'D'];

/** По масти (чередуя цвета), козыри справа, внутри по рангу. */
export function sortHand(hand: CardT[], trump: Suit): CardT[] {
  const order = [...SUIT_ORDER.filter((s) => s !== trump), trump];
  return [...hand].sort((a, b) => order.indexOf(a.suit) - order.indexOf(b.suit) || a.rank - b.rank);
}

function useViewportWidth(): number {
  const [w, setW] = useState(() => (typeof window === 'undefined' ? 1024 : window.innerWidth));
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

export const cardWidth = (vw: number) => Math.min(96, Math.max(56, vw * 0.09));

export interface Point {
  x: number;
  y: number;
}

export interface DragHandlers {
  /** Карта тащится: координаты указателя (viewport) или null — отпустили; cardRect — где сейчас карта. */
  onDragMove: (id: string, p: Point | null, cardRect?: DOMRect) => void;
  /** Карту отпустили. true — ход принят, карта остаётся там, куда её бросили, пока не придёт новый стол. */
  onDrop: (id: string, p: Point, cardRect: DOMRect) => Promise<boolean>;
}

interface HandProps extends DragHandlers {
  hand: CardT[];
  trump: Suit;
  selected: string[];
  playable: Set<string>;
  /** cardId → задержка: карта прилетает из колоды. */
  fromDeck: Map<string, number>;
  onToggle: (id: string) => void;
}

export function Hand({ hand, trump, selected, playable, fromDeck, onToggle, onDragMove, onDrop }: HandProps) {
  const vw = useViewportWidth();
  const cw = cardWidth(vw);
  const sorted = sortHand(hand, trump);
  const n = sorted.length;
  const avail = Math.min(vw - 32, 960);
  const step = n > 1 ? Math.min(cw * 0.78, (avail - cw) / (n - 1)) : cw;
  const spread = n > 1 ? Math.min(5, 36 / n) : 0;

  return (
    <div className="hand" role="list" aria-label="Ваши карты">
      {sorted.map((c, i) => {
        const id = cardId(c);
        const off = i - (n - 1) / 2;
        return (
          <HandCard
            key={id}
            card={c}
            rotate={off * spread}
            lift={Math.abs(off) * Math.abs(off) * spread * 0.35}
            marginLeft={i === 0 ? 0 : step - cw}
            selected={selected.includes(id)}
            playable={playable.has(id)}
            delay={fromDeck.get(id)}
            onToggle={onToggle}
            onDragMove={onDragMove}
            onDrop={onDrop}
          />
        );
      })}
    </div>
  );
}

interface HandCardProps extends DragHandlers {
  card: CardT;
  rotate: number;
  lift: number;
  marginLeft: number;
  selected: boolean;
  playable: boolean;
  delay: number | undefined;
  onToggle: (id: string) => void;
}

const BACK = { type: 'spring', stiffness: 420, damping: 30 } as const;

function HandCard({ card, rotate, lift, marginLeft, selected, playable, delay, onToggle, onDragMove, onDrop }: HandCardProps) {
  const id = cardId(card);
  const anchors = useContext(AnchorCtx);
  const sources = useContext(FlightCtx);
  const reduce = useReducedMotion();
  const [dragging, setDragging] = useState(false);
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  // Новая карта в руке: со стола (взял) — из её прошлой позиции, иначе из колоды с переворотом.
  const inner = useFlyIn<HTMLDivElement>(() => {
    const prev = sources.live() ? sources.prevRect(id) : null;
    if (prev) return { rect: prev };
    if (delay === undefined) return null;
    const deck = anchors.rect(DECK);
    return deck ? { rect: deck, delay, flip: true } : null;
  });

  const back = () => {
    animate(x, 0, reduce ? { duration: 0 } : BACK);
    animate(y, 0, reduce ? { duration: 0 } : BACK);
  };

  return (
    <motion.div
      layout="position"
      className={'hand-card' + (selected ? ' selected' : '') + (playable ? '' : ' dim') + (dragging ? ' dragging' : '')}
      style={{ marginLeft, zIndex: dragging ? 100 : selected ? 50 : undefined }}
      initial={false}
      animate={{ rotate: dragging ? 0 : rotate, y: lift + (selected && !dragging ? -22 : 0) }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      role="listitem"
      aria-selected={selected}
      data-testid={`card-${id}`}
      data-playable={playable ? '1' : undefined}
    >
      <motion.div
        className="drag-layer"
        style={{ x, y }}
        drag={playable}
        dragMomentum={false}
        dragElastic={1}
        whileDrag={{ scale: 1.12 }}
        onTap={() => onToggle(id)}
        onDragStart={() => setDragging(true)}
        onDrag={(_, info) =>
          onDragMove(
            id,
            { x: info.point.x - window.scrollX, y: info.point.y - window.scrollY },
            inner.current?.querySelector('[data-card-id]')?.getBoundingClientRect(),
          )
        }
        onDragEnd={async (_, info) => {
          onDragMove(id, null);
          const p = { x: info.point.x - window.scrollX, y: info.point.y - window.scrollY };
          const rect = inner.current?.querySelector('[data-card-id]')?.getBoundingClientRect() ?? null;
          const ok = rect ? await onDrop(id, p, rect) : false;
          setDragging(false);
          if (!ok) back();
        }}
      >
        <div ref={inner} className="fly-inner">
          <Card card={card} />
        </div>
      </motion.div>
    </motion.div>
  );
}

/** Отслеживает новые карты руки, пришедшие из колоды (добор/раздача). */
export function useDrawnCards(hand: CardT[], tableIds: string[], version: number, drew: boolean): Map<string, number> {
  const prev = useRef<{ hand: Set<string>; table: Set<string>; version: number } | null>(null);
  const result = new Map<string, number>();
  const p = prev.current;
  if (drew && (p === null ? version === 0 : p.version !== version)) {
    let k = 0;
    for (const c of hand) {
      const id = cardId(c);
      if (p && (p.hand.has(id) || p.table.has(id))) continue;
      result.set(id, 0.15 + k++ * 0.09);
    }
  }
  const memo = useRef(result);
  if (p === null || p.version !== version) memo.current = result;
  useEffect(() => {
    prev.current = { hand: new Set(hand.map(cardId)), table: new Set(tableIds), version };
  });
  return memo.current;
}
