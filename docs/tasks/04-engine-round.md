# Задача 04: Раунд и конец партии

[← План](../plan.md)

**Файлы:**
- Создать: `src/game/round.ts`, `src/game/end.ts`
- Тест: `tests/game/round.test.ts`, `tests/game/end.test.ts`

**Интерфейсы:**
- Использует: `types.ts`, `cards.ts`, хелпер `stateFrom` из [задачи 03](03-engine-setup.md).
- Даёт:
```ts
// round.ts
export function applyAction(state: GameState, player: PlayerId, action: Action): ActionResult; // чистая, state не мутирует
// end.ts
export function isActive(state: GameState, p: PlayerId): boolean;          // не в state.out
export function nextActive(state: GameState, from: PlayerId): PlayerId;    // следующий по часовой, не в out; from может быть в out
export function throwers(state: GameState): PlayerId[];                    // активные ≠ defender с картами на руке
export function finishRound(state: GameState, nextAttacker: PlayerId): GameState; // добор, выход, конец партии, новый раунд
```
Ветку `transfer` здесь не реализуем: `applyAction` с `transfer` возвращает `transfer-not-allowed`. Перевод делается в [задаче 05](05-engine-transfer-view.md).

**Правила `applyAction`.** Общие проверки: `phase === 'finished'` → `game-over`; вышедший игрок → `not-your-turn`; карты не из руки или дубли в `cards` → `not-in-hand`. Успешное действие: `version + 1`, `events` содержит только события этого действия.

- **attack**
  - Игрок ≠ defender. При пустом столе атаковать может только `attacker`, иначе `not-your-turn`.
  - При пустом столе все карты одного достоинства. При непустом столе каждое достоинство должно уже лежать на столе — в атаке или защите. Иначе `bad-rank`.
  - `table.length + cards.length ≤ roundLimit`, иначе `limit`.
  - Разрешено и при `taking` — это подкидывание вдогонку.
  - Эффект: карты убрать из руки и добавить пары, `passed = []`, событие `attack`.
- **defend**
  - Только defender и только при `!taking`, иначе `not-your-turn`.
  - `table[attackIndex]` существует и не отбита, иначе `bad-target`.
  - `beats(card, attack, trump)`, иначе `cannot-beat`.
  - Событие `defend`.
- **take**
  - Только defender при `!taking`. Должна быть хотя бы одна неотбитая карта, иначе `nothing-to-take`.
  - Эффект: `taking = true`, `passed = []`, событие `take-declared`.
- **pass**
  - Игрок ≠ defender, стол не пуст, игрок ещё не в `passed`. Иначе `cannot-pass`.
  - Событие `pass`.

**Автозакрытие** — проверяется после каждого успешного действия. `done = throwers ⊆ passed || table.length >= roundLimit`.
- `taking && done` → взятие. Все карты стола переходят defender, событие `taken`, затем `finishRound(s, nextActive(s, defender))`.
- `!taking && стол не пуст && всё отбито && done` → бито. `discardCount += 2 * table.length`, событие `bito`, затем `finishRound(s, defender)`.

**`finishRound`:**
1. **Добор.** Порядок: `attacker`, затем остальные по часовой от attacker, кроме defender, и defender последним. Вышедших пропускать. Каждый добирает из `deck[0…]` до 6. Событие `draw` с числом взятых карт.
2. **Выход.** Если колода пуста, каждый активный игрок с 0 карт попадает в `out` — по порядку мест, начиная с attacker. Событие `player-out` на каждого.
3. **Конец партии.** Если активных ≤ 1: `phase = 'finished'`, `fool` — оставшийся игрок или `null`, если ушли все сразу. Событие `game-over`.
4. **Новый раунд.**
   - `attacker = isActive(nextAttacker) ? nextAttacker : nextActive(nextAttacker)`.
   - `defender = nextActive(attacker)`.
   - Сбросить: `table = []`, `passed = []`, `taking = false`, `firstRound = false`, `roundLimit = hands[defender].length`.

- [ ] **Шаг 1: тесты (упадут).** Состояния собирать через `stateFrom`.
  - `attacker opens with same rank pair`: `['7H','7S']` принимается. `['7H','8H']` → `bad-rank`.
  - `non-attacker cannot open` → `not-your-turn`.
  - `throw in matching rank from third player`: 3 игрока, на столе `7H`/`9H`. Третий игрок подкидывает `9C` — ok; подкидывает `8C` — `bad-rank`.
  - `limit uses defender hand at round start`: у defender 2 карты и `roundLimit = 2`. Атака двумя картами ok, третья → `limit`.
  - `first round limit 5`: `roundLimit = 5`. Пять карт ok, шестая → `limit`.
  - `concurrent attacks over limit` (Зона внимания #1): `roundLimit = 3`, на столе 2 карты. Игрок B подкидывает 1 карту — ok. Затем игрок C подкидывает 1 карту → `limit`, рука C не изменилась.
  - `defend rules`: младшей картой → `cannot-beat`; в отбитую пару → `bad-target`; козырем → ok.
  - `pass resets on new attack`: A нажал «пас», B подкинул — `passed` пуст.
  - `bito`:
    - всё отбито и все пасанули → стол пуст, `discardCount` вырос, атакует бывший defender;
    - добор идёт в порядке атакующий → прочие → защитник (проверить по `events.draw` и составу рук при известной колоде).
  - `take with follow-up`:
    - defender нажал «Беру», attacker подкинул ещё карту, все пасанули;
    - все карты у defender, атакует следующий за ним;
    - событие `taken` содержит все карты.
  - `auto-close at limit`: стол заполнен до `roundLimit` и всё отбито → бито без «паса».
  - `defender runs out of cards` (Зона внимания #5): колода пуста, defender отбил последнюю карту своей последней картой. Он выходит, `attacker` и `defender` — активные игроки, у attacker есть хотя бы одно допустимое действие (атака любой картой руки — ok).
  - `fool detected`: в конце остаётся один игрок с картами → `fool` равен ему, `phase === 'finished'`.
  - `draw game`: последний отбой забирает последние карты у обоих → `fool === null`, `finished`.
  - `immutability`: исходный state после `applyAction` глубоко равен копии, снятой до вызова.
- [ ] **Шаг 2:** `npx vitest run tests/game` — новые тесты FAIL.
- [ ] **Шаг 3:** реализовать `end.ts`, затем `round.ts` по правилам выше. Копирование — `structuredClone`.
- [ ] **Шаг 4:** `npx vitest run tests/game` — всё PASS.
- [ ] **Шаг 5:** коммит `feat(game): round flow, draw, game end`.
