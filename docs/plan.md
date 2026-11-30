# Дурак P2P — план реализации

> **Для агента-исполнителя:** выполнять задачи по порядку через superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans. Шаги — чекбоксы `- [ ]`. Каждая задача — отдельный файл в [tasks/](tasks/).

**Цель:** статический сайт, на котором друзья играют в «Дурака» по ссылке. Браузеры соединяются P2P, своего сервера нет.

**Архитектура:**
- Чистый модуль правил `src/game` — без сети и UI, покрыт тестами.
- Сеть `src/net` устроена слоями: транспорты A (Trystero/WebRTC) и B (реле Nostr) → гибрид, который выбирает путь для каждой пары игроков → надёжный канал (ack, повторы, heartbeat).
- `src/room`: ведущий (создатель комнаты) хранит состояние, проверяет действия и рассылает каждому его представление; клиент шлёт действия.
- React-UI `src/ui` подписан на клиента, анимации на Motion.

**Стек:** TypeScript 5, Vite 6, React 19, Motion 12, Trystero (стратегия nostr), nostr-tools 2, Web Crypto, Vitest 3, Playwright (e2e).

**Спецификация:** [docs/game.md](game.md). Исполнитель читает её вместе с планом.

## Общие ограничения

- Своего сервера и платной инфраструктуры нет. Только GitHub Pages, публичные реле Nostr и публичный STUN `stun:stun.l.google.com:19302`.
- ID комнаты передаётся только в hash: `…/#room=<ID>`. Ключ AES-GCM выводится из ID.
- Vite `base: './'` — сайт должен работать из подпапки GitHub Pages.
- Колода 36 (6–A) или 52 (2–A). Максимум игроков 2/4/6, минимум 2. Режим: подкидной или переводной.
- Лимит карт атаки за раунд: не больше, чем карт у защищающегося на начало раунда. В первом раунде партии не больше 5.
- Подкидывают все, кроме защищающегося, без очереди и пачкой.
- Первая партия, а также партия после ничьей: ходит игрок с младшим козырем, козырь показывается крупно около 2 с. Иначе ходят на дурака.
- Корона и ореол у того, от кого игра ждёт действия.
- Время хода не ограничено. Чата, таймера и домашних правил нет.
- Тексты интерфейса на русском.
- Файлы вне рабочей директории не трогать. Браузеры Playwright ставить в `./.playwright` через `PLAYWRIGHT_BROWSERS_PATH`.
- Никаких `localStorage` для критичного состояния, кроме того, что указано в задачах: токен игрока, имя, снимок ведущего.

## Зона особого внимания при ревью

Пять случаев, которые спецификация подразумевает, но легко упустить. Тест на каждый добавлен в задачу-владельца:

1. **Одновременное подкидывание двух игроков сверх лимита.** Первое по порядку принимается, второе отклоняется, карты остаются в руке ([задача 04](tasks/04-engine-round.md), тест `concurrent attacks over limit`).
2. **Колода кончилась посреди добора.** Добор идёт в правильном порядке до последней карты, включая открытый козырь. Число карт в игре всегда равно размеру колоды ([задача 05](tasks/05-engine-transfer-view.md), симуляционный тест).
3. **Игрок перезагрузил вкладку или ведущий перезагрузил вкладку посреди партии.** Игрок возвращается на своё место с теми же картами ([задача 08](tasks/08-host-client.md), тесты `client reconnect` и `host restores snapshot`).
4. **Потерянные и задублированные сообщения.** Действие применяется ровно один раз ([задача 07](tasks/07-reliable-channel.md), тест `lossy duplicate transport`).
5. **У защищающегося 0 карт после отбоя или игрок вышел посреди раунда.** Раунд закрывается, ход переходит к следующему активному игроку, партия не зависает ([задача 04](tasks/04-engine-round.md), тест `defender runs out of cards`).

---

## Структура файлов

