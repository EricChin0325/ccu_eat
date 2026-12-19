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
