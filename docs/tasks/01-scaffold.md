# Задача 01: Каркас проекта

[← План](../plan.md)

**Файлы:**
- Создать: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `.gitignore`, `.nvmrc`, `src/main.tsx`, `src/ui/App.tsx`, `src/ui/global.css`, `tests/smoke.test.ts`.

**Интерфейсы:**
- Даёт следующим задачам npm-скрипты: `dev`, `build`, `test` (`vitest run`), `test:watch`, `typecheck` (`tsc --noEmit`), `e2e` (`playwright test`).
- Тесты лежат в `tests/**/*.test.ts(x)`, окружение по умолчанию `node`. UI-тесты включают `jsdom` комментарием `// @vitest-environment jsdom`.

- [x] **Шаг 1а: git.** `git init -b main` в корне проекта — выполнено, репозиторий связан с `origin` (https://github.com/perelman7/durak_game), ветка `main` отслеживает `origin/main`. Повторно не выполнять.
- [x] **Шаг 1б: скелет.** В `.gitignore` записать `node_modules`, `dist`, `.playwright`, `test-results`, `playwright-report`.
- [x] **Шаг 2: зависимости.** Runtime: `react`, `react-dom`, `motion`, `trystero`, `nostr-tools`. Dev: `vite`, `@vitejs/plugin-react`, `typescript`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@types/react`, `@types/react-dom`, `@playwright/test`. Ставить через `npm install` (локально).
- [x] **Шаг 3: конфиги.**
  - `package.json`: `"engines": { "node": ">=22" }`; файл `.nvmrc` с содержимым `22` — та же версия, что в CI ([deploy.md](../deploy.md)). `package-lock.json` коммитится (CI ставит через `npm ci`).
  - `vite.config.ts`: `base: './'`, плагин react, блок `test: { include: ['tests/**/*.test.{ts,tsx}'] }`.
  - `tsconfig`: `strict: true`, `noUncheckedIndexedAccess: true`, `jsx: react-jsx`, `moduleResolution: bundler`.
  - `index.html`: `lang="ru"`, title «Дурак».
  - `App.tsx` пока рендерит заголовок «Дурак».
- [x] **Шаг 4: смоук-тест.** `tests/smoke.test.ts` содержит `expect(1 + 1).toBe(2)`. Команда `npm test` должна вывести `1 passed`.
- [x] **Шаг 5: проверка сборки.** `npm run typecheck && npm run build` — без ошибок, появляется `dist/index.html`.
- [x] **Шаг 6: коммит.** `git add -A && git commit -m "chore: scaffold vite react ts project"`, в конце сообщения строка `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Эта строка добавляется во все коммиты плана.
