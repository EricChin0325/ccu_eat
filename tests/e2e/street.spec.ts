import { test, expect } from '@playwright/test';
for (const width of [390, 1280]) {
  test('未定位店家可搜尋與看圖 ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const group = page.getByTestId('street-listings');
    await expect(group.locator('summary').first()).toContainText('9');
    const input = page.getByTestId('search-input');
    await input.fill('阿基鍋燒麵');
    await expect(group.locator('details')).toHaveCount(1);
    await expect(group).toContainText('富農路');
    await expect(group.getByText(/原味鍋燒意麵.*70元/)).toBeVisible();
    await expect(group.getByRole('link', { name: /Google Maps/ })).toHaveAttribute(
      'href',
      /google\.com\/maps\/search/,
    );
    await expect(page.getByTestId('restaurant-list-empty')).toHaveCount(0);
    await group.getByRole('button', { name: /放大菜單/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await input.fill('早參');
    await page.getByTestId('restaurant-card-detail-ccu-dachi-zaosan').click();
    await expect(page.getByRole('link', { name: /Instagram 公告/ })).toHaveAttribute(
      'href',
      /instagram.com\/zao__san/,
    );
    await page.goBack();
    await input.fill('瓜仔肉餅飯');
    await expect(group).toContainText('好味軒');
    await input.fill('姊妹風味');
    await expect(group).toContainText('鍋序');
    await expect(group.getByRole('img', { name: '鍋序菜單' })).toBeVisible();
  });
}
