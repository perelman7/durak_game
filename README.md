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

## Публикация

Каждый push в `main` → GitHub Actions ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)) проверяет типы, гоняет тесты, собирает и выкладывает на GitHub Pages. Подробно — [docs/deploy.md](docs/deploy.md).

## Атрибуция

Лицевые стороны карт — «SVG and print ready playing cards», Adrian Kennard (RevK), https://github.com/revk/SVG-playing-cards, лицензия [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (получены через npm-пакет `@letele/playing-cards`). Подробно — [public/cards/LICENSE.txt](public/cards/LICENSE.txt). Рубашка нарисована в коде проекта.
