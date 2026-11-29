# Задача 13: Деплой на GitHub Pages

[← План](../plan.md) · Эталон процесса — [docs/deploy.md](../deploy.md) (workflow, проверки, частые проблемы). Задача ссылается на него, а не дублирует.

**Репозиторий:** https://github.com/perelman7/durak_game (публичный, уже связан, `main` отслеживает `origin/main`).
**Адрес сайта:** https://perelman7.github.io/durak_game/

**Файлы:**
- Создать: `.github/workflows/deploy.yml`
- Изменить: `README.md` (уже есть, одна строка с GitHub — дополнить)

**Предусловие (действие пользователя, один раз):** на GitHub в *Settings → Pages → Build and deployment → Source* выбрать **GitHub Actions**. `gh` не установлен, поэтому агент это не делает — если не включено к шагу 4, попросить пользователя одним сообщением. Можно включить заранее.

- [ ] **Шаг 1: workflow.** Создать `.github/workflows/deploy.yml` точно по [deploy.md §4](../deploy.md#4-workflow-github-actions):
  - триггеры: `push` в `main`, `workflow_dispatch`;
  - права: `contents: read`, `pages: write`, `id-token: write`;
  - `concurrency: { group: pages, cancel-in-progress: true }`;
  - job `build`: `actions/checkout@v4` → `actions/setup-node@v4` (node 22, `cache: npm`) → `npm ci` → `npm run typecheck` → `npm test` → `npm run build` → `actions/configure-pages@v5` → `actions/upload-pages-artifact@v3` (`path: dist`);
  - job `deploy`: `needs: build`, `environment: { name: github-pages, url: ${{ steps.deployment.outputs.page_url }} }`, шаг `actions/deploy-pages@v4` с `id: deployment`. Без `environment` деплой падает.
  - e2e (Playwright) в CI не запускаются.
- [ ] **Шаг 2: README.** Дополнить существующий `README.md`: как играть, ссылка на сайт, `npm run dev`, `npm test`, режимы `?net=local|relay|direct`, атрибуция карт.
- [ ] **Шаг 3: локальная проверка сборки.** `npm ci && npm run typecheck && npm test && npm run build`, затем `npm run preview` (http://localhost:4173) во встроенном браузере: страница и карты грузятся, в консоли нет 404 на ассеты.
- [x] **Шаг 4: репозиторий.** Выполнено: `origin` = https://github.com/perelman7/durak_game, `git push -u origin main` прошёл.
- [ ] **Шаг 5: публикация.** Коммит `ci: deploy to github pages`, затем `git push`. Если push отклонён — `git pull --no-rebase` и повторить.
- [ ] **Шаг 6: проверка.** По чек-листу [deploy.md §7](../deploy.md#7-проверка-после-деплоя):
  - дождаться зелёного workflow во вкладке *Actions* (открыть https://github.com/perelman7/durak_game/actions во встроенном браузере);
  - открыть https://perelman7.github.io/durak_game/ во встроенном браузере;
  - создать комнату и войти по ссылке из второй вкладки/профиля, сыграть раунд;
  - приложить URL и скриншот к отчёту.
