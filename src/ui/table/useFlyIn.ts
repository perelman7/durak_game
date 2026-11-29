import { useReducedMotion } from 'motion/react';
import { createContext, useLayoutEffect, useRef } from 'react';
import { center, fly } from './flight';

export interface FlySource {
  rect: DOMRect;
  delay?: number;
  /** Масштаб в начале; по умолчанию — по ширине исходного прямоугольника. */
  scale?: number;
  flip?: boolean;
}

/** Откуда прилетают карты: позиции карт с прошлого кадра и признак «стол уже на экране». */
export interface FlightSources {
  prevRect(id: string): DOMRect | null;
  live(): boolean;
}

export const FlightCtx = createContext<FlightSources>({ prevRect: () => null, live: () => false });

/** Полёт элемента при монтировании из точки, которую вернёт `resolve` (вызывается до отрисовки). */
export function useFlyIn<T extends HTMLElement>(resolve: () => FlySource | null) {
  const ref = useRef<T>(null);
  const reduce = useReducedMotion();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || reduce) return;
    const src = resolve();
    if (!src) return;
    const dst = el.getBoundingClientRect();
    if (dst.width === 0) return;
    const a = center(src.rect);
    const b = center(dst);
    const c = fly(el, {
      dx: a.x - b.x,
      dy: a.y - b.y,
      delay: src.delay,
      scaleFrom: src.scale ?? src.rect.width / dst.width,
      flip: src.flip,
    });
    return () => {
      c.stop();
      el.style.transform = '';
      el.style.filter = '';
    };
    // только при монтировании
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}
