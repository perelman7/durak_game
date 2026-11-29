# Задача 10: Экраны

[← План](../plan.md)

**Файлы:**
- Создать:
  - `src/ui/App.tsx` — переписать;
  - `src/ui/screens/Home.tsx`, `CreateRoom.tsx`, `NameEntry.tsx`, `Lobby.tsx`, `Denied.tsx`;
  - `src/ui/useRoom.ts`, `src/ui/roomBoot.ts`, `src/ui/theme.css`.
- Тест: `tests/ui/screens.test.tsx` (jsdom)

**Интерфейсы:**
- Использует: `RoomSession`, `RoomSnapshot`, `createHost`, `createClient`, `storage.ts` из [задачи 08](08-host-client.md); `connectRoom`, `netModeFromUrl` из [задачи 09](09-transports.md); `newRoomId`, `normalizeRoomId`, `parseHash`, `roomLink` из [задачи 06](06-crypto-fairness.md).
- Даёт:
```ts
// roomBoot.ts
export async function bootRoom(roomId: string, name: string, createConfig: GameConfig | null): Promise<RoomSession>;
//  createConfig != null → createIdentity(isHost=true), createHost(...). Конфиг сохраняется в снимке.
//  иначе getIdentity(roomId): isHost → createHost(restore = loadHostSnapshot); нет → createIdentity(false) + createClient
// useRoom.ts
export function useRoom(session: RoomSession | null): RoomSnapshot | null; // useSyncExternalStore
```

**Экраны и тексты:**
- **Маршрутизация.** Источник — `location.hash`, плюс `hashchange`.
  - Hash без `#room` → Home.
  - Есть `#room=ID` → NameEntry, если сессии ещё нет; иначе Lobby или Table (стол — из [задачи 11](11-ui-table.md)).
- **Home.** Заголовок «Дурак», кнопки «Создать комнату» и «Подключиться».
  - «Подключиться» раскрывает поле «ID комнаты или ссылка» и кнопку «Войти».
  - Ввод идёт через `normalizeRoomId`. Если результат `null` — подсказка «Неверный ID».
  - Если всё верно — `location.hash = '#room=' + id`.
- **CreateRoom.** Три группы-переключателя:
  - «Колода»: 36 / 52, по умолчанию 36;
  - «Игроков»: 2 / 4 / 6, по умолчанию 4;
  - «Игра»: Подкидной / Переводной, по умолчанию Подкидной.

  Кнопка «Дальше» ведёт к NameEntry с этим конфигом. Только после ввода имени создаётся `newRoomId()`, меняется hash и вызывается `bootRoom`.
- **NameEntry.** Поле «Ваше имя», 1–16 символов, обрезать пробелы. Значение подставляется из `getName()`. Кнопка «Войти»: `setName`, затем `bootRoom`.
- **Lobby:**
  - ID комнаты крупно и кнопка «Скопировать ссылку» (`navigator.clipboard`, после нажатия — «Скопировано»);
  - список игроков: имя, точка online/offline, метка пути «напрямую» / «через реле» / «вы»;
  - строка настроек, например «36 карт · до 4 игроков · подкидной»;
  - у ведущего кнопка «Начать», активна при ≥ 2 online; у остальных — «Ждём, пока ведущий начнёт…»;
  - фаза `dealing` — «Тасуем колоду…»;
  - пока у клиента нет `lobby`, а также при `!hostOnline` — «Ищем ведущего…».
- **Denied:**
  - `full` — «Комната заполнена»;
  - `started` — «Партия уже идёт»;
  - `bad-token` — «Это место занято».

  Везде кнопка «На главную».
- **Тема.** CSS-переменные в `theme.css`:
  - зелёное сукно `--felt: #1f5d3a` с радиальной виньеткой;
  - акцент «золото» `--gold: #e8c25a`;
  - шрифт заголовков — системный serif, остальной текст — system-ui.

  Ширина от 360 px без горизонтального скролла.

- [x] **Шаг 1: тесты (упадут).** Сессию подменять фейковым `RoomSession`.
  - `home shows two buttons`: тексты «Создать комнату», «Подключиться».
  - `join accepts link`: ввод `https://a.b/#room=ABCD-EFGH-JK` и «Войти» → `location.hash === '#room=abcd-efgh-jk'`.
  - `join rejects garbage`: `'zz'` → «Неверный ID».
  - `create defaults`: выбраны 36, 4, «Подкидной».
  - `lobby start button`: ведущий и 1 online → кнопка неактивна; 2 online → активна, клик вызывает `startGame`.
  - `lobby path labels`: метки «напрямую», «через реле», «вы».
  - `denied full`: текст «Комната заполнена».
- [x] **Шаг 2:** `npx vitest run tests/ui` — FAIL.
- [x] **Шаг 3:** реализовать экраны, `bootRoom`, `useRoom`. Убрать временную `?debug=net` из задачи 09 или оставить за флагом — на выбор исполнителя.
- [x] **Шаг 4:** `npx vitest run tests/ui && npm run typecheck` — PASS.
- [x] **Шаг 5: ручная проверка.** `npm run dev`. Во встроенном браузере открыть две вкладки с `?net=local`. Создать комнату во вкладке 1, войти по ссылке во вкладке 2 — оба игрока видны в лобби. Приложить скриншот к отчёту.
- [x] **Шаг 6:** коммит `feat(ui): home, create, name and lobby screens`.
