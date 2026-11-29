import { useAnimate, useReducedMotion } from 'motion/react';
import { useContext, useLayoutEffect } from 'react';
import { AnchorCtx } from './anchors';

export interface FlyIn {
  /** Ключ якоря, откуда прилетает элемент; null — без полёта. */
  from: string | null;
  delay?: number;
  scale?: number;
  /** Перевернуть рубашка → лицо по дороге. */
  flip?: boolean;
  duration?: number;
}

/** Анимация появления элемента «из якоря» (место соперника, колода). Только при монтировании. */
export function useFlyIn<T extends HTMLElement>({ from, delay = 0, scale = 0.6, flip = false, duration = 0.45 }: FlyIn) {
  const [scope, animate] = useAnimate<T>();
  const anchors = useContext(AnchorCtx);
  const reduce = useReducedMotion();

  useLayoutEffect(() => {
    const el = scope.current;
    if (!from || reduce || !el) return;
    const src = anchors.rect(from);
    if (!src) return;
    const dst = el.getBoundingClientRect();
    const dx = src.left + src.width / 2 - (dst.left + dst.width / 2);
    const dy = src.top + src.height / 2 - (dst.top + dst.height / 2);
    const r0 = flip ? 180 : 0;
    // ставим стартовую позицию до отрисовки, чтобы не мигнуть на месте
    el.style.transform = `translate(${dx}px, ${dy}px) scale(${scale}) rotateY(${r0}deg)`;
    animate(
      el,
      { x: [dx, 0], y: [dy, 0], scale: [scale, 1], rotateY: [r0, 0] },
      { duration, delay, ease: [0.22, 1, 0.36, 1] },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return scope;
}
