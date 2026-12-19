import { test, expect } from '@playwright/test';
test('手機版可查找主餐、加購與店內消費條件', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const [slug, key, dish, price] of [
    ['honest-pot-ccu', '小肥豬', '精選小肥豬', '198'],
    ['luchu-brunch', '佛卡夏', '佛卡夏戀曲', '110'],
    ['louisa-coffee-ccu', '植物肉', '植物肉排麥香三明治', '70'],
    ['banyan-ccu', '肉羹飯', '香菇肉羹飯', '60'],
  ]) {
    await page.goto('/restaurant/' + slug);
    const menu = page.getByTestId('detail-menu-section');
    await expect(page.getByTestId('full-menu')).toContainText('價格以門市現場為準');
    await expect(menu.getByLabel('搜尋菜單')).toHaveCount(0);
    await expect(menu.getByRole('heading', { name: '推薦餐點' })).toBeVisible();
    await expect(menu.locator('li').filter({ hasText: key })).toContainText(dish);
    await expect(menu.locator('li').filter({ hasText: dish })).toContainText('$' + price);
    if (slug === 'honest-pot-ccu') {
      await expect(menu).toContainText('90分鐘');
      await expect(menu).toContainText('加量100克 +$58');
    }
    expect(await menu.locator('li').count()).toBeLessThanOrEqual(5);
    await expect(page.getByTestId('full-menu')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});

for (const [query, id, name, dish, price, budget] of [
  ['戀夏冰淇淋鬆餅', 'ccu-dachi-luchu', '鹿初', '戀夏冰淇淋鬆餅', '100', '110'],
  ['培根蛋炒飯', 'ccu-xiaochi-baitian', '百田', '培根蛋炒飯', '50', '70'],
  ['a咖', 'ccu-dachi-a-steak', 'a咖', '黃金炸雞排', '130', '200'],
  ['花生厚片', 'ccu-dachi-lamorning', '晨間廚房', '花生厚片', '30', '100'],
  ['招牌健身雞', 'ccu-dachi-simple-fit', 'Simple Fit', '招牌健身雞', '100', '150'],
  ['壽喜牛丼飯', 'ccu-dachi-don', '丼飽處', '經典壽喜牛丼飯', '135', '140'],
]) {
  test('從首頁用預算與餐名找店並查看餐點：' + query, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const home = page.getByTestId('home-page');
    await expect(home).toHaveAttribute('data-filtered-count', '35');
    await page.getByTestId('quick-filter-budget').click();
    await page.getByTestId('quick-budget-slider').fill(budget);
    await page.getByTestId('quick-filter-budget').click();
    await page.getByTestId('search-input').fill(query);
    await expect(home).toHaveAttribute('data-filtered-count', '1');
    await expect(page.getByTestId('restaurant-card-' + id)).toContainText(name);
    await page.getByTestId('restaurant-card-detail-' + id).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name);
    await expect(
      page.getByTestId('detail-menu-section').locator('li').filter({ hasText: dish }),
    ).toContainText('$' + price);
  });
}

test('完整菜單保留閱讀位置，支援鍵盤換頁與圖片縮放', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/restaurant/samira-ccu');
  const button = page.getByTestId('full-menu').getByRole('button').first();
  await button.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  await button.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('1 / 2');
  await page.keyboard.press('ArrowRight');
  await expect(dialog).toContainText('2 / 2');
  const img = dialog.locator('.yarl__slide_current img').first();
  await expect
    .poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(1000);
  const width = (await img.boundingBox())!.width;
  await dialog.getByLabel('放大檢視圖片').click();
  await expect.poll(async () => (await img.boundingBox())!.width).toBeGreaterThan(width * 1.2);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(y, 0);
});
