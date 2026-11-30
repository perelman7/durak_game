# Задача 07: Надёжный канал

[← План](../plan.md)

**Файлы:**
- Создать: `src/net/transport.ts`, `src/net/reliable.ts`
- Тест: `tests/net/reliable.test.ts`

**Интерфейсы (Даёт):**
```ts
// transport.ts
export type PeerId = string;
export interface Transport {
  readonly selfId: PeerId;
  send(to: PeerId, data: Uint8Array): void;      // best effort, может терять
  onMessage(cb: (from: PeerId, data: Uint8Array) => void): () => void;
  onPeer(cb: (peer: PeerId, event: 'join' | 'leave') => void): () => void;
  peers(): PeerId[];
  close(): void;
}
export interface LinkOptions { drop?: number; duplicate?: number; delayMs?: number; reorder?: boolean; down?: boolean }
export class MemoryNetwork {                       // для тестов, без таймеров, если delayMs не задан
  createTransport(id: PeerId): Transport;          // join видят все остальные
  setLink(a: PeerId, b: PeerId, opts: LinkOptions): void; // в обе стороны
  random: () => number;                            // подменяемый ГПСЧ для drop/duplicate
}
// reliable.ts
export interface ReliableOptions { resendMs?: number /*1000*/; heartbeatMs?: number /*4000*/; offlineAfterMs?: number /*15000*/ } // задача 14
export class ReliableChannel {
  constructor(transport: Transport, opts?: ReliableOptions);
  readonly selfId: PeerId;
  send(to: PeerId, msg: unknown): void;            // JSON-сериализуемое; доставка ровно один раз, по порядку
  broadcast(msg: unknown): void;                   // каждому из transport.peers()
  onMessage(cb: (from: PeerId, msg: unknown) => void): () => void;
  onStatus(cb: (peer: PeerId, online: boolean) => void): () => void;
  isOnline(peer: PeerId): boolean;
  knownPeers(): PeerId[];
  close(): void;
}
```

**Протокол кадров** (JSON → utf8):
- `{k:'d', e, r?, s, m}` — данные. `e` — epoch: случайная строка на экземпляр канала. `s` — номер от 1 для каждого получателя.
- `{k:'a', e, r, s}` — подтверждение (ack) кумулятивно до `s`.
- `{k:'h', e}` — heartbeat.
- Во всех кадрах `e` — epoch отправителя кадра. `r` — epoch получателя, каким его знает отправитель (в `d` нет, пока не знает). Кадр с чужим `r` адресован прошлому экземпляру и отбрасывается (на `d` в ответ шлётся heartbeat).

**Как работает канал:**
- Получатель держит на каждого отправителя пару `(epoch, delivered)`. Новый epoch — значит отправитель перезапустился: сбросить счётчик и начать с 1. Старый epoch запоминается, его запоздавшие кадры игнорируются.
- Узнав новый epoch пира, отправитель перенумеровывает свои неподтверждённые кадры с 1 и шлёт их заново.
- Кадры не по порядку буферизуются. Дубли отбрасываются, но ack на них всё равно шлётся.
- Неподтверждённые кадры переотправляются каждые `resendMs`.
- Если ack нет, а пир переподключился (`join`), — отправить сразу.
- Статус `online` ставится на любом входящем кадре. `offline` — если тишина дольше `offlineAfterMs`. Heartbeat шлётся каждые `heartbeatMs`.

- [x] **Шаг 1: тесты (упадут).** Использовать `vi.useFakeTimers()`.
  - `delivers in order`: 100 сообщений a→b доходят по порядку.
  - `lossy duplicate transport` (Зона внимания #4): `drop: 0.3, duplicate: 0.3, reorder: true`. 200 сообщений доходят ровно один раз и по порядку за ≤ 60 с фейкового времени.
  - `link down then up`: сообщение отправлено, пока `down: true`. После `down: false` оно доставлено.
  - `peer restart`: b закрыт, создан новый канал с тем же id. Сообщения a к b после рестарта доставляются, старые дубли не всплывают.
  - `status`: после `down` и 6 с → `onStatus(b, false)`. После восстановления → `true`.
- [x] **Шаг 2:** `npx vitest run tests/net/reliable.test.ts` — FAIL.
- [x] **Шаг 3:** реализовать `MemoryNetwork` и `ReliableChannel`.
- [x] **Шаг 4:** тот же запуск — PASS.
- [x] **Шаг 5:** коммит `feat(net): reliable channel over lossy transport`.
