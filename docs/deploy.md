# Сборка и публикация на GitHub Pages

[← Концепция](game.md) · [План](plan.md)

Сайт — чисто статический (Vite + React + TS). GitHub Pages раздаёт содержимое `dist/`. Публикация автоматическая: каждый push в `main` → GitHub Actions собирает и выкладывает.

Итоговый адрес: `https://<логин>.github.io/<репозиторий>/`, ссылка на комнату — `https://<логин>.github.io/<репозиторий>/#room=<ID>`.

**Для этого проекта:** репозиторий https://github.com/perelman7/durak_game (уже связан, `main` → `origin/main`), сайт https://perelman7.github.io/durak_game/. Из §5 остаются только шаги 2–4. Исполняемая задача — [tasks/13-deploy.md](tasks/13-deploy.md).

---

## 1. Требования

| Что | Зачем |
|---|---|
| Node.js 22 LTS + npm | локальная сборка и тесты |
| git | история и push |
| Публичный репозиторий GitHub | Pages бесплатно только для публичных репо (приватный — нужен GitHub Pro) |
| `gh` CLI (необязательно) | создать репо / проверить деплой из консоли |

---

## 2. Что должно быть в проекте

### 2.1 Пути относительно подпапки
Сайт живёт не в корне домена, а в `/<репозиторий>/`. Поэтому в `vite.config.ts`:

```ts
export default defineConfig({
  base: './',          // все ассеты по относительным путям
  plugins: [react()],
});
```

- `./` выбран вместо `'/<репозиторий>/'`, чтобы переименование репо ничего не ломало.
- Маршрутизация только через `#` (`#room=<ID>`) — история-роутер (`/room/abc`) на Pages дал бы 404 при обновлении страницы.
- В коде не использовать абсолютные пути вида `/cards/ace.svg` — только импорт ассетов (`import ace from './cards/ace.svg'`) или `import.meta.env.BASE_URL`.

### 2.2 npm-скрипты (`package.json`)
| Скрипт | Команда | Используется в CI |
|---|---|---|
| `typecheck` | `tsc --noEmit` | да |
| `test` | `vitest run` | да |
| `build` | `vite build` → `dist/` | да |
| `dev` | `vite` | нет |
| `preview` | `vite preview` | нет (локальная проверка сборки) |
| `e2e` | `playwright test` | нет (локально) |

### 2.3 `.gitignore`
```
node_modules
dist
.playwright
test-results
playwright-report
```
`dist/` в git **не** коммитим — его собирает CI.

### 2.4 `package-lock.json`
Обязательно в git: CI ставит зависимости через `npm ci`, который без lock-файла падает.

---

## 3. Локальная сборка (проверка перед push)

```bash
npm ci
```
```bash
npm run typecheck && npm test && npm run build
```
```bash
npm run preview
```

`preview` поднимает собранный `dist/` на `http://localhost:4173`. Проверить: страница открывается, стили и карты грузятся, в консоли браузера нет 404 на ассеты. Если локально всё ок — на Pages тоже будет ок (благодаря `base: './'`).

---

## 4. Workflow GitHub Actions

Файл `.github/workflows/deploy.yml`:

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:        # ручной запуск из вкладки Actions

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

Если typecheck или тесты упали — деплой не произойдёт, на сайте остаётся прошлая версия.

---

## 5. Первая публикация (один раз)

1. **Репозиторий.** Создать публичный репо на GitHub и связать с папкой:
   ```bash
   git remote add origin https://github.com/<логин>/<репозиторий>.git
   ```
2. **Включить Pages.** На GitHub: *Settings → Pages → Build and deployment → Source: **GitHub Actions***. Без этого шага workflow упадёт на `deploy-pages`.
3. **Push.**
   ```bash
   git push -u origin main
   ```
4. **Проверить.** Вкладка *Actions* → workflow «Deploy to GitHub Pages» зелёный. Адрес сайта — в шаге `deploy` и в *Settings → Pages*. Первый деплой может появиться с задержкой 1–2 минуты.

Из консоли то же самое:
```bash
gh run watch
```

---

## 6. Обычный цикл

```
правки → npm run typecheck && npm test && npm run build → git commit → git push
```
Через 1–2 минуты новая версия на сайте. Если браузер показывает старую — жёсткое обновление (Cmd+Shift+R).

---

## 7. Проверка после деплоя

- [ ] Главная открывается по `https://<логин>.github.io/<репозиторий>/`.
- [ ] Открывается по HTTPS (WebRTC и Web Crypto без HTTPS не работают; Pages даёт HTTPS сам — галочка *Enforce HTTPS* в *Settings → Pages* должна стоять).
- [ ] «Создать комнату» → ссылка `…/#room=<ID>` открывается во втором браузере/на телефоне.
- [ ] Двое игроков видят друг друга в лобби (Trystero/Nostr-реле доступны из сети).
- [ ] В консоли нет 404 и ошибок CSP/mixed content.

---

## 8. Внешние зависимости в рантайме

Pages — только статика. Всё сетевое идёт через публичные сервисы, их настраивать не нужно, но от них зависит работа:

| Сервис | Роль |
|---|---|
| Публичные реле Nostr (через Trystero) | знакомство браузеров (сигналинг) и резервный канал B |
| `stun:stun.l.google.com:19302` | определение внешнего адреса для прямого WebRTC |
| TURN (Cloudflare / Metered) | **пока нет**, путь C — при необходимости |

Если игроки не находят друг друга — первым делом проверить доступность реле (в консоли браузера ошибки WebSocket).

---

## 9. Частые проблемы

| Симптом | Причина | Решение |
|---|---|---|
| Белый экран, в консоли 404 на `/assets/…` | абсолютные пути | `base: './'` в `vite.config.ts` |
| `deploy-pages` падает: *Pages not enabled* / *HttpError 404* | Pages не включён или Source = branch | *Settings → Pages → Source: GitHub Actions* |
| `npm ci` падает | нет `package-lock.json` в репо | закоммитить lock-файл |
| 404 при обновлении страницы | роутинг не через `#` | использовать только hash-ссылки |
| Pages недоступен для репо | репозиторий приватный | сделать публичным |
| Сайт не обновился | кэш браузера / деплой ещё идёт | проверить *Actions*, Cmd+Shift+R |
