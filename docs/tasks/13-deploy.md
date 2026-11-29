# Задача 13: Деплой на GitHub Pages

[← План](../plan.md)

**Файлы:**
- Создать: `.github/workflows/deploy.yml`, `README.md`

**Предусловие:** блокер из [плана](../plan.md#внешние-операции-входящие-в-план). Нужен вариант (а) или (б). Без этого задача ждёт ответа пользователя, а всё остальное уже сделано.

- [ ] **Шаг 1: workflow.** Триггеры: `push` в `main` и `workflow_dispatch`. Права: `pages: write`, `id-token: write`.
  - Шаги:
    1. `actions/checkout@v4`;
    2. `actions/setup-node@v4` (node 22, кэш npm);
    3. `npm ci`;
    4. `npm test`;
    5. `npm run build`;
    6. `actions/configure-pages@v5`;
    7. `actions/upload-pages-artifact@v3` (`path: dist`);
    8. `actions/deploy-pages@v4`.
- [ ] **Шаг 2: README.** Как играть, ссылка на сайт, `npm run dev`, `npm test`, режимы `?net=local|relay|direct`. Атрибуция карт.
- [ ] **Шаг 3: репозиторий.**
  - Публичный репозиторий `durak-p2p`: Pages бесплатно работает для публичных.
  - `git remote add origin …`, `git push -u origin main`.
- [ ] **Шаг 4: Pages.** В настройках репозитория включить Pages → Source: GitHub Actions. Через `gh api` — если есть `gh`, иначе попросить пользователя одним шагом.
- [ ] **Шаг 5: проверка.**
  - Дождаться зелёного workflow.
  - Открыть `https://<user>.github.io/durak-p2p/` во встроенном браузере.
  - Создать комнату и войти по ссылке из второго профиля. Сыграть раунд.
  - Приложить URL и скриншот к отчёту.
