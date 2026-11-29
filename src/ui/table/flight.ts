import { animate } from 'motion/react';

export interface FlightOpts {
  /** Смещение старта относительно конечного положения элемента. */
  dx: number;
  dy: number;
  delay?: number;
  scaleFrom?: number;
  scaleTo?: number;
  rotateFrom?: number;
  rotateTo?: number;
  /** Перевернуть рубашка → лицо в первой половине полёта. */
  flip?: boolean;
  /** Растаять в конце (для призраков). */
  fadeOut?: boolean;
  onDone?: () => void;
}

export interface FlightControls {
  stop(): void;
}

/**
 * «Живой» полёт карты: по дуге (квадратичная кривая Безье), с подъёмом —
 * карта чуть увеличивается и отбрасывает тень, — с поворотом в воздухе и мягкой посадкой.
 * Элемент уже стоит в конечной позиции; мы ведём его transform от старта к нулю.
 */
export function fly(el: HTMLElement, o: FlightOpts): FlightControls {
  const dist = Math.hypot(o.dx, o.dy);
  const duration = Math.min(0.8, 0.4 + dist / 1600);
  const arc = Math.min(170, 24 + dist * 0.3);
  // контрольная точка: середина пути, поднятая вверх и чуть в сторону
  const cx = o.dx / 2 + o.dy * 0.15;
  const cy = o.dy / 2 - arc;
  const s0 = o.scaleFrom ?? 1;
  const s1 = o.scaleTo ?? 1;
  const r0 = o.rotateFrom ?? 0;
  const r1 = o.rotateTo ?? 0;
  const spin = (o.dx >= 0 ? 1 : -1) * Math.min(26, 6 + dist / 28);
  const shadow = !o.flip; // filter ломает 3D-переворот

  const set = (t: number) => {
    const u = 1 - t;
    const x = u * u * o.dx + 2 * u * t * cx;
    const y = u * u * o.dy + 2 * u * t * cy;
    const lift = Math.sin(Math.PI * t);
    const s = s0 + (s1 - s0) * t + 0.14 * lift;
    const r = r0 + (r1 - r0) * t + spin * lift;
    let tf = `perspective(900px) translate(${x}px, ${y}px) rotate(${r}deg) scale(${s})`;
    if (o.flip) tf += ` rotateY(${180 * Math.max(0, 1 - t / 0.55)}deg)`;
    el.style.transform = tf;
    if (shadow) el.style.filter = `drop-shadow(0 ${3 + 16 * lift}px ${5 + 14 * lift}px rgba(0,0,0,${0.22 + 0.22 * lift}))`;
    if (o.fadeOut) el.style.opacity = t > 0.8 ? String(Math.max(0, 1 - (t - 0.8) / 0.2)) : '1';
  };

  set(0);
  const a = animate(0, 1, {
    duration,
    delay: o.delay ?? 0,
    ease: [0.32, 0.62, 0.34, 1],
    onUpdate: set,
    onComplete: () => {
      if (!o.fadeOut && s1 === 1 && r1 === 0) {
        el.style.transform = '';
        el.style.filter = '';
      }
      o.onDone?.();
    },
  });
  return {
    stop() {
      a.stop();
    },
  };
}

export const center = (r: { left: number; top: number; width: number; height: number }) => ({
  x: r.left + r.width / 2,
  y: r.top + r.height / 2,
});
