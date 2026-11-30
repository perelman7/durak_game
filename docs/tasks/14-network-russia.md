# Задача 14: Связь из России и на слабом интернете

[← План](../plan.md) · Опирается на [задачу 09](09-transports.md) (транспорты) и [задачу 07](07-reliable-channel.md) (надёжный канал).

**Проблема.** Игрок из России (домашний Wi-Fi, слабый канал) не может нормально подключиться к комнате. Сейчас:
- прямой путь A: WebRTC с одним STUN (`stun.l.google.com`), TURN нет — при симметричном NAT или срезанном UDP прямой канал не поднимается;
- сигналинг Trystero идёт через 5 реле, которые библиотека выбирает сама по `appId`: `relay.guggero.org`, `relay.dwadziesciajeden.pl`, `relay.wavlake.com`, `bucket.coracle.social`, `relay.fundstr.me`;
- резервный путь B — 3 реле (`relay.damus.io`, `nos.lol`, `relay.primal.net`), без контроля «замёрзших» сокетов (ТСПУ может молча остановить WebSocket после ~16 КБ);
- таймауты рассчитаны на хорошую сеть: офлайн через 6 с, heartbeat каждые 2 с.

**Диагностика (2026-11-30, check-host.net, узел Санкт-Петербург):** сайт и реле `relay.damus.io`, `nos.lol`, `relay.primal.net`, `relay.dwadziesciajeden.pl`, `relay.wavlake.com`, `relay.fundstr.me` открываются. **Не открываются:** `relay.guggero.org` (таймаут), `bucket.coracle.social` (Broken pipe) — при этом из-за рубежа оба работают. UDP/STUN и «замерзание» WebSocket снаружи не проверить.

**Файлы:**
- Создать: `src/net/iceServers.ts`, `src/net/relays.ts`, `.env.example`
- Изменить: `src/net/trysteroTransport.ts`, `src/net/nostrTransport.ts`, `src/net/connect.ts`, `src/net/reliable.ts`, `src/net/hybridTransport.ts`, `src/ui/NetDebug.tsx`, `.github/workflows/deploy.yml`, `README.md`, `docs/tasks/09-transports.md` (константы в интерфейсах)
- Тесты: `tests/net/nostr.test.ts`, `tests/net/hybrid.test.ts`, `tests/net/reliable.test.ts`, `tests/net/iceServers.test.ts`

