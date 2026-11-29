import { useLayoutEffect, useRef } from 'react';
import { cardId, type Card as CardT } from '../../game/cards';
import type { PlayerId } from '../../game/types';
import type { PlayerView } from '../../game/view';
import { DECK, DISCARD, jitter, seatKey, type Anchors } from './anchors';
import { CardFace } from './Card';
import { CardBack } from './CardBack';
import { center, fly } from './flight';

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
  rotate: number;
}

/** Прямоугольник размером с карту (× scale), центрированный на якоре. */
function centered(r: DOMRect, w: number, h: number, scale: number): Box {
  return { x: r.left + r.width / 2 - (w * scale) / 2, y: r.top + r.height / 2 - (h * scale) / 2, w: w * scale, h: h * scale };
}

let seq = 0;
/** Защита от мусора в view от ведущего: не больше стольких призраков за раз. */
const MAX_GHOSTS = 80;
const clampCount = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(Math.max(0, Math.floor(n)), 12) : 0);
const cardsOf = (cards: unknown, room: number): CardT[] => (Array.isArray(cards) ? cards.slice(0, Math.max(0, room)) : []);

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
    if (e.type === 'attack' || e.type === 'transfer') cardsOf(e.cards, MAX_GHOSTS).forEach((c) => owner.set(cardId(c), e.player));
    if (e.type === 'defend') owner.set(cardId(e.defense), e.player);
  }
  const srcOf = (c: CardT): Box | null => {
    const r = rects.get(cardId(c)) ?? anchors.rect(seatKey(owner.get(cardId(c)) ?? ''));
    return r ? centered(r, cardW, cardH, 1) : null;
  };
  const opponents = view.players.filter((p) => p.id !== view.me);

  for (const e of view.events) {
    if (out.length >= MAX_GHOSTS) break;
    if (e.type === 'bito' || (e.type === 'taken' && e.player !== view.me)) {
      const dstRect = anchors.rect(e.type === 'bito' ? DISCARD : seatKey(e.player));
      if (!dstRect) continue;
      const to = centered(dstRect, cardW, cardH, e.type === 'bito' ? 1 : 0.4);
      cardsOf(e.cards, MAX_GHOSTS - out.length).forEach((c, i) => {
        const from = srcOf(c);
        if (!from) return;
        out.push({ id: `g${seq++}`, card: c, from, to, delay: i * 0.05, rotate: jitter(cardId(c)) * 25 });
      });
    } else if ((e.type === 'draw' || e.type === 'deal') && deck) {
      const counts: [PlayerId, number][] =
        e.type === 'draw'
          ? Object.entries(e.counts ?? {}).map(([p, n]) => [p, clampCount(n)] as [PlayerId, number])
          : opponents.map((p) => [p.id, Math.min(6, p.cardCount)] as [PlayerId, number]);
      const step = e.type === 'deal' ? 0.07 : 0.1;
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
              rotate: jitter(`${p}${k}`) * 15,
            });
          }
        }
      }
    }
  }
  return out;
}

function GhostCard({ g, onDone }: { g: Ghost; onDone: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // элемент стоит в точке назначения в натуральную величину карты; летим из from
  const w = g.from.w;
  const h = g.from.h;
  const dst = center({ left: g.to.x, top: g.to.y, width: g.to.w, height: g.to.h });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const src = center({ left: g.from.x, top: g.from.y, width: g.from.w, height: g.from.h });
    const c = fly(el, {
      dx: src.x - dst.x,
      dy: src.y - dst.y,
      delay: g.delay,
      scaleFrom: 1,
      scaleTo: g.to.w / w,
      rotateTo: g.rotate,
      fadeOut: true,
      onDone: () => onDone(g.id),
    });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="ghost" style={{ left: dst.x - w / 2, top: dst.y - h / 2, width: w, height: h }}>
      {g.card ? <CardFace card={g.card} /> : <CardBack />}
    </div>
  );
}

export function FlyLayer({ ghosts, onDone }: { ghosts: Ghost[]; onDone: (id: string) => void }) {
  return (
    <div className="fly-layer" aria-hidden="true">
      {ghosts.map((g) => (
        <GhostCard key={g.id} g={g} onDone={onDone} />
      ))}
    </div>
  );
}
