# Задача 02: Карты и тасование

[← План](../plan.md)

**Файлы:**
- Создать: `src/game/cards.ts`, `src/game/rng.ts`
- Тесты: `tests/game/cards.test.ts`, `tests/game/rng.test.ts`

**Интерфейсы (Даёт):**
```ts
// cards.ts
export type Suit = 'S' | 'H' | 'D' | 'C';
export type Rank = 2|3|4|5|6|7|8|9|10|11|12|13|14; // 11=J 12=Q 13=K 14=A
export interface Card { suit: Suit; rank: Rank }
export type DeckSize = 36 | 52;
export const SUITS: readonly Suit[];               // ['S','H','D','C']
export function makeDeck(size: DeckSize): Card[];  // по мастям в порядке SUITS, внутри по возрастанию
export function cardId(c: Card): string;          // '6S', '10H', 'QD', 'AC'
export function parseCardId(id: string): Card;     // обратная, бросает Error на мусор
export function sameCard(a: Card, b: Card): boolean;
export function beats(defense: Card, attack: Card, trump: Suit): boolean;
// rng.ts
export function rngFromSeed(seed: Uint8Array): () => number;           // [0,1), sfc32 на первых 16 байтах
export function shuffle<T>(items: readonly T[], seed: Uint8Array): T[]; // Фишер–Йетс, новый массив
```

- [ ] **Шаг 1: тесты (упадут).**
  - `makeDeck 36`: длина 36, младшая карта 6, нет дублей по `cardId`.
  - `makeDeck 52`: длина 52, младшая карта 2.
  - `cardId roundtrip`: для всех карт `parseCardId(cardId(c))` равно `c`. `cardId({suit:'H',rank:10}) === '10H'`. `parseCardId('1X')` бросает ошибку.
  - `beats`:
    - `7H` бьёт `6H`; `6H` не бьёт `7H`;
    - козырь `6S` бьёт `AH` при козыре `S`;
    - `AH` не бьёт `6S` при козыре `S`;
    - `AD` не бьёт `6H` при козыре `S` (разные масти, не козырь);
    - `7S` бьёт `6S` при козыре `S`.
  - `shuffle deterministic`: одинаковый сид даёт одинаковый порядок; сиды `[1,0…]` и `[2,0…]` дают разные порядки; исходный массив не меняется; результат — перестановка исходного.
  - `rng range`: 10 000 вызовов, все значения в `[0,1)`.
- [ ] **Шаг 2:** `npx vitest run tests/game` — FAIL, модулей нет.
- [ ] **Шаг 3:** реализовать по сигнатурам выше. sfc32 — четыре `uint32` из байт сида (little-endian), 15 холостых итераций; при сиде короче 16 байт дополнить нулями.
- [ ] **Шаг 4:** `npx vitest run tests/game` — PASS.
- [ ] **Шаг 5:** коммит `feat(game): cards, beats, seeded shuffle`.
