import { createContext, useCallback, useContext } from 'react';

/** Реестр DOM-якорей стола (места, колода, отбой) для расчёта траекторий полёта. */
export interface Anchors {
  set(key: string, el: HTMLElement | null): void;
  rect(key: string): DOMRect | null;
}

export function makeAnchors(): Anchors {
  const m = new Map<string, HTMLElement>();
  return {
    set(key, el) {
      if (el) m.set(key, el);
      else m.delete(key);
    },
    rect(key) {
      return m.get(key)?.getBoundingClientRect() ?? null;
    },
  };
}

export const AnchorCtx = createContext<Anchors>(makeAnchors());

export function useAnchor(key: string): (el: HTMLElement | null) => void {
  const a = useContext(AnchorCtx);
  return useCallback((el: HTMLElement | null) => a.set(key, el), [a, key]);
}

export const seatKey = (id: string) => `seat:${id}`;
export const DECK = 'deck';
export const DISCARD = 'discard';

/** Детерминированное «случайное» число в [-1, 1] по строке. */
export function jitter(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 2001) / 1000 - 1;
}
