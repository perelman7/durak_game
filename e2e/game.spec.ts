import { expect, test, type BrowserContext, type Page } from '@playwright/test';

// Все вкладки — в одном контексте: BroadcastChannel (?net=local) у них общий,
// а личность игрока в sessionStorage у каждой вкладки своя.
// E2E_NET=auto|direct|relay — тот же сценарий по настоящей сети (смоук, не для CI).
// Вне ?net=local личность в localStorage, поэтому второй игрок — в отдельном контексте браузера.
const NET = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.E2E_NET ?? 'local';
const HOME = `/?net=${NET}`;
const HAND = '[data-testid^="card-"]';
const PLAYABLE = `${HAND}[data-playable]`;
const OPEN_PAIR = '[data-testid^="table-pair-"][data-open]';
/** Пауза после хода — ведущий успевает разослать новый view. */
const SETTLE_MS = 250;

async function createRoom(page: Page, name: string, players: 2 | 4 | 6): Promise<string> {
  await page.goto(HOME);
  await page.getByRole('button', { name: 'Создать комнату' }).click();
  await page.getByRole('radio', { name: '36', exact: true }).click();
  await page.getByRole('radio', { name: String(players), exact: true }).click();
  await page.getByRole('radio', { name: 'Подкидной' }).click();
  await page.getByRole('button', { name: 'Дальше' }).click();
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('button', { name: 'Начать' })).toBeVisible();
  expect(page.url()).toMatch(/#room=/);
  return page.url();
}

async function joinRoom(page: Page, link: string, name: string): Promise<void> {
  await page.goto(link);
  await page.getByLabel('Ваше имя').fill(name);
  await page.getByRole('button', { name: 'Войти' }).click();
}

/** A создаёт комнату на двоих, B входит по ссылке, A начинает. */
async function startTwoPlayerGame(context: BrowserContext): Promise<[Page, Page]> {
  const a = await context.newPage();
  const b =
    NET === 'local'
      ? await context.newPage()
      : await (await context.browser()!.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const link = await createRoom(a, 'Аня', 2);
  await joinRoom(b, link, 'Боря');
  await expect(b.getByText('Ждём, пока ведущий начнёт…')).toBeVisible();
  const start = a.getByRole('button', { name: 'Начать' });
  await expect(start).toBeEnabled();
  await start.click();
  for (const p of [a, b]) await expect(p.getByTestId('table')).toBeVisible();
  return [a, b];
}

async function handIds(page: Page): Promise<string[]> {
  const ids = await page.locator(HAND).evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
  return ids.sort();
}

async function visible(page: Page, testId: string): Promise<boolean> {
  return page.getByTestId(testId).isVisible();
}

/**
 * Карты руки перекрываются и повёрнуты веером: ищем точку, где сверху именно эта карта,
 * и жмём туда мышью (как игрок).
 */
async function clickCard(page: Page, testId: string): Promise<void> {
  const el = page.getByTestId(testId);
  await el.waitFor();
  const point = await el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    for (let fy = 0.5; fy > 0.05; fy -= 0.1) {
      for (let fx = 0.05; fx < 0.95; fx += 0.05) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (hit && node.contains(hit)) return { x, y };
      }
    }
    return null;
  });
  if (!point) throw new Error(`card ${testId} is fully covered`);
  await page.mouse.click(point.x, point.y);
}

/** Попробовать отбиться: каждой играбельной картой по каждой неотбитой паре. */
async function tryDefend(page: Page): Promise<boolean> {
  const cards = await page.locator(PLAYABLE).evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
  for (const card of cards) {
    const pairs = await page.locator(OPEN_PAIR).evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
    for (const pair of pairs) {
      const el = page.getByTestId(card);
      if ((await el.count()) === 0) return true;
      if ((await el.getAttribute('aria-selected')) !== 'true') await clickCard(page, card);
      await page.getByTestId(pair).click();
      await page.waitForTimeout(SETTLE_MS);
      if ((await page.getByTestId(card).count()) === 0) return true;
    }
    const el = page.getByTestId(card);
    if ((await el.count()) > 0 && (await el.getAttribute('aria-selected')) === 'true') await clickCard(page, card);
  }
  return false;
}

/**
 * Один ход вкладки по простой стратегии. Защищающийся отбивается, если может, иначе берёт.
 * Остальные жмут первую доступную кнопку («Бито», «Пас», «Пусть берёт»), иначе ходят первой играбельной картой.
 */
