import { motion } from 'motion/react';
import { cardId, type Card as CardT } from '../../game/cards';
import type { PlayerId } from '../../game/types';
import type { PlayerView } from '../../game/view';
import { DECK, DISCARD, jitter, seatKey, type Anchors } from './anchors';
import { CardFace } from './Card';
import { CardBack } from './CardBack';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Временная летящая карта поверх стола (бито, взятие соперником, добор соперников). */
export interface Ghost {
  id: string;
  card: CardT | null;
  from: Box;
  to: Box;
  delay: number;
  duration: number;
  rotate: number;
  fade: boolean;
}

/** Точка-цель размером с карту, центрированная на якоре. */
function centered(r: DOMRect, w: number, h: number, scale: number): Box {
  return { x: r.left + r.width / 2 - (w * scale) / 2, y: r.top + r.height / 2 - (h * scale) / 2, w: w * scale, h: h * scale };
}

let seq = 0;
/** Защита от мусора в view от ведущего: не больше стольких призраков за раз. */
const MAX_GHOSTS = 80;
const clampCount = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(Math.max(0, Math.floor(n)), 12) : 0);

/**
 * Призраки для событий нового view. `rects` — позиции карт с прошлого кадра
 * (рука и стол), так как к моменту вызова этих карт в DOM уже нет.
 */
export function ghostsFor(view: PlayerView, rects: Map<string, DOMRect>, anchors: Anchors, cardW: number): Ghost[] {
  const cardH = cardW * 1.4;
  const out: Ghost[] = [];
  const deck = anchors.rect(DECK);
  const owner = new Map<string, PlayerId>();
  for (const e of view.events) {
    if (e.type === 'attack' || e.type === 'transfer') e.cards.forEach((c) => owner.set(cardId(c), e.player));
    if (e.type === 'defend') owner.set(cardId(e.defense), e.player);
  }
  const srcOf = (c: CardT): Box | null => {
    const r = rects.get(cardId(c)) ?? anchors.rect(seatKey(owner.get(cardId(c)) ?? ''));
    return r ? centered(r, cardW, cardH, 1) : null;
  };
  const opponents = view.players.filter((p) => p.id !== view.me);

  for (const e of view.events) {
    if (out.length >= MAX_GHOSTS) break;
    if (e.type === 'bito') {
      const dst = anchors.rect(DISCARD);
      if (!dst) continue;
      e.cards.forEach((c, i) => {
        const from = srcOf(c);
        if (!from) return;
        out.push({
          id: `g${seq++}`,
          card: c,
          from,
          to: centered(dst, cardW, cardH, 1),
          delay: i * 0.04,
          duration: 0.5,
          rotate: jitter(cardId(c)) * 30,
          fade: true,
        });
      });
    } else if (e.type === 'taken' && e.player !== view.me) {
      const dst = anchors.rect(seatKey(e.player));
      if (!dst) continue;
      e.cards.forEach((c, i) => {
        const from = srcOf(c);
        if (!from) return;
        out.push({
          id: `g${seq++}`,
          card: c,
          from,
          to: centered(dst, cardW, cardH, 0.4),
          delay: i * 0.04,
          duration: 0.5,
          rotate: jitter(cardId(c)) * 20,
          fade: true,
        });
      });
    } else if ((e.type === 'draw' || e.type === 'deal') && deck) {
      const counts: [PlayerId, number][] =
        e.type === 'draw'
          ? Object.entries(e.counts ?? {}).map(([p, n]) => [p, clampCount(n)] as [PlayerId, number])
          : opponents.map((p) => [p.id, Math.min(6, p.cardCount)] as [PlayerId, number]);
      const step = e.type === 'deal' ? 0.05 : 0.08;
      let k = 0;
      // раздача — по кругу, добор — по игрокам
      const rounds = e.type === 'deal' ? 6 : 1;
      for (let r = 0; r < rounds; r++) {
        for (const [p, n] of counts) {
          if (p === view.me) {
            k += e.type === 'deal' ? 1 : n;
            continue;
          }
          const dst = anchors.rect(seatKey(p));
          if (!dst) continue;
          const take = e.type === 'deal' ? (r < n ? 1 : 0) : n;
          for (let i = 0; i < take; i++) {
            if (out.length >= MAX_GHOSTS) return out;
            out.push({
              id: `g${seq++}`,
              card: null,
              from: centered(deck, cardW, cardH, 1),
              to: centered(dst, cardW, cardH, 0.4),
              delay: k++ * step,
              duration: 0.45,
              rotate: jitter(`${p}${k}`) * 15,
              fade: true,
            });
          }
        }
      }
    }
  }
  return out;
}

export function FlyLayer({ ghosts, onDone }: { ghosts: Ghost[]; onDone: (id: string) => void }) {
  return (
    <div className="fly-layer" aria-hidden="true">
      {ghosts.map((g) => {
        const dx = g.to.x + g.to.w / 2 - (g.from.x + g.from.w / 2);
        const dy = g.to.y + g.to.h / 2 - (g.from.y + g.from.h / 2);
        return (
          <motion.div
            key={g.id}
            className="ghost"
            style={{ left: g.from.x, top: g.from.y, width: g.from.w, height: g.from.h }}
            initial={{ x: 0, y: 0, rotate: 0, scale: 1, opacity: 1 }}
            animate={{ x: dx, y: dy, rotate: g.rotate, scale: g.to.w / g.from.w, opacity: g.fade ? [1, 1, 0] : 1 }}
            transition={{ duration: g.duration, delay: g.delay, ease: [0.4, 0, 0.2, 1] }}
            onAnimationComplete={() => onDone(g.id)}
          >
            {g.card ? <CardFace card={g.card} /> : <CardBack />}
          </motion.div>
        );
      })}
    </div>
  );
}