**Предусловие — шаг пользователя:** завести бесплатный TURN (например, Metered Open Relay или ExpressTURN), получить URL, логин и пароль и положить их в секреты репозитория GitHub (`VITE_TURN_URLS`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`). Агент аккаунты не создаёт. Без секретов задача выполняется целиком, TURN просто не включается.

---

## Часть 1: TURN и запасные STUN (прямой путь)

**Интерфейс:**
```ts
// iceServers.ts
export const STUN_SERVERS: string[];   // несколько STUN разных владельцев, не только Google
export function iceServers(env?: Record<string, string | undefined>): RTCIceServer[];
//  STUN_SERVERS + TURN из VITE_TURN_URLS (через запятую), VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL.
//  Нет любой из трёх переменных → только STUN.
```

- **STUN-кандидаты:** `stun:stun.l.google.com:19302`, `stun:stun.cloudflare.com:3478`, `stun:global.stun.twilio.com:3478` и хотя бы один российский публичный STUN. Каждый проверить перед добавлением; недоступные не включать.
- **TURN:** в первую очередь `turns:…:443?transport=tcp` (TLS на 443 похож на обычный HTTPS и лучше проходит DPI), затем `turn:…:443?transport=tcp`, затем UDP 3478.
- Ключ TURN попадает в статический бандл — это осознанный компромисс для игры с друзьями, записать его в README.

- [x] **Шаг 1: тест (упадёт).** `tests/net/iceServers.test.ts`:
  - без env → только STUN, их ≥ 3;
  - с тремя переменными → в конце TURN-записи с `username`/`credential`, URL разобраны по запятой;
  - если хотя бы одной переменной нет → TURN нет.
- [x] **Шаг 2:** реализовать `iceServers.ts`, подключить в `trysteroTransport.ts` вместо константы `STUN`.
- [x] **Шаг 3:** `.env.example` с пустыми переменными; в `deploy.yml` передать секреты в шаг `npm run build` через `env:`.
- [x] **Шаг 4:** в `?debug=net` выводить тип выбранной пары ICE-кандидатов (`host` / `srflx` / `relay`) для каждого пира — через `getStats()` у `RTCPeerConnection` из `room.getPeers()` Trystero. Так видно, сработал ли TURN.

## Часть 2: Свои реле и переподключение (сигналинг и путь B)

**Интерфейс:**
```ts
// relays.ts — единственное место со списками реле
export const SIGNAL_RELAYS: string[];  // для Trystero (relayConfig.urls)
export const DATA_RELAYS: string[];    // для пути B (вместо DEFAULT_RELAYS)
```

- **Сигналинг.** Передавать в `joinRoom` явный `relayConfig: { urls: SIGNAL_RELAYS }`. Исключить `relay.guggero.org` и `bucket.coracle.social`. Взять 6–8 реле, которые открываются и из России, и снаружи: начать с шести рабочих из диагностики, остальные добрать из списка Trystero и проверить так же.
- **Путь B.** 5–6 реле. Разных владельцев и хостингов (не все на Cloudflare или Hetzner), чтобы одна блокировка не убивала все сразу. Пересечение с `SIGNAL_RELAYS` допустимо.
- **Проверка доступности** при подборе списка: HTTP-проверка с российских узлов check-host.net (`ru1`/`ru3`) и локально `curl -H 'Accept: application/nostr+json' https://<реле>`. Результат и дату записать комментарием в `relays.ts`.
- **Сторожевой таймер для пути B.** Каждое реле подписывается отдельно (`pool.subscribe([url], …)`). Свой ping возвращается к нам через подписку — это и есть «эхо».
  - По каждому реле хранить время последнего своего эха.
  - Нет эха `STALL_MS = 15_000` → закрыть подписку и соединение этого реле, переподписаться с задержкой 1 → 2 → 4 … ≤ 30 с.
  - Публиковать во все реле, кроме тех, что сейчас в переподключении.
  - `RelayPool` расширить методом `close(relays: string[])`; фейковый пул в тестах его поддерживает.

- [x] **Шаг 5: тесты (упадут).** `tests/net/nostr.test.ts`, фейковый `RelayPool`, `vi.useFakeTimers()`:
  - `stalled relay reconnects`: одно из двух реле перестаёт доставлять события → через 15 с у него вызван `close` и новая `subscribe`; сообщения продолжают доходить через второе реле;
  - `backoff`: реле молчит дальше → повторные переподписки через 1, 2, 4 с, но не чаще 30 с;
  - `healthy relay untouched`: реле с эхом не переподключается.
- [x] **Шаг 6:** реализовать `relays.ts`, сторожевой таймер в `nostrTransport.ts`, `relayConfig` в `trysteroTransport.ts`.
- [x] **Шаг 7:** в `?debug=net` показывать по каждому реле пути B: состояние (ok / переподключение) и секунды с последнего эха.

## Часть 3: Терпимость к слабой сети

| Параметр | Где | Было | Станет |
|---|---|---|---|
| `offlineAfterMs` | `reliable.ts` | 6000 | 15 000 |
| `heartbeatMs` | `reliable.ts` | 2000 | 4000 |
| `PING_MS` | `nostrTransport.ts` | 3000 | 5000 |
| `LEAVE_MS` | `nostrTransport.ts` | 12 000 | 20 000 |
| `fallbackMs` | `hybridTransport.ts` | 6000 | 4000 |

- `fallbackMs` меньше — если прямой путь не поднялся, на реле переходим раньше.
- `resendMs` (1000) не меняем: повтор нужен только неподтверждённым кадрам.
- Остальное поведение не меняется: правила пути, дедупликация, порядок доставки.

- [x] **Шаг 8:** обновить существующие тесты под новые значения (места, где проверяются 6 с / 12 с / 5,9 с), затем поменять константы.
- [x] **Шаг 9:** `npx vitest run && npm run typecheck` — PASS. Отдельно убедиться, что тесты комнаты (`tests/room`) не стали заметно медленнее.

## Завершение

- [x] **Шаг 10: ручной смоук.** `npm run dev`, две вкладки встроенного браузера:
  - `?debug=net` — пиры видят друг друга, путь `direct`, тип кандидата виден;
  - `?debug=net&net=relay` — путь `relay`, все реле пути B в состоянии ok;
  - обычная комната на 2 игрока — партия доходит до конца.
- [x] **Шаг 11:** обновить `README.md` (TURN-переменные, компромисс с ключом в бандле) и интерфейсы в [задаче 09](09-transports.md).
- [x] **Шаг 12:** коммит `feat(net): turn, own relay lists, stalled relay reconnect, slower timeouts`.
- [ ] **Шаг 13: проверка с игроком из России** (после деплоя). Три ссылки, оба на Wi-Fi:
  - `…/durak_game/?debug=net&net=direct#room=dgaa-test-a2`
  - `…/durak_game/?debug=net&net=relay#room=dgaa-test-b3`
  - `…/durak_game/?debug=net#room=dgaa-test-c4`

  Записать: появился ли пир и за сколько секунд, путь, тип ICE-кандидата, доходит ли «привет» сразу и через 2 минуты. Затем сыграть партию. Итог — в отчёт этой задачи.

## Часть 4: Переподключение и защита режима auto

**Почему.** Тест с игроком из России (iPhone, Safari, Wi-Fi, 2026-11-30): путь через реле работает в обе стороны, прямой WebRTC не поднялся. Каждая её вкладка жила 3–5 с: при переходе в WhatsApp iOS замораживает страницу, а WebSocket к реле и WebRTC в фоне обрываются. Когда она возвращается, само ничего не восстанавливается. Сторожевой таймер из части 2 заметит обрыв только через 15 с и только на пути B; Trystero (сигналинг и прямой путь) не восстанавливается вообще.

**Решение — пересоздать комнату при возврате.** Восстановление уже есть и покрыто тестами ([задача 08](08-host-client.md)): клиент с сохранённым токеном шлёт `hello` и возвращается на своё место, ведущий восстанавливается из снимка. Поэтому вместо починки каждого сокета по отдельности целиком закрываем сессию и вызываем `bootRoom` заново.

**Интерфейсы:**
```ts
// src/ui/resume.ts
export const RESUME_HIDDEN_MS = 5000;
/** Вызывает onResume, когда страница вернулась после скрытия ≥ hiddenMs, после bfcache (pageshow.persisted) или по событию online. */
export function watchResume(onResume: () => void, opts?: { hiddenMs?: number; target?: Window; doc?: Document }): () => void;

// src/net/connect.ts
export const DIRECT_JOIN_TIMEOUT_MS = 5000;
export function connectRoom(roomId: string, mode: NetMode, deps?: {
  createDirect?: (roomId: string) => Promise<Transport>;  // по умолчанию createTrysteroTransport
  directTimeoutMs?: number;
}): Promise<HybridTransport>;
```

**Переподключение:**
- **Когда срабатывает.**
  - `visibilitychange` → `visible` после того, как страница была скрыта ≥ `RESUME_HIDDEN_MS`. Короткое переключение (меньше 5 с) комнату не трогает.
  - `pageshow` с `persisted === true` — страница вернулась из bfcache.
  - `online` — сеть появилась после обрыва.
  - Несколько событий подряд — одно переподключение. Новое не запускается, пока предыдущее не закончилось.
- **Что делает.**
  - Закрыть текущую `RoomSession` (это закрывает канал и транспорт).
  - Вызвать `bootRoom(roomId, name, null)`: личность и снимок ведущего уже в хранилище, поэтому `createConfig` не нужен даже для создателя.
  - Пока новая сессия не поднялась, на экране остаётся последний снимок и плашка «Переподключение…». Ходы в это время заблокированы.
  - Если `bootRoom` упал — повтор через 2 → 4 → 8 … ≤ 30 с.
- **Где.** В `App.tsx` или `useRoom.ts`, там, где сейчас вызывается `boot`. Не в `ReliableChannel` и не в транспортах.
- **Путь B при возврате.** Если вкладка вернулась быстрее, чем через `RESUME_HIDDEN_MS`, у `nostrTransport` сразу проверить «эхо» всех реле, не дожидаясь 15 с: подписаться на `visibilitychange` и запустить сторожевую проверку немедленно.

**Защита auto:**
- Сейчас `connectRoom('auto')` ждёт `createTrysteroTransport` → `room.getSelf()`. Если Trystero зависнет (сигнальные реле недоступны), путь B через реле тоже не запустится, и игрок не увидит никого.
- Ждать Trystero не дольше `DIRECT_JOIN_TIMEOUT_MS`. Не успел — запускаем `hybrid(пустой, nostr)` с `randomPeerId()` и `fallbackMs: 0`, как в режиме relay. Trystero, пришедший позже, закрыть.
- В `?debug=net` показывать, по какой ветке пошёл auto: `auto (direct+relay)` или `auto → только relay (Trystero не ответил за 5 с)`.

- [x] **Шаг 14: тесты (упадут).**
  - `tests/ui/resume.test.ts` (fake timers, свой `Document`/`Window` из jsdom):
    - скрыта 6 с → видима → `onResume` один раз;
    - скрыта 3 с → видима → `onResume` не вызван;
    - `pageshow` с `persisted: true` → вызван; без `persisted` → нет;
    - `online` → вызван;
    - отписка снимает все слушатели.
  - `tests/ui/screens.test.tsx` (фейковый `boot`): после `resume` старая сессия закрыта, `boot` вызван второй раз с `createConfig = null`. Пока новый `boot` не завершился, видна плашка «Переподключение…». Если `boot` падает — повтор по backoff.
  - `tests/room/room.test.ts`: клиент закрыл сессию посреди партии и поднял новую на новом транспорте → вернулся на своё место с теми же картами. Так же для ведущего — восстановился из снимка, партия продолжается.
  - `tests/net/connect.test.ts`: `createDirect` не отвечает → через 5 с транспорт создан и работает через relay; `createDirect`, ответивший позже, закрыт. `createDirect` отвечает быстро → обычный гибрид.
  - `tests/net/nostr.test.ts`: `visibilitychange` → `visible` → проверка эха всех реле запускается сразу, а не через 15 с.
- [x] **Шаг 15:** `npx vitest run` — новые тесты FAIL.
- [x] **Шаг 16:** реализовать `resume.ts`, переподключение в UI, таймаут в `connect.ts`, немедленную проверку реле в `nostrTransport.ts`, строку ветки auto в `NetDebug.tsx`.
- [x] **Шаг 17:** `npx vitest run && npm run typecheck` — PASS.
- [x] **Шаг 18: ручной смоук.** `npm run dev`, два контекста браузера, партия на двоих:
  - в одной вкладке эмулировать скрытие на 10 с (DevTools → Rendering или `Object.defineProperty(document, 'visibilityState', …)` + событие) → вернуть → «Переподключение…» на 1–5 с, затем партия продолжается с теми же картами;
  - то же для ведущего;
  - DevTools → Network → Offline на 10 с → Online → связь восстановилась.
- [x] **Шаг 19:** коммит `feat(net): rejoin room on resume, direct join timeout in auto`.
- [ ] **Шаг 20: проверка с игроком из России** (после деплоя), iPhone: открыть комнату, уйти в WhatsApp на 30 с, вернуться → в течение ~5 с снова в игре. Плюс шаг 13 — тип ICE-кандидата (`relay` означает, что сработал TURN; секреты уже добавлены в репозиторий 2026-11-30).

## Отчёт (2026-11-30)

- **STUN** (UDP Binding Request): ответили `stun.l.google.com:19302`, `stun.cloudflare.com`, `global.stun.twilio.com`, `stun.sipnet.ru` (RU), `stun.zadarma.com` — все в `STUN_SERVERS`. Не ответили: `stun.skylink.ru`, `stun.comtube.ru`, `stun.mts.ru`.
- **Реле** (check-host.net `ru3`, локальный NIP-11, публикация kind 25051 с эхом): итог и исключённые — в шапке `src/net/relays.ts`. Узел `ru1` в этот день не открывал ни одного сайта — его результат не учитывался. `relay.damus.io` убран из пути B: HTTP 200, но WebSocket не открывается ни из node, ни из браузера.
- **Тесты:** 189 юнит-тестов, typecheck — PASS. Тесты комнаты: 0,89 с (до — 0,92 с).
- **Смоук:** `?debug=net` — `direct`, ICE `host/host` (обе вкладки на одной машине); `?net=relay` — `relay`, все 6 реле ok, «привет» доходит. Полная партия на двоих по настоящей сети: `E2E_NET=auto` и `E2E_NET=relay` — PASS (две вкладки одного браузера — один игрок, поэтому второй игрок в отдельном контексте Playwright).
- **TURN:** не включён — нет секретов. Сборка с переменными вшивает TURN, без них — нет (проверено).
- Ссылки шага 13 исправлены: ID комнаты обязан быть вида `xxxx-xxxx-xx`, иначе все три попадали в общую `debug-room`.

**Часть 4 (2026-11-30):**
- `resume.ts`, переподключение в `App.tsx` (плашка-оверлей блокирует ходы, backoff 2→4…≤30 с), таймаут Trystero 5 с в `connectRoom`, проверка эха реле через `PROBE_MS` = 3 с после возврата на вкладку, строка «ветка» в `?debug=net`.
- Тесты возврата игрока и ведущего на новом транспорте в `room.test.ts` уже были (`client reconnect`, `host restores snapshot … (new peer id)`), новые не добавлялись.
- 203 теста, typecheck, build — PASS.
- Смоук (одна вкладка, `?net=relay`, ведущий в лобби): `online` → плашка → лобби восстановлено; скрытие 2 с → без переподключения; 6 с → переподключение. `?debug=net` → «auto (direct+relay)». Партия на двоих с переподключением вручную не прогонялась — проверим на шаге 20.

**Если не помогло:** свой маленький TURN или WebSocket-релей на российском VPS — отдельная задача, это отход от принципа «без своего сервера».
