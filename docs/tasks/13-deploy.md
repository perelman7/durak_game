# Задача 13: Деплой на GitHub Pages

[← План](../plan.md) · Эталон процесса — [docs/deploy.md](../deploy.md) (workflow, проверки, частые проблемы). Задача ссылается на него, а не дублирует.

**Репозиторий:** https://github.com/perelman7/durak_game (публичный, уже связан, `main` отслеживает `origin/main`).
**Адрес сайта:** https://perelman7.github.io/durak_game/

**Файлы:**
- Создать: `.github/workflows/deploy.yml`
- Изменить: `README.md` (уже есть, одна строка с GitHub — дополнить)

**Предусловие — выполнено:** Pages включён, *Source: GitHub Actions*, Enforce HTTPS включён (2026-11-29).

- [x] **Шаг 1: workflow.** Создать `.github/workflows/deploy.yml` точно по [deploy.md §4](../deploy.md#4-workflow-github-actions):
  - триггеры: `push` в `main`, `workflow_dispatch`;
  - права: `contents: read`, `pages: write`, `id-token: write`;
  - `concurrency: { group: pages, cancel-in-progress: true }`;
  - job `build`: `actions/checkout@v4` → `actions/setup-node@v4` (node 22, `cache: npm`) → `npm ci` → `npm run typecheck` → `npm test` → `npm run build` → `actions/configure-pages@v5` → `actions/upload-pages-artifact@v3` (`path: dist`);
  - job `deploy`: `needs: build`, `environment: { name: github-pages, url: ${{ steps.deployment.outputs.page_url }} }`, шаг `actions/deploy-pages@v4` с `id: deployment`. Без `environment` деплой падает.
  - e2e (Playwright) в CI не запускаются.
- [x] **Шаг 2: README.** Дополнить существующий `README.md`: как играть, ссылка на сайт, `npm run dev`, `npm test`, режимы `?net=local|relay|direct`, атрибуция карт.
- [x] **Шаг 3: локальная проверка сборки.** `npm ci && npm run typecheck && npm test && npm run build`, затем `npm run preview` (http://localhost:4173) во встроенном браузере: страница и карты грузятся, в консоли нет 404 на ассеты.
- [x] **Шаг 4: репозиторий.** Выполнено: `origin` = https://github.com/perelman7/durak_game, `git push -u origin main` прошёл.
- [x] **Шаг 5: публикация.** Коммит `ci: deploy to github pages`, затем `git push`. Если push отклонён — `git pull --no-rebase` и повторить.
- [x] **Шаг 6: проверка.** По чек-листу [deploy.md §7](../deploy.md#7-проверка-после-деплоя):
  - дождаться зелёного workflow во вкладке *Actions* (открыть https://github.com/perelman7/durak_game/actions во встроенном браузере);
  - открыть https://perelman7.github.io/durak_game/ во встроенном браузере;
  - создать комнату и войти по ссылке из второй вкладки/профиля, сыграть раунд;
  - приложить URL и скриншот к отчёту.

**Итог (2026-11-30):** сайт https://perelman7.github.io/durak_game/ работает, workflow зелёный (коммит `ce4c35d`). Первый запуск падал на нестабильных тестах комнаты: на Linux WebCrypto отвечал позже, чем `settle()` в `tests/room/harness.ts` успевал дождаться. Теперь `settle()` явно ждёт незавершённые операции `crypto.subtle`. Ручная проверка: комната на 2 игрока, гость из отдельного браузера подключился напрямую (WebRTC), раунд «ход → беру → пусть берёт → добор» прошёл. Замечания: 404 на `/favicon.ico` (нет иконки), реле `relay.damus.io` и `relay.primal.net` недоступны (502/503) — остальные реле работают.
