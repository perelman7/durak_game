# Задача 05: Перевод, список ходов, представление

[← План](../plan.md)

**Файлы:**
- Изменить: `src/game/round.ts` — ветка `transfer`.
- Создать: `src/game/legal.ts`, `src/game/view.ts`, `src/game/index.ts` (реэкспорт всего `src/game`).
- Тесты: `tests/game/transfer.test.ts`, `tests/game/view.test.ts`, `tests/game/simulation.test.ts`, хелпер `tests/game/bots.ts`.

**Интерфейсы:**
- Использует: `applyAction`, `nextActive`, `throwers` из [задачи 04](04-engine-round.md).
- Даёт:
```ts
// legal.ts — UI и боты знают только view, поэтому основа — функция от view
export function legalActionsFromView(view: PlayerView): Action[];
//  одиночные attack/transfer каждой подходящей картой, все допустимые defend,
//  take и pass, если они разрешены. Ровно те действия, для которых applyAction даёт ok.
export function legalActions(state: GameState, player: PlayerId): Action[]; // = legalActionsFromView(viewFor(state, player))
// view.ts
export interface PlayerView {
  me: PlayerId; hand: Card[]; config: GameConfig;
  players: { id: PlayerId; cardCount: number; out: boolean }[]; // в порядке мест
  table: TablePair[]; deckCount: number; trumpCard: Card; trump: Suit; discardCount: number;
  attacker: PlayerId; defender: PlayerId; crown: PlayerId | null;
  passed: PlayerId[]; taking: boolean; roundLimit: number; firstRound: boolean;
  phase: 'playing' | 'finished'; fool: PlayerId | null;
  firstMove: { player: PlayerId; card: Card } | null;
  events: GameEvent[]; version: number;
}
export function crownHolder(state: GameState): PlayerId | null;
export function viewFor(state: GameState, me: PlayerId): PlayerView; // рука только своя
```
- `tests/game/bots.ts`: `playRandomGame(config, nPlayers, seed, onStep?: (s: GameState) => void): GameState`. Перед каждым ходом собрать `legalActions` всех игроков и с помощью `rngFromSeed` выбрать игрока и действие.

**Правило перевода** (только `mode === 'perevodnoy'`, иначе `transfer-not-allowed`):
- Переводит только defender, `!taking`, стол не пуст, ни одна карта не отбита.
- Все карты `cards` того же достоинства, что карты стола.
- `nd = nextActive(defender)`, причём `hands[nd].length ≥ table.length + cards.length`. В первом раунде дополнительно `table.length + cards.length ≤ 5`.
- Любое нарушение → `transfer-not-allowed`.
- Эффект:
  - пары добавляются на стол;
  - `attacker = старый defender`, `defender = nd`;
  - `passed = []`;
  - `roundLimit = firstRound ? min(5, hands[nd].length) : hands[nd].length`;
  - событие `transfer`.

**`crownHolder`:**
- `finished` → `null`;
- стол пуст → `attacker`;
- есть неотбитые и `!taking` → `defender`;
- иначе первый из `throwers`, который не в `passed`, по порядку мест начиная с attacker;
- если таких нет → `null`.

- [ ] **Шаг 1: тесты (упадут).**
  - `transfer moves defense to next`: 3 игрока. A атакует `7H`, B переводит `7S`. Теперь `defender = C`, `attacker = B`, на столе 2 карты.
  - `transfer blocked when defended`: B уже отбил одну карту → `transfer-not-allowed`.
  - `transfer blocked when next has too few cards`: у C 1 карта, на столе будет 2 → `transfer-not-allowed`.
  - `transfer in podkidnoy` → `transfer-not-allowed`.
  - `transfer back in 2 players`: 2 игрока, перевод возвращает атаку атакующему. Проверить роли.
  - `crown`:
    - пустой стол → attacker;
    - неотбитая карта → defender;
    - всё отбито → attacker;
    - attacker пасанул → следующий thrower;
    - `taking` → attacker.
  - `view hides others`: в `viewFor(s,'a')` нет ни одной карты из рук `b` и `c`. Проверить по `JSON.stringify` и `cardId` каждой чужой карты. `cardCount` совпадает.
  - `legalActions matches applyAction`: на 200 случайных состояниях из `playRandomGame` каждое действие из `legalActions` даёт `ok`. Для каждой карты руки, которой нет среди одиночных атак, `attack` даёт ошибку.
  - **Симуляция** (Зона внимания #2):
    - 300 партий на каждую комбинацию колода {36, 52} × игроки {2, 3, 4, 6} × режим;
    - каждая партия заканчивается за ≤ 3000 шагов;
    - на каждом шаге `Σ рук + deck + карты стола + discardCount === deckSize`, все карты уникальны;
    - в конце `phase === 'finished'`.
- [ ] **Шаг 2:** `npx vitest run tests/game` — FAIL.
- [ ] **Шаг 3:** реализовать перевод, `legal.ts`, `view.ts`, `index.ts`.
- [ ] **Шаг 4:** `npx vitest run tests/game` — PASS. Симуляция занимает меньше 20 с.
- [ ] **Шаг 5:** коммит `feat(game): transfer, legal actions, player view`.
