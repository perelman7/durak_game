import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cardId } from '../../game/cards';
import type { ActionError } from '../../game/types';
import type { RoomSession, RoomSnapshot } from '../../room/session';
import { buttonsFor, playableCards, type UiButton } from './actions';
import { ActionBar } from './ActionBar';
import { AnchorCtx, makeAnchors } from './anchors';
import { DeckPile } from './DeckPile';
import { Discard } from './Discard';
import { FlyLayer, ghostsFor, type Ghost } from './FlyLayer';
import { cardWidth, Hand, useDrawnCards } from './Hand';
import { seatPositions } from './layout';
import { Seat } from './Seat';
import { TableArea } from './TableArea';
import './table.css';
import { TrumpReveal } from './TrumpReveal';

const ERRORS: Record<ActionError, string> = {
  'game-over': 'Партия окончена',
  'not-your-turn': 'Нельзя: не ваш ход',
  'not-in-hand': 'Нельзя: нет такой карты',
  'bad-rank': 'Нельзя: не то достоинство',
  limit: 'Нельзя: лимит карт',
  'cannot-beat': 'Нельзя: этой картой не побить',
  'bad-target': 'Нельзя: эта карта уже отбита',
  'transfer-not-allowed': 'Нельзя перевести',
  'nothing-to-take': 'Нечего брать',
  'cannot-pass': 'Нельзя: сначала подкиньте или дождитесь',
};
const TOAST_MS = 1500;

export function Table({ session, snapshot }: { session: RoomSession; snapshot: RoomSnapshot }) {
  return (
    <MotionConfig reducedMotion="user">
      <TableInner session={session} snapshot={snapshot} />
    </MotionConfig>
  );
}

