# Задача 08: Ведущий и клиент

[← План](../plan.md)

**Файлы:**
- Создать: `src/room/protocol.ts`, `src/room/storage.ts`, `src/room/session.ts`, `src/room/host.ts`, `src/room/client.ts`
- Тест: `tests/room/room.test.ts`, хелпер `tests/room/harness.ts`

**Интерфейсы:**
- Использует:
  - `ReliableChannel`, `MemoryNetwork` из [задачи 07](07-reliable-channel.md);
  - `createGame`, `applyAction`, `viewFor`, `legalActions` из `src/game`;
  - `fairness.ts` из [задачи 06](06-crypto-fairness.md).
- Даёт:
```ts
// protocol.ts
export type PathKind = 'self' | 'direct' | 'relay' | null;
export interface LobbyPlayer { id: PlayerId; name: string; online: boolean; path: PathKind }
export interface LobbyInfo { roomId: string; config: GameConfig; hostId: PlayerId;
  phase: 'lobby' | 'dealing' | 'playing' | 'finished'; game: number; players: LobbyPlayer[] }
export type ClientMsg =
  | { t: 'hello'; playerId: PlayerId; token: string; name: string }
  | { t: 'action'; aid: string; action: Action }
  | { t: 'commit'; game: number; hash: string }
  | { t: 'reveal'; game: number; secret: string };
export type HostMsg =
  | { t: 'lobby'; lobby: LobbyInfo }
  | { t: 'denied'; reason: 'full' | 'started' | 'bad-token' }
  | { t: 'commit-req'; game: number }
  | { t: 'reveal-req'; game: number; commits: Record<PlayerId, string> }
  | { t: 'view'; view: PlayerView; aid?: string }   // aid — только автору действия
  | { t: 'reject'; aid: string; error: ActionError }
  | { t: 'audit'; audit: DealAudit };
// storage.ts — обёртки localStorage с try/catch; в тестах принимают объект Storage
export interface Identity { playerId: PlayerId; token: string; isHost: boolean }
export function getName(s?: Storage): string; export function setName(name: string, s?: Storage): void;
export function getIdentity(roomId: string, s?: Storage): Identity | null;
export function createIdentity(roomId: string, isHost: boolean, s?: Storage): Identity;
export function saveHostSnapshot(roomId: string, snap: HostSnapshot, s?: Storage): void;
export function loadHostSnapshot(roomId: string, s?: Storage): HostSnapshot | null;
// session.ts — то, что видит UI; реализуют и ведущий, и клиент
export type AuditResult = 'ok' | 'mismatch' | null;
export interface RoomSnapshot {
  me: PlayerId; isHost: boolean; lobby: LobbyInfo | null; view: PlayerView | null;
  denied: 'full' | 'started' | 'bad-token' | null; hostOnline: boolean; audit: AuditResult;
}
export interface RoomSession {
  getSnapshot(): RoomSnapshot;                     // стабильная ссылка, пока ничего не изменилось (для useSyncExternalStore)
  subscribe(cb: () => void): () => void;
  act(action: Action): Promise<ActionError | null>;
  startGame(): void;                               // только ведущий; ≥ 2 игроков
  nextGame(): void;                                // только ведущий, после finished
  close(): void;
}
// host.ts
export interface HostSnapshot { lobby: LobbyInfo; tokens: Record<PlayerId, string>; state: GameState | null;
  prevFool: PlayerId | null; dealing: { commits: Record<PlayerId,string>; reveals: Record<PlayerId,string> } | null;
  lastAudit: DealAudit | null }
export function createHost(opts: { channel: ReliableChannel; roomId: string; config: GameConfig; me: Identity; name: string;
  storage?: Storage; pathOf?: (peer: PeerId) => PathKind; restore?: HostSnapshot | null }): RoomSession;
// client.ts
export function createClient(opts: { channel: ReliableChannel; roomId: string; me: Identity; name: string; storage?: Storage }): RoomSession;
```

**Поведение ведущего:**
- **Карта пиров.** Ведущий держит соответствие `peer → playerId`, оно заполняется из `hello`.
- **Обработка `hello`:**
  - Токен известен и совпадает → пир переподключился: обновить peer, отправить `lobby` и последний `view`.
  - Токен известен, но не совпадает → `denied: 'bad-token'`.
  - Новый игрок, фаза ≠ `lobby` → `denied: 'started'`.
  - Новый игрок, мест нет → `denied: 'full'`.
  - Иначе добавить игрока в конец списка мест.
