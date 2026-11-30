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

## Отчёт (2026-11-30)

- **STUN** (UDP Binding Request): ответили `stun.l.google.com:19302`, `stun.cloudflare.com`, `global.stun.twilio.com`, `stun.sipnet.ru` (RU), `stun.zadarma.com` — все в `STUN_SERVERS`. Не ответили: `stun.skylink.ru`, `stun.comtube.ru`, `stun.mts.ru`.
- **Реле** (check-host.net `ru3`, локальный NIP-11, публикация kind 25051 с эхом): итог и исключённые — в шапке `src/net/relays.ts`. Узел `ru1` в этот день не открывал ни одного сайта — его результат не учитывался. `relay.damus.io` убран из пути B: HTTP 200, но WebSocket не открывается ни из node, ни из браузера.
- **Тесты:** 189 юнит-тестов, typecheck — PASS. Тесты комнаты: 0,89 с (до — 0,92 с).
- **Смоук:** `?debug=net` — `direct`, ICE `host/host` (обе вкладки на одной машине); `?net=relay` — `relay`, все 6 реле ok, «привет» доходит. Полная партия на двоих по настоящей сети: `E2E_NET=auto` и `E2E_NET=relay` — PASS (две вкладки одного браузера — один игрок, поэтому второй игрок в отдельном контексте Playwright).
- **TURN:** не включён — нет секретов. Сборка с переменными вшивает TURN, без них — нет (проверено).
- Ссылки шага 13 исправлены: ID комнаты обязан быть вида `xxxx-xxxx-xx`, иначе все три попадали в общую `debug-room`.

**Если не помогло:** свой маленький TURN или WebSocket-релей на российском VPS — отдельная задача, это отход от принципа «без своего сервера».
