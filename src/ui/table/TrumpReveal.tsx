import { motion, useReducedMotion } from 'motion/react';
import { useContext, useEffect, useState } from 'react';
import type { Card as CardT } from '../../game/cards';
import { AnchorCtx, seatKey } from './anchors';
import { CardFace } from './Card';

export const REVEAL_MS = 2000;
const FLY_S = 0.55;

/** Показ младшего козыря: затемнение, карта ×2.2 в центре, подпись; затем карта улетает к месту игрока. */
export function TrumpReveal({ player, name, card, onDone }: { player: string; name: string; card: CardT; onDone: () => void }) {
  const [phase, setPhase] = useState<'show' | 'fly'>('show');
  const anchors = useContext(AnchorCtx);
  const reduce = useReducedMotion();

  useEffect(() => {
    const t = setTimeout(() => (reduce ? onDone() : setPhase('fly')), REVEAL_MS);
    return () => clearTimeout(t);
  }, [reduce, onDone]);

  useEffect(() => {
    if (phase !== 'fly') return;
    const t = setTimeout(onDone, FLY_S * 1000 + 100);
    return () => clearTimeout(t);
  }, [phase, onDone]);

  let target = { x: 0, y: 0 };
  if (phase === 'fly') {
    const r = anchors.rect(seatKey(player));
    if (r) target = { x: r.left + r.width / 2 - window.innerWidth / 2, y: r.top + r.height / 2 - window.innerHeight / 2 };
  }

  return (
    <motion.div
      className="reveal"
      initial={{ opacity: 0 }}
      animate={{ opacity: phase === 'show' ? 1 : 0 }}
      transition={{ duration: phase === 'show' ? 0.25 : FLY_S }}
      role="dialog"
      aria-label="Первый ход"
      data-testid="trump-reveal"
    >
      <motion.div
        className="reveal-card"
        initial={{ scale: 0.6, rotate: -8 }}
        animate={phase === 'show' ? { scale: 2.2, rotate: 0, x: 0, y: 0 } : { scale: 0.5, x: target.x, y: target.y, rotate: 6 }}
        transition={phase === 'show' ? { type: 'spring', duration: 0.6, bounce: 0.3 } : { duration: FLY_S, ease: 'easeInOut' }}
      >
        <CardFace card={card} />
      </motion.div>
      {phase === 'show' && <p className="reveal-text">{name === 'Вы' ? 'Вы ходите первым' : `${name} ходит первым`} — младший козырь</p>}
    </motion.div>
  );
}
