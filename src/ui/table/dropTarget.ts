/** Куда ляжет брошенная карта — по перекрытию её прямоугольника с целями, а не по точке указателя. */

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Доля площади карты над парой, с которой бросок засчитывается. */
export const PAIR_OVERLAP = 0.25;
/** Указатель в паре, расширенной на эту долю ширины карты, — тоже попадание. */
export const PAIR_PAD = 0.3;
/** Доля площади карты над столом, с которой бросок засчитывается. */
export const TABLE_OVERLAP = 0.2;

export interface DropPair {
  index: number;
  rect: Rect;
  /** Эта карта может побить эту пару. */
  valid: boolean;
}

export interface DropResult {
  /** Валидная пара под картой. */
  pair: number | null;
  /** Невалидная пара под картой (для подсказки), если валидной нет. */
  blocked: number | null;
  table: boolean;
}

const area = (r: Rect) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

const inside = (p: Point, r: Rect, pad = 0) =>
  p.x >= r.left - pad && p.x <= r.right + pad && p.y >= r.top - pad && p.y <= r.bottom + pad;

function best(card: Rect, pointer: Point, pairs: DropPair[]): number | null {
  const a = area(card) || 1;
  const pad = PAIR_PAD * (card.right - card.left);
  let pick: { index: number; score: number } | null = null;
  for (const p of pairs) {
    const ov = overlap(card, p.rect) / a;
    const hit = inside(pointer, p.rect, pad);
    if (ov < PAIR_OVERLAP && !hit) continue;
    // Указатель внутри пары — небольшой бонус, чтобы при равном перекрытии выиграла пара под пальцем.
    const score = ov + (inside(pointer, p.rect) ? 0.01 : 0);
    if (!pick || score > pick.score) pick = { index: p.index, score };
  }
  return pick ? pick.index : null;
}

export function pickDropTarget(card: Rect, pointer: Point, pairs: DropPair[], table: Rect | null): DropResult {
  const pair = best(card, pointer, pairs.filter((p) => p.valid));
  const blocked = pair === null ? best(card, pointer, pairs.filter((p) => !p.valid)) : null;
  const a = area(card) || 1;
  const onTable = table !== null && (overlap(card, table) / a >= TABLE_OVERLAP || inside(pointer, table));
  return { pair, blocked, table: onTable };
}