```
index.html, package.json, vite.config.ts, tsconfig.json, playwright.config.ts
.github/workflows/deploy.yml
public/cards/            SVG лиц карт + LICENSE.txt
src/
  game/                  чистые правила (без DOM и сети)
    cards.ts             Card, Suit, Rank, makeDeck, beats, cardId
    rng.ts               сидовый ГПСЧ и shuffle
    types.ts             GameConfig, GameState, Action, PlayerView
    setup.ts             createGame — раздача и первый ход
    round.ts             applyAction — действия раунда, закрытие, добор
    end.ts               выход игроков, конец партии
    legal.ts             legalActionsFromView, legalActions
    view.ts              viewFor, crownHolder
  net/
    crypto.ts            deriveKey, encrypt, decrypt
    roomId.ts            newRoomId, parseHash, normalizeRoomId
    transport.ts         интерфейс Transport, MemoryNetwork (для тестов)
    reliable.ts          ReliableChannel
    trysteroTransport.ts транспорт A
    nostrTransport.ts    транспорт B
    hybridTransport.ts   выбор пути для каждой пары
    localTransport.ts    BroadcastChannel, только для e2e/отладки
  room/
    protocol.ts          типы сообщений
    fairness.ts          commit-reveal
    host.ts              HostController
    client.ts            ClientController
    storage.ts           localStorage-обёртки
    session.ts           RoomSession — интерфейс для UI
  ui/                    React: экраны, стол, карты, анимации
tests/                   зеркалит src/
e2e/                     Playwright
```

## Задачи

| № | Задача | Результат |
|---|---|---|
| 01 | [Каркас проекта](tasks/01-scaffold.md) | Vite+React+TS, Vitest, git, сборка проходит |
| 02 | [Карты и тасование](tasks/02-cards-rng.md) | колода, «бьёт», детерминированное тасование |
| 03 | [Начало партии](tasks/03-engine-setup.md) | раздача, козырь, первый ход |
| 04 | [Раунд и конец партии](tasks/04-engine-round.md) | подкидывание, защита, беру, бито, добор, дурак/ничья |
| 05 | [Перевод, ходы, представление](tasks/05-engine-transfer-view.md) | переводной, список ходов, корона, view, симуляция |
| 06 | [Крипто, ID комнаты, честное тасование](tasks/06-crypto-fairness.md) | ключ из ID, AES-GCM, commit-reveal |
| 07 | [Надёжный канал](tasks/07-reliable-channel.md) | ack, повторы, дедуп, heartbeat |
| 08 | [Ведущий и клиент](tasks/08-host-client.md) | лобби, партия по сети, переподключение |
| 09 | [Транспорты A+B](tasks/09-transports.md) | Trystero, реле Nostr, гибрид, локальный |
| 10 | [Экраны](tasks/10-ui-screens.md) | главная, настройки, имя, лобби |
| 11 | [Стол и анимации](tasks/11-ui-table.md) | карты, стол, корона, козырь, анимации |
| 12 | [E2E и проверка в реальной сети](tasks/12-e2e.md) | Playwright, ручная проверка двух браузеров |
| 13 | [Деплой на GitHub Pages](tasks/13-deploy.md) | публичная ссылка |
| 14 | [Связь из России и на слабом интернете](tasks/14-network-russia.md) | TURN, свои реле, переподключение, мягкие таймауты |

Зависимости: 02→03→04→05. 06 и 07 независимы от правил. 08 зависит от 05, 06, 07. 09 зависит от 07. 10 и 11 зависят от 08. 12 зависит от 09 и 11. 13 идёт последней. 14 — после 13 (доработка 07 и 09).

## Внешние операции, входящие в план

Утверждение плана разрешает выполнять их без повторного вопроса:

- `npm install` зависимостей проекта в `./node_modules`.
- Скачивание браузеров Playwright в `./.playwright`.
- Скачивание набора SVG-карт со свободной лицензией в `public/cards` ([задача 11](tasks/11-ui-table.md)).
- Подключение к публичным реле Nostr и STUN во время ручной проверки.
- `git push` в https://github.com/perelman7/durak_game ([задача 13](tasks/13-deploy.md)). Репозиторий уже создан и связан, push идёт через git-учётку пользователя.

**Pages включён** (*Settings → Pages → Source: GitHub Actions*, Enforce HTTPS включён) — сделано пользователем 2026-11-29.

Процесс сборки и публикации — [docs/deploy.md](deploy.md).
