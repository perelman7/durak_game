import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { cardId, type Card as CardT, type Suit } from '../../game/cards';
import { DECK } from './anchors';
import { Card } from './Card';
import { useFlyIn } from './useFlyIn';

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

interface HandProps {
  hand: CardT[];
  trump: Suit;
  selected: string[];
  playable: Set<string>;
  /** cardId → задержка: карта прилетает из колоды. */
  fromDeck: Map<string, number>;
  onToggle: (id: string) => void;
}

export function Hand({ hand, trump, selected, playable, fromDeck, onToggle }: HandProps) {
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
          />
        );
      })}
    </div>
  );
}

function HandCard({
  card,
  rotate,
  lift,
  marginLeft,
  selected,
  playable,
  delay,
  onToggle,
}: {
  card: CardT;
  rotate: number;
  lift: number;
  marginLeft: number;
  selected: boolean;
  playable: boolean;
  delay: number | undefined;
  onToggle: (id: string) => void;
}) {
  const id = cardId(card);
  const inner = useFlyIn<HTMLDivElement>({ from: delay === undefined ? null : DECK, delay, scale: 0.8, flip: true });
  return (
    <motion.div
      layoutId={id}
      className={'hand-card' + (selected ? ' selected' : '') + (playable ? '' : ' dim')}
      style={{ marginLeft, zIndex: selected ? 50 : undefined }}
      initial={false}
      animate={{ rotate, y: lift + (selected ? -22 : 0) }}
      transition={{ type: 'spring', duration: 0.35, bounce: 0.2 }}
      role="listitem"
      aria-selected={selected}
      onClick={() => onToggle(id)}
    >
      <div ref={inner} className="fly-inner">
        <Card card={card} />
      </div>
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
