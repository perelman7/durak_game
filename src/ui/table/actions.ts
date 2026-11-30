import { cardId, sameCard, type Card } from '../../game/cards';
import { legalActionsFromView } from '../../game/legal';
import type { Action } from '../../game/types';
import type { PlayerView } from '../../game/view';

/** Ход и подкидывание — перетаскиванием карты на стол, без кнопок. */
export type ButtonKind = 'transfer' | 'take' | 'bito' | 'pass';

export interface UiButton {
  kind: ButtonKind;
  label: string;
  /** null — нужен выбор карт. */
  action: Action | null;
}

/** cardId карт руки, которые сейчас можно сыграть. */
export function playableCards(view: PlayerView): Set<string> {
  const out = new Set<string>();
  for (const a of legalActionsFromView(view)) {
    if (a.type === 'attack' || a.type === 'transfer') a.cards.forEach((c) => out.add(cardId(c)));
    else if (a.type === 'defend') out.add(cardId(a.card));
  }
  return out;
}

/** Индексы пар, которые card может побить (пусто, если я не защищаюсь или уже беру). */
export function defendTargets(view: PlayerView, card: Card): Set<number> {
  const out = new Set<number>();
  for (const a of legalActionsFromView(view)) if (a.type === 'defend' && sameCard(a.card, card)) out.add(a.attackIndex);
  return out;
}

function legalSingles(view: PlayerView, type: 'attack' | 'transfer'): Set<string> {
  const out = new Set<string>();
  for (const a of legalActionsFromView(view)) if (a.type === type) out.add(cardId(a.cards[0]!));
  return out;
}

function nextActive(view: PlayerView): PlayerView['players'][number] | undefined {
  const n = view.players.length;
  const at = view.players.findIndex((p) => p.id === view.me);
  for (let i = 1; i < n; i++) {
    const p = view.players[(at + i) % n]!;
    if (!p.out) return p;
  }
  return undefined;
}

/** Можно ли выложить выбранные карты одной атакой. */
export function attackOk(view: PlayerView, sel: Card[]): boolean {
  if (sel.length === 0) return false;
  const singles = legalSingles(view, 'attack');
  if (!sel.every((c) => singles.has(cardId(c)))) return false;
  if (view.table.length + sel.length > view.roundLimit) return false;
  // Первый ход раунда — одного достоинства; подкидывание — singles уже проверили ранги.
  if (view.table.length === 0 && !sel.every((c) => c.rank === sel[0]!.rank)) return false;
  return true;
}

export function transferOk(view: PlayerView, sel: Card[]): boolean {
  if (sel.length === 0) return false;
  const singles = legalSingles(view, 'transfer');
  if (!sel.every((c) => singles.has(cardId(c)))) return false;
  const total = view.table.length + sel.length;
  const nd = nextActive(view);
  if (!nd || nd.cardCount < total) return false;
  return !view.firstRound || total <= 5;
}

/** Кнопки панели действий для текущего view и выбранных карт. */
export function buttonsFor(view: PlayerView, selected: Card[]): UiButton[] {
  if (view.phase !== 'playing') return [];
  const legal = legalActionsFromView(view);
  const canPass = legal.some((a) => a.type === 'pass');
  const out: UiButton[] = [];

  if (view.me === view.defender) {
    if (transferOk(view, selected)) {
      out.push({ kind: 'transfer', label: 'Перевести', action: { type: 'transfer', cards: [...selected] } });
    }
    if (legal.some((a) => a.type === 'take')) out.push({ kind: 'take', label: 'Беру', action: { type: 'take' } });
    return out;
  }

  if (canPass) {
    const allBeaten = view.table.every((p) => p.defense !== null);
    if (view.me === view.attacker && allBeaten && !view.taking) {
      out.push({ kind: 'bito', label: 'Бито', action: { type: 'pass' } });
    } else if (view.taking || view.me !== view.attacker) {
      // после «Беру» подкидывающий подтверждает, что больше не подкинет
      out.push({ kind: 'pass', label: view.taking ? 'Пусть берёт' : 'Пас', action: { type: 'pass' } });
    }
  }
  return out;
}
