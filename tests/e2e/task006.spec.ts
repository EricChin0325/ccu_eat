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
    await expect(menu).toContainText('店內參考價');
    const input = menu.getByLabel('搜尋菜單');
    await input.fill(key);
    await expect(menu.locator('li').filter({ hasText: dish })).toContainText('$' + price);
    if (slug === 'honest-pot-ccu') {
      await expect(menu).toContainText('90分鐘');
      await expect(menu).toContainText('加量100克 +$58');
    }
    await input.fill('不存在的品項');
    await expect(menu.getByRole('status')).toBeVisible();
    await input.clear();
    expect(await menu.locator('li').count()).toBeGreaterThan(20);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
});

test('從首頁用預算與餐名找到新增店家並查看餐點', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [query, id, name, dish, price, budget] of [
    ['培根蛋炒飯', 'ccu-xiaochi-baitian', '百田', '培根蛋炒飯', '50', '70'],
    ['a咖', 'ccu-dachi-a-steak', 'a咖', '香煎豬排', '140', '140'],
    ['和風烤雞腿米香堡', 'ccu-dachi-lamorning', '晨間廚房', '和風烤雞腿米香堡', '70', '100'],
  ]) {
    await page.goto('/');
    const home = page.getByTestId('home-page');
    await expect(home).toHaveAttribute('data-filtered-count', '28');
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
  }
});