async function step(page: Page): Promise<'over' | 'acted' | 'idle'> {
  if (await visible(page, 'game-over')) return 'over';
  if (!(await visible(page, 'table')) || (await visible(page, 'trump-reveal'))) return 'idle';

  if (await visible(page, 'btn-take')) {
    if ((await page.locator(OPEN_PAIR).count()) > 0 && (await tryDefend(page))) return 'acted';
    if (await visible(page, 'btn-take')) {
      await page.getByTestId('btn-take').click();
      await page.waitForTimeout(SETTLE_MS);
      return 'acted';
    }
    return 'idle';
  }

  for (const kind of ['bito', 'pass']) {
    const btn = page.getByTestId(`btn-${kind}`);
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(SETTLE_MS);
      return 'acted';
    }
  }

  const isDefender = (await page.locator('.my-seat .tag.role').textContent().catch(() => null)) === 'отбивается';
  const card = page.locator(PLAYABLE).first();
  if (!isDefender && (await card.count()) > 0) {
    const id = (await card.getAttribute('data-testid'))!;
    await clickCard(page, id);
    await page.getByTestId('table-area').click({ position: { x: 20, y: 20 } });
    await page.waitForTimeout(SETTLE_MS);
    return 'acted';
  }
  return 'idle';
}

async function playUntilOver(pages: Page[], timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const results: string[] = [];
    for (const p of pages) results.push(await step(p));
    if (results.every((r) => r === 'over')) return;
    if (results.every((r) => r !== 'acted')) await pages[0]!.waitForTimeout(SETTLE_MS);
  }
  throw new Error(`game did not finish in ${timeoutMs} ms`);
}

async function crownSeat(page: Page): Promise<string | null> {
  await expect(page.getByTestId('crown')).toHaveCount(1);
  return page.locator('[data-testid^="seat-"]:has([data-testid="crown"])').getAttribute('data-testid');
}

test('two players full flow', async ({ context }) => {
  test.setTimeout(240_000);
  const [a, b] = await startTwoPlayerGame(context);

  for (const p of [a, b]) await expect(p.locator(HAND)).toHaveCount(6);

  // Младший козырь есть почти всегда; если ни у кого нет козыря — показа нет и ходит первый по месту.
  const firstMove = await a.getByTestId('table').getAttribute('data-first-move');
  expect(await b.getByTestId('table').getAttribute('data-first-move')).toBe(firstMove);
  if (firstMove) {
    for (const p of [a, b]) await expect(p.getByTestId('trump-reveal')).toBeVisible();
    await a.waitForTimeout(2500);
    for (const p of [a, b]) await expect(p.getByTestId('trump-reveal')).toBeHidden({ timeout: 1000 });
  }

  const crownA = await crownSeat(a);
  expect(crownA).not.toBeNull();
  expect(await crownSeat(b)).toBe(crownA);
  if (firstMove) expect(crownA).toBe(`seat-${firstMove}`);

  await playUntilOver([a, b], 120_000);

  const foolA = await a.getByTestId('game-over').getAttribute('data-fool');
  const foolB = await b.getByTestId('game-over').getAttribute('data-fool');
  expect(foolB).toBe(foolA);
  for (const p of [a, b]) await expect(p.getByText('Колода проверена ✓')).toBeVisible();
  const title = (p: Page) => p.locator('.gameover-title').textContent();
  if (foolA === '') {
    for (const p of [a, b]) expect(await title(p)).toBe('Ничья');
  } else {
    expect([await title(a), await title(b)].sort()).toEqual(
      [`${foolA === (await mySeat(a)) ? 'Аня' : 'Боря'} — дурак!`, 'Вы — дурак!'].sort(),
    );
  }
});

async function mySeat(page: Page): Promise<string> {
  const id = await page.locator('.my-seat').getAttribute('data-testid');
  return id!.replace(/^seat-/, '');
}

test('reload keeps seat', async ({ context }) => {
  const [a, b] = await startTwoPlayerGame(context);
  for (const p of [a, b]) await expect(p.getByTestId('trump-reveal')).toHaveCount(0, { timeout: 5000 });

  // Несколько ходов, чтобы партия была в середине.
  let acted = 0;
  for (let i = 0; i < 20 && acted < 4; i++) {
    for (const p of [a, b]) if ((await step(p)) === 'acted') acted++;
  }
  expect(acted).toBeGreaterThanOrEqual(4);
  await b.waitForTimeout(500);

  const seat = await mySeat(b);
  const hand = await handIds(b);
  expect(hand.length).toBeGreaterThan(0);

  await b.reload();
  // Место за вкладкой — вход без ввода имени.
  await expect(b.getByTestId('table')).toBeVisible();
  await expect(b.locator(HAND)).toHaveCount(hand.length);
  expect(await handIds(b)).toEqual(hand);
  expect(await mySeat(b)).toBe(seat);
  await expect(a.getByTestId(`seat-${seat}`).locator('.seat-name')).toHaveText('Боря');
});

test('third player denied', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  const c = await context.newPage();
  const link = await createRoom(a, 'Аня', 2);
  await joinRoom(b, link, 'Боря');
  await expect(b.getByText('Ждём, пока ведущий начнёт…')).toBeVisible();
  await joinRoom(c, link, 'Вова');
  await expect(c.getByText('Комната заполнена')).toBeVisible();
  await expect(a.locator('.players li')).toHaveCount(2);
});
