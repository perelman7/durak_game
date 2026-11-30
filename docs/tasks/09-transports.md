# Задача 09: Транспорты A + B

[← План](../plan.md)

**Файлы:**
- Создать:
  - `src/net/trysteroTransport.ts`
  - `src/net/nostrTransport.ts`
  - `src/net/hybridTransport.ts`
  - `src/net/localTransport.ts`
  - `src/net/connect.ts`
- Тесты: `tests/net/hybrid.test.ts`, `tests/net/nostr.test.ts`

**Интерфейсы:**
- Использует: `Transport`, `MemoryNetwork` из [задачи 07](07-reliable-channel.md), `crypto.ts` из [задачи 06](06-crypto-fairness.md).
- Даёт:
```ts
// trysteroTransport.ts — A
export function createTrysteroTransport(roomId: string): Transport;
//  import { joinRoom, selfId } from 'trystero/nostr';
//  joinRoom({ appId: 'durak-p2p-v1', password: roomId,
//             rtcConfig: { iceServers: iceServers() },        // iceServers.ts: STUN + TURN из env (задача 14)
//             relayConfig: { urls: SIGNAL_RELAYS } }, roomId) // relays.ts (задача 14)
//  diag() → { ice: { [peer]: 'srflx/relay' … } } — тип выбранной пары ICE для ?debug=net
//  одно действие makeAction('m') с бинарными данными; onPeerJoin/onPeerLeave → onPeer
// nostrTransport.ts — B
export const NOSTR_KIND = 25051;                   // ephemeral-диапазон, реле не хранят
// Реле по умолчанию — DATA_RELAYS из relays.ts (задача 14).
export const PING_MS = 5000, LEAVE_MS = 20_000;     // ping и leave после тишины
export const STALL_MS = 15_000;                     // нет своего эха → реле переподключается, backoff 1→2→4…≤30 с
export interface RelayPool {                        // подменяется в тестах
  publish(relays: string[], event: object): void;
  subscribe(relays: string[], filter: object, onEvent: (ev: RelayEvent) => void): { close(): void };
  close(relays: string[]): void;
}
//  подписка на каждое реле отдельно; публикация во все, кроме переподключающихся;
//  diag() → { relays: [{ url, state: 'ok' | 'reconnecting', echoAgoSec }] }
export function createNostrTransport(opts: { roomId: string; selfId: PeerId; key: CryptoKey;
  relays?: string[]; pool?: RelayPool /* по умолчанию SimplePool из nostr-tools */ }): Transport;
// hybridTransport.ts
export interface HybridTransport extends Transport {
  pathOf(peer: PeerId): 'direct' | 'relay' | null;
  onPathChange(cb: (peer: PeerId, path: 'direct' | 'relay' | null) => void): () => void;
}
export function createHybridTransport(direct: Transport, relay: Transport, opts?: { fallbackMs?: number /*4000*/ }): HybridTransport;
// localTransport.ts — для e2e и отладки в соседних вкладках
export function createLocalTransport(roomId: string): Transport; // BroadcastChannel('durak:'+roomId), ping 1 c, leave через 4 c тишины
// connect.ts
export type NetMode = 'auto' | 'direct' | 'relay' | 'local';
export function netModeFromUrl(search: string): NetMode;        // ?net=…, по умолчанию 'auto'
export function connectRoom(roomId: string, mode: NetMode): Promise<HybridTransport>;
//  auto: hybrid(trystero, nostr); direct: hybrid(trystero, пустой); relay: hybrid(пустой, nostr); local: hybrid(local, пустой)
```

**Транспорт B (Nostr):**
- **Событие.**
  - `kind = NOSTR_KIND`, тег `['t', topic]`, где `topic = deriveTopic(roomId)` — PBKDF2-SHA256, 100 000 итераций, соль `'durak-p2p-v1:topic'`, 128 бит в hex (не быстрый хеш: тег публичен, по нему нельзя перебирать ID).
  - `content = toB64(encrypt(key, utf8(JSON {from, to: peerId | '*', d: base64})))`.
  - Подпись — разовым ключом сессии: `generateSecretKey` + `finalizeEvent`.
- **Подписка.** `{ kinds: [NOSTR_KIND], '#t': [topic], since: now - 10 }`.
- **Фильтрация входящих.** Пропускать: события, которые не удалось расшифровать; свои; адресованные не мне и не `'*'`; повторы по `id` события (окно последних 2000, вытеснение старейших).
- **Присутствие.**
  - `'*'`-ping каждые 3 с.
  - `join` — на первое сообщение от нового `from`.
  - `leave` — после 12 с тишины.

**Гибрид:**
- **Общий id.** `selfId` общий. Транспорт B создаётся с `selfId` транспорта A — это делает `connectRoom`.
- **Выбор пути для пира.**
  - Пир в `direct.peers()` → `direct`.
  - Иначе пир в `relay.peers()` и прошло ≥ `fallbackMs` с его первого появления, или он только что пропал из direct → `relay`.
  - Иначе `null` — отправка молча отбрасывается, повторит надёжный канал.
- **Приём.** Сообщения принимаются с обоих транспортов, дубли снимает надёжный канал.
- **События пира.** `join` — один раз, когда путь впервые стал не `null`. `leave` — когда пир пропал из обоих транспортов.

- [x] **Шаг 1: тесты (упадут).** `vi.useFakeTimers()`; direct и relay — два отдельных `MemoryNetwork`.
  - `uses direct when available`: пир есть в обоих транспортах → `pathOf === 'direct'`, отправка идёт только через direct.
  - `falls back to relay after 6s`:
    - пир есть только в relay → в 5,9 с `pathOf === null`;
    - в 6 с `pathOf === 'relay'`, сообщение доходит.
  - `switches back to direct`: direct появился позже → `pathOf === 'direct'`, `onPathChange` вызван.
  - `join once`: при появлении в обоих транспортах `onPeer('join')` срабатывает ровно один раз.
  - `nostr roundtrip`: два `createNostrTransport` на общем фейковом `RelayPool`:
    - ping → join;
    - адресное сообщение доходит только адресату;
    - событие с мусорным `content` игнорируется;
    - событие, зашифрованное ключом другой комнаты, игнорируется.
- [x] **Шаг 2:** `npx vitest run tests/net` — FAIL.
- [x] **Шаг 3:** реализовать все транспорты и `connect.ts`.
- [x] **Шаг 4:** `npx vitest run tests/net && npm run typecheck` — PASS.
- [x] **Шаг 5: ручной смоук A и B.** Временная страница `?debug=net` в `App.tsx` выводит `selfId`, список пиров и их путь. Открыть её в двух вкладках встроенного браузера:
  - без параметра пиры видят друг друга;
  - с `?net=relay` пиры видят друг друга, путь `relay`.

  Записать результат в отчёт. Если публичные реле недоступны — сказать прямо.
- [x] **Шаг 6:** коммит `feat(net): trystero, nostr relay and hybrid transports`.
