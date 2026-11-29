# Задача 03: Начало партии

[← План](../plan.md)

**Файлы:**
- Создать: `src/game/types.ts`, `src/game/setup.ts`
- Тест: `tests/game/setup.test.ts`, хелпер `tests/game/helpers.ts`

**Интерфейсы:**
- Использует: `cards.ts`, `rng.ts` из [задачи 02](02-cards-rng.md).
- Даёт (`types.ts`):
```ts
export type PlayerId = string;
export type Mode = 'podkidnoy' | 'perevodnoy';
export interface GameConfig { deckSize: DeckSize; maxPlayers: 2 | 4 | 6; mode: Mode }
export interface TablePair { attack: Card; defense: Card | null }
export type GameEvent =
  | { type: 'deal' }
  | { type: 'reveal-trump'; player: PlayerId; card: Card }
  | { type: 'attack'; player: PlayerId; cards: Card[] }
  | { type: 'defend'; player: PlayerId; attack: Card; defense: Card }
  | { type: 'transfer'; player: PlayerId; cards: Card[] }
  | { type: 'take-declared'; player: PlayerId }
  | { type: 'pass'; player: PlayerId }
  | { type: 'bito'; cards: Card[] }
  | { type: 'taken'; player: PlayerId; cards: Card[] }
  | { type: 'draw'; counts: Record<PlayerId, number> }
  | { type: 'player-out'; player: PlayerId }
  | { type: 'game-over'; fool: PlayerId | null };
export interface GameState {
  config: GameConfig;
  players: PlayerId[];                 // порядок мест по часовой
  hands: Record<PlayerId, Card[]>;
  deck: Card[];                        // deck[0] берут первым; последний элемент — открытый козырь
  trumpCard: Card; trump: Suit;        // trumpCard остаётся известен и после того, как колода кончилась
  table: TablePair[];
  discardCount: number;
  attacker: PlayerId; defender: PlayerId;
  roundLimit: number;                  // максимум карт атаки на столе в этом раунде
  firstRound: boolean;
  passed: PlayerId[];
  taking: boolean;
  out: PlayerId[];                     // в порядке выхода
  phase: 'playing' | 'finished';
  fool: PlayerId | null;               // finished && null → ничья
  firstMove: { player: PlayerId; card: Card } | null; // показ младшего козыря
  events: GameEvent[];                 // события последнего применённого действия (для анимаций)
  version: number;                     // +1 за каждое успешное действие
}
export type Action =
  | { type: 'attack'; cards: Card[] }
  | { type: 'defend'; attackIndex: number; card: Card }
  | { type: 'transfer'; cards: Card[] }
  | { type: 'take' }
  | { type: 'pass' };
export type ActionError = 'game-over' | 'not-your-turn' | 'not-in-hand' | 'bad-rank'
  | 'limit' | 'cannot-beat' | 'bad-target' | 'transfer-not-allowed' | 'nothing-to-take' | 'cannot-pass';
export type ActionResult = { ok: true; state: GameState } | { ok: false; error: ActionError };
```
- Даёт (`setup.ts`): `createGame(config: GameConfig, players: PlayerId[], seed: Uint8Array, prevFool: PlayerId | null): GameState`.
- Даёт (`tests/game/helpers.ts`): `stateFrom(partial): GameState` — собирает состояние вручную из `cardId`-строк для тестов задач 04–05. Пример: `stateFrom({ hands: { a: ['6S','7H'], b: ['8H'] }, trump: 'S', deck: ['9C'] })`. Недостающие поля заполняются разумными значениями: `attacker = players[0]`, `defender = players[1]`, `roundLimit = 6`.

**Правила `createGame`:**
1. Бросить Error, если `players.length < 2`, или `> config.maxPlayers`, или `players.length * 6 > deckSize`.
2. `deck = shuffle(makeDeck(deckSize), seed)`. `trumpCard = deck[deck.length - 1]`.
3. Раздать по одной карте по кругу с `players[0]`, пока у всех не будет по 6. Остаток — колода.
4. Первый атакующий:
   - если `prevFool ∈ players`, атакует сидящий **перед** дураком — то есть ходят на дурака; `firstMove = null`;
   - иначе атакует владелец младшего козыря; `firstMove = { player, card }`, в `events` добавить `reveal-trump`;
   - если козырей ни у кого нет, атакует `players[0]` и `firstMove = null`.
5. Защищается следующий по кругу. `firstRound = true`, `roundLimit = min(5, карт у защищающегося)`. `events` начинается с `{type:'deal'}`. `version = 0`, `phase = 'playing'`.

- [ ] **Шаг 1: тесты (упадут).**
  - `deals six each`: 4 игрока, колода 36 → у каждого 6, в колоде 12, всего 36 уникальных карт.
  - `trump is last deck card`: `trump === deck.at(-1).suit`.
  - `36 cards 6 players`: колода пуста, `trumpCard` равен последней розданной карте.
  - `lowest trump attacks`: перебрать сиды до первого, где у игроков есть козыри. `attacker` — владелец минимального козыря, `firstMove.card` — этот козырь, `defender` — следующий по кругу.
  - `prevFool defends`: `prevFool = players[2]` → `defender === players[2]`, `attacker === players[1]`, `firstMove === null`.
  - `first round limit 5`: `roundLimit === 5`.
  - `throws on too many players`: 7 игроков или `maxPlayers` 4 при 5 игроках.
  - `deterministic`: одинаковый сид и игроки → `toEqual`.
- [ ] **Шаг 2:** `npx vitest run tests/game/setup.test.ts` — FAIL.
- [ ] **Шаг 3:** реализовать `types.ts`, `setup.ts`, `helpers.ts`.
- [ ] **Шаг 4:** тот же запуск — PASS.
- [ ] **Шаг 5:** коммит `feat(game): game setup and first move`.