function TableInner({ session, snapshot }: { session: RoomSession; snapshot: RoomSnapshot }) {
  const view = snapshot.view!;
  const me = view.me;
  const anchors = useMemo(makeAnchors, []);
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);

  const names = useMemo(() => {
    const m = new Map<string, { name: string; online: boolean }>();
    for (const p of snapshot.lobby?.players ?? []) m.set(p.id, { name: p.name, online: p.online });
    return m;
  }, [snapshot.lobby]);
  const nameOf = useCallback((id: string) => names.get(id)?.name ?? 'Игрок', [names]);

  // ---- выбор карт ----
  const [selected, setSelected] = useState<string[]>([]);
  const playable = useMemo(() => playableCards(view), [view]);
  useEffect(() => {
    setSelected((sel) => {
      const next = sel.filter((id) => playable.has(id));
      return next.length === sel.length ? sel : next;
    });
  }, [playable]);
  // Карты берём из руки, а не парсим id: view приходит от ведущего и может быть битым.
  const selectedCards = useMemo(() => view.hand.filter((c) => selected.includes(cardId(c))), [view.hand, selected]);
  const buttons = useMemo(() => buttonsFor(view, selectedCards), [view, selectedCards]);
  const isDefender = me === view.defender;

  const toggle = useCallback(
    (id: string) => {
      if (!playable.has(id)) return;
      setSelected((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));
    },
    [playable],
  );

  // ---- действия и тосты ----
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);
  const say = useCallback((text: string) => setToast({ text, key: Date.now() }), []);

  const run = useCallback(
    async (action: UiButton['action']) => {
      if (!action) return;
      const err = await session.act(action);
      if (err) say(ERRORS[err] ?? 'Нельзя');
      else setSelected([]);
    },
    [session, say],
  );

  const onPair = useCallback(
    (index: number) => {
      if (selected.length !== 1) {
        say(selected.length === 0 ? 'Выберите карту, чтобы отбиться' : 'Отбивайтесь одной картой');
        return;
      }
      void run({ type: 'defend', attackIndex: index, card: selectedCards[0]! });
    },
    [selected, selectedCards, run, say],
  );

  const attackBtn = buttons.find((b) => b.kind === 'attack');
  const onTable = useCallback(() => {
    if (attackBtn) void run(attackBtn.action);
  }, [attackBtn, run]);

  // ---- анимации по событиям ----
  const rectsRef = useRef(new Map<string, DOMRect>());
  const seenVersion = useRef<number | null>(null);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const vw = typeof window === 'undefined' ? 1024 : window.innerWidth;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (seenVersion.current !== view.version) {
      const first = seenVersion.current === null;
      seenVersion.current = view.version;
      if (!reduce && (!first || view.version === 0)) {
        const g = ghostsFor(view, rectsRef.current, anchors, cardWidth(vw));
        if (g.length > 0) setGhosts((prev) => [...prev, ...g]);
      }
    }
    const capture = () => {
      const m = new Map<string, DOMRect>();
      root.querySelectorAll<HTMLElement>('[data-card-id]').forEach((el) => m.set(el.dataset.cardId!, el.getBoundingClientRect()));
      rectsRef.current = m;
    };
    capture();
    // Во время layout-анимаций позиции «в полёте» — перечитываем, когда карты лягут.
    const t = setTimeout(capture, 600);
    return () => clearTimeout(t);
  });
  const dropGhost = useCallback((id: string) => setGhosts((g) => g.filter((x) => x.id !== id)), []);

  // карты стола, положенные соперниками в последнем действии, прилетают от их мест
  const placedBy = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of view.events) {
      if ((e.type === 'attack' || e.type === 'transfer') && e.player !== me) e.cards.forEach((c) => m.set(cardId(c), e.player));
      if (e.type === 'defend' && e.player !== me) m.set(cardId(e.defense), e.player);
    }
    return m;
  }, [view.events, me]);

  const drew = view.events.some((e) => e.type === 'draw' || e.type === 'deal');
  const tableIds = view.table.flatMap((p) => (p.defense ? [cardId(p.attack), cardId(p.defense)] : [cardId(p.attack)]));
  const fromDeck = useDrawnCards(view.hand, tableIds, view.version, drew);

  // ---- показ козыря ----
  const revealKey = view.firstMove && view.version === 0 ? `${snapshot.lobby?.game ?? 0}` : null;
  const [revealDone, setRevealDone] = useState<string | null>(null);
  const endReveal = useCallback(() => setRevealDone(revealKey), [revealKey]);

  // ---- раскладка ----
  const seats = seatPositions(view);
  const meP = view.players.find((p) => p.id === me);
  const badgeOf = (id: string) =>
    view.taking && id === view.defender ? 'беру' : view.passed.includes(id) && view.table.length > 0 ? 'пас' : null;
  const roleOf = (id: string) => (id === view.defender ? 'отбивается' : id === view.attacker ? 'ходит' : null);

  let status = '';
  if (meP?.out) status = 'Вы вышли из игры';
  else if (view.crown === me) status = isDefender ? 'Отбивайтесь' : 'Ваш ход';
  else if (view.crown) status = `Ждём: ${nameOf(view.crown)}`;
  if (!meP?.out && !isDefender && selected.length > 0 && !attackBtn) status = 'Эти карты сейчас не подкинуть';
  if (isDefender && selected.length === 1 && view.table.some((p) => p.defense === null)) status = 'Нажмите на карту, которую бьёте';

  return (
    <AnchorCtx.Provider value={anchors}>
      <div className="table-root" ref={rootRef}>
        <div className="opponents">
          {view.players
            .filter((p) => p.id !== me)
            .map((p) => {
              const pos = seats[p.id] ?? { x: 0.5, y: 0 };
              return (
                <Seat
                  key={p.id}
                  id={p.id}
                  name={nameOf(p.id)}
                  crown={view.crown === p.id}
                  cardCount={p.cardCount}
                  badge={badgeOf(p.id)}
                  role={roleOf(p.id)}
                  out={p.out}
                  offline={names.get(p.id)?.online === false}
                  style={{ left: `${6 + pos.x * 88}%`, top: `${pos.y * 62}%` }}
                />
              );
            })}
        </div>

        <div className="center">
          <DeckPile count={view.deckCount} trumpCard={view.trumpCard} />
          <TableArea
            table={view.table}
            placedBy={placedBy}
            targetable={isDefender && !view.taking}
            canDrop={!!attackBtn}
            onPair={onPair}
            onTable={onTable}
          />
          <Discard count={view.discardCount} />
        </div>

        <div className="me">
          <div className="toast-slot">
            <AnimatePresence>
              {toast && (
                <motion.div
                  key={toast.key}
                  className="toast"
                  role="alert"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                >
                  {toast.text}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <ActionBar buttons={buttons} status={status} onAction={(b) => void run(b.action)} />
          <Hand
            hand={view.hand}
            trump={view.trump}
            selected={selected}
            playable={playable}
            fromDeck={fromDeck}
            onToggle={toggle}
          />
          <Seat
            id={me}
            name={nameOf(me)}
            crown={view.crown === me}
            cardCount={null}
            badge={badgeOf(me)}
            role={roleOf(me)}
            out={!!meP?.out}
            className="my-seat"
          />
        </div>

        <FlyLayer ghosts={ghosts} onDone={dropGhost} />
        {revealKey && revealDone !== revealKey && view.firstMove && (
          <TrumpReveal
            player={view.firstMove.player}
            name={view.firstMove.player === me ? 'Вы' : nameOf(view.firstMove.player)}
            card={view.firstMove.card}
            onDone={endReveal}
          />
        )}
      </div>
    </AnchorCtx.Provider>
  );
}
