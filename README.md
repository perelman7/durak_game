# durak_game

Браузерная игра «Дурак» для друзей по ссылке — без собственного сервера (P2P через WebRTC, сигналинг через публичные реле Nostr).

**Играть:** https://perelman7.github.io/durak_game/

## Как играть

1. Открыть сайт → «Создать комнату» → выбрать колоду (36/52), число игроков (2/4/6), подкидной или переводной → ввести имя.
2. В лобби нажать «Скопировать ссылку» (`…/#room=<ID>`) и отправить друзьям.
3. Друзья открывают ссылку и вводят имя — все видят друг друга в лобби.
4. Ведущий (создатель) нажимает «Начать». Карты разыгрываются перетаскиванием на стол.

Правила и концепция — [docs/game.md](docs/game.md).

## Разработка

Нужен Node.js 22+.

```bash
npm ci
```
```bash
npm run dev        # dev-сервер Vite, http://localhost:5173
```
```bash
npm test           # юнит-тесты (vitest)
```
```bash
npm run typecheck && npm run build && npm run preview   # проверка сборки, http://localhost:4173
```
```bash
npm run e2e        # e2e-тесты Playwright (только локально)
```

### Сетевые режимы `?net=…`

Параметр в адресе перед `#room=…`, например `http://localhost:5173/?net=local#room=abc`.

| Режим | Что делает |
|---|---|
| *(нет)* / `auto` | прямой WebRTC (Trystero), при сбое — резерв через реле Nostr |
| `direct` | только прямой WebRTC |
| `relay` | только через реле Nostr |
| `local` | несколько вкладок одного браузера без сети (BroadcastChannel) — для отладки |

`?debug=net` — страница диагностики сети: пиры, путь (`direct`/`relay`), тип пары ICE-кандидатов (`host`/`srflx`/`relay` — последний значит, что сработал TURN), состояние каждого реле пути B и секунды с последнего эха.

Вне `?net=local` личность игрока хранится в `localStorage`, поэтому две вкладки одного браузера — один и тот же игрок. Полную партию по настоящей сети гоняет e2e (второй игрок — в отдельном контексте браузера):

```bash
E2E_NET=auto npm run e2e -- -g "two players full flow"
```

### TURN

Прямой WebRTC при симметричном NAT или срезанном UDP без TURN не поднимается (тогда игра идёт через реле Nostr). TURN включается переменными сборки — все три обязательны, иначе используются только STUN:

| Переменная | Пример |
|---|---|
| `VITE_TURN_URLS` | `turns:turn.example.com:443?transport=tcp,turn:turn.example.com:443?transport=tcp,turn:turn.example.com:3478` |
| `VITE_TURN_USERNAME` | логин |
| `VITE_TURN_CREDENTIAL` | пароль |

Наш TURN — приложение в Metered (бесплатный тариф): [кабинет](https://dashboard.metered.ca/turnserver/app/6b0d5ed7e69d2d157f161f7c). Там расход трафика, лимит и учётные данные — смотреть, если прямой путь перестал подниматься или нужно сменить пароль.

Локально — файл `.env.local` (образец в [.env.example](.env.example)); для публикации — секреты репозитория GitHub с теми же именами (их читает [deploy.yml](.github/workflows/deploy.yml)). Первым ставьте `turns:…:443` — TLS на 443 похож на обычный HTTPS и лучше проходит DPI.

**Компромисс:** логин и пароль TURN попадают в статический бандл и видны любому, кто откроет сайт. Для игры с друзьями это приемлемо: худшее — кто-то израсходует лимит бесплатного TURN. Если лимит начнут выбирать — сменить пароль в кабинете TURN и в секретах.

Списки реле Nostr (сигналинг и путь B) — в [src/net/relays.ts](src/net/relays.ts), с датой и результатом проверки доступности из России.

## Публикация

Каждый push в `main` → GitHub Actions ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)) проверяет типы, гоняет тесты, собирает и выкладывает на GitHub Pages. Подробно — [docs/deploy.md](docs/deploy.md).

## Атрибуция

Лицевые стороны карт — «SVG and print ready playing cards», Adrian Kennard (RevK), https://github.com/revk/SVG-playing-cards, лицензия [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (получены через npm-пакет `@letele/playing-cards`). Подробно — [public/cards/LICENSE.txt](public/cards/LICENSE.txt). Рубашка нарисована в коде проекта.
