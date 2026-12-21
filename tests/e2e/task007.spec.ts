import { test, expect, type Page } from '@playwright/test';

async function enter(page: Page) {
  await page.getByTestId('what-to-eat-toggle').click();
  await page.getByTestId('radar-entry').click();
  const dialog = page.getByRole('dialog', { name: '餐廳雷達' });
  await expect(dialog).toBeVisible();
  return dialog;
}
test('沿用搜尋、零間與單店、清除不回寫，無 WebGL 可連抽與查看詳情', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined });
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null });
  });
  await page.goto('/');
  const search = page.getByTestId('search-input');
  await search.fill('不可能符合的餐廳名稱');
  const dlg = await enter(page);
  const submit = dlg.getByText('幫我抽一間');
  await expect(submit).toBeDisabled();
  await dlg.getByRole('button', { name: '清除條件' }).click();
  await expect(dlg).toContainText('58 間符合');
  await dlg.getByText('飯類', { exact: true }).click();
  const count = dlg.locator('[aria-live=polite] strong');
  const rice = Number(await count.innerText());
  expect(rice).toBeGreaterThan(0);
  await dlg.getByText('麵類', { exact: true }).click();
  expect(Number(await count.innerText())).toBeGreaterThan(rice);
  await submit.click();
  await expect(dlg).toHaveAttribute('data-phase', 'result');
  await expect(dlg.getByTestId('radar-stage')).not.toHaveAttribute('data-live', 'true');
  const result = dlg.getByTestId('radar-winner');
  const first = await result.innerText();
  await dlg.getByText('再抽一間').click();
  await expect(result).not.toHaveText(first);
  await dlg.getByText('修改抽選條件').click();
  await expect(dlg.getByText('飯類', { exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('不可能符合的餐廳名稱');
  await search.fill('戀夏冰淇淋鬆餅');
  await enter(page);
  await expect(count).toHaveText('1');
  await submit.click();
  await expect(result).toContainText('鹿初');
  await expect(dlg.getByText('再抽一間')).toHaveCount(0);
  await dlg.getByText('查看餐廳').click();
  await expect(page).toHaveURL(/restaurant\/luchu-brunch/);
  await expect(page.getByTestId('detail-menu-section')).toContainText('戀夏冰淇淋鬆餅');
});

test('雷達可中斷、重複觸發只抽一次，退出還原地圖', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'WebGL camera coverage on Chromium');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const shell = page.getByTestId('campus-map-shell');
  await expect(shell).toHaveAttribute('data-map-status', /ready|degraded/);
  const dlg = await enter(page);
  const start = dlg.getByText('幫我抽一間');
  await start.evaluate((el: HTMLButtonElement) => {
    el.click();
    el.click();
  });
  await expect(dlg).toHaveAttribute('data-phase', 'scan');
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('[data-radar-map]')).toHaveCount(0);
  await enter(page);
  const before = await shell.getAttribute('data-map-center');
  await start.evaluate((el: HTMLButtonElement) => {
    el.click();
    el.click();
  });
  await expect(dlg.getByTestId('radar-stage')).toHaveAttribute('data-live', 'true');
  await expect(dlg.getByTestId('radar-winner')).toBeVisible();
  await expect(dlg.getByRole('status')).toContainText('1 / 58');
  const header = page.getByRole('search', { includeHidden: true });
  const list = page.getByTestId('mobile-bottom-sheet');
  for (const control of [header, list]) await expect(control).toHaveCSS('opacity', '0');
  await dlg.getByRole('button', { name: '關閉抽選' }).click();
  await expect(page.locator('[data-radar-map]')).toHaveCount(0);
  for (const control of [header, list]) await expect(control).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('what-to-eat-toggle')).toBeVisible();
  await expect(page.getByTestId('what-to-eat-section')).toHaveAttribute('data-expanded', 'false');
  const coordinates = (await shell.getAttribute('data-map-center'))!.split(',').map(Number);
  before!.split(',').forEach((v, i) => expect(coordinates[i]).toBeCloseTo(Number(v), 5));
  expect(errors).toEqual([]);
});

test('掃描圓包住全部點位，順時針淘汰後只留下中選店家', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() =>
    Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined }),
  );
  await page.goto('/');
  const dlg = await enter(page);
  await dlg.getByText('幫我抽一間').click();
  const stage = dlg.getByTestId('radar-stage');
  await expect(stage).toHaveAttribute('data-sweep', 'true');
  const remaining = stage.locator('.radar-point:not([data-passed])');
  await expect.poll(() => remaining.count()).toBeLessThan(58);
  await expect(remaining).not.toHaveCount(1);
  const outside = await stage.evaluate((el) => {
    const ring = el.querySelector('.radar-rings')!;
    const rect = el.getBoundingClientRect();
    return Array.from(el.querySelectorAll('.radar-point')).filter((dot) => {
      const d = dot.getBoundingClientRect();
      return (
        Math.hypot(d.x - rect.x - rect.width / 2, d.y - rect.y - rect.height / 2) + 5 >
        ring.clientWidth / 2
      );
    }).length;
  });
  expect(outside).toBe(0);
  await expect(stage).toHaveAttribute('data-lock', 'true');
  await expect(remaining).toHaveCount(1);
  await expect(remaining).toHaveAttribute('data-winner', 'true');
  await expect(dlg.getByTestId('radar-winner')).toBeVisible();
  const ring = stage.locator('.radar-rings');
  const ratio = await ring.evaluate(
    (node) => node.getBoundingClientRect().width / node.clientWidth,
  );
  expect(ratio).toBeLessThan(0.1);
  await dlg.getByText('再抽一間').click();
  await expect(stage).toHaveAttribute('data-done', 'false');
  await expect(stage.locator('.radar-point')).toHaveCount(57);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
});