- **Рассылка лобби.** `lobby` рассылается всем при любом изменении: состав, online, path, фаза. `online` берётся из `channel.onStatus`, у самого ведущего `path = 'self'`.
- **`startGame` / `nextGame`:**
  - `game += 1`, фаза `dealing`, `commit-req` всем игрокам. Ведущий тоже коммитит — через тот же код, что и клиенты, локально.
  - Когда собраны все commits → `reveal-req` с полным набором.
  - Каждый reveal проверяется через `verifyReveal`. Неверный reveal → игнорировать и оставить фазу `dealing`.
  - Когда собраны все reveals → `createGame(config, seat-order, combineSeed, prevFool)`, фаза `playing`, каждому его `view`.
- **Действия.**
  - `action` → `applyAction`. Ok → каждому его `viewFor`. Ошибка → `reject` автору.
  - Действия применяются строго в порядке получения.
  - Свой `act` у ведущего идёт тем же путём.
- **Конец партии.** `finished` → фаза `finished`, `prevFool = fool`, рассылка `audit`.
- **Снимок.** После каждого изменения — `saveHostSnapshot`. `restore` поднимает всё как было и повторно рассылает `lobby`/`view`.

**Поведение клиента:**
- **Приветствие.** `hello` уходит на каждого пира при `join` и сразу при старте. Отвечает только ведущий.
- **Выбор ведущего.** Ведущим считается пир, приславший `lobby` с `hostId`, — от остальных `lobby` игнорируется.
- **Раздача.**
  - На `commit-req`: `newSecret` → отправить `commit`; секрет и commit сохранить в памяти.
  - На `reveal-req`: проверить, что там есть и совпадает собственный commit, затем отправить `reveal`.
- **Ходы.**
  - `view` → снимок.
  - `act` → `aid = crypto.randomUUID()`; промис резолвится `null` на следующий `view` с ростом `version`, где ход учтён, или ошибкой на `reject` с тем же `aid`.
- **Аудит.** На `audit` → `auditDeal` со стартовой рукой (первый `view` партии) → `snapshot.audit`.
- **Ведущий в сети.** `hostOnline` — по `channel.onStatus` пира ведущего.

- [x] **Шаг 1: харнесс.** `tests/room/harness.ts`:
  - `makeRoom(n, config)` создаёт `MemoryNetwork`, ведущего и `n-1` клиентов на `ReliableChannel` с fake `Storage` (Map);
  - `settle()` прокручивает фейковые таймеры и микрозадачи до тишины;
  - `playToEnd(sessions)` — боты ходят по `legalActionsFromView(snapshot.view)` из [задачи 05](05-engine-transfer-view.md).
- [x] **Шаг 2: тесты (упадут).**
  - `lobby join`: ведущий и 2 клиента. У всех в `lobby.players` 3 имени в порядке входа, все `online`.
  - `denied when full`: `maxPlayers: 2`, третий получает `denied: 'full'`.
  - `denied when started`: после старта новый игрок получает `denied: 'started'`.
  - `full game with bots`: 3 игрока играют до `finished`. У всех один `fool`, у всех `audit === 'ok'`. Сумма `cardCount` в каждом `view` согласована с `deckCount`.
  - `reject illegal action`: клиент атакует не в свой ход → `act` резолвится `'not-your-turn'`.
  - `concurrent throw-ins`: два клиента в одном тике подкидывают сверх лимита — одно принято, другое `limit`.
  - `client reconnect` (Зона внимания #3): закрыть транспорт клиента, создать новый транспорт и канал с той же `Identity` → тот же `view.hand`, место за столом сохранено.
  - `host restores snapshot` (Зона внимания #3): закрыть ведущего посреди партии, поднять `createHost` с `restore: loadHostSnapshot(...)` → клиенты получают тот же `version`, игра продолжается до конца.
  - `bad reveal ignored`: клиент шлёт reveal, не совпадающий с commit → фаза остаётся `dealing`, `view` не появляется.
  - `next game attacks fool`: после `finished` вызвать `nextGame` → `defender` новой партии равен прошлому `fool`, `firstMove === null`.
- [x] **Шаг 3:** `npx vitest run tests/room` — FAIL.
- [x] **Шаг 4:** реализовать `protocol`, `storage`, `host`, `client`.
- [x] **Шаг 5:** `npm test` — весь набор PASS.
- [x] **Шаг 6:** коммит `feat(room): host/client sessions with fair deal and reconnect`.
