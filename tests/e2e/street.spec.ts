import { test, expect } from '@playwright/test';
for (const width of [390, 1280]) {
  test('九家地標可從首頁搜尋、進入詳情與看圖 ' + width, async ({ page }) => {
    test.setTimeout(150000);
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');
    await expect(page.getByTestId('street-listings')).toHaveCount(0);
    const input = page.getByTestId('search-input');
    for (const [key, id, dish, price] of [
      ['七里香', 'qilixiang', '蜂蜜檸檬', 40],
      ['笑杯', 'chillbowl', '舒肥雞胸', 129],
      ['港飲港食', 'gangyin', '銷魂叉燒飯', 135],
      ['早餐好樂', 'haole', '豪華辛拉麵', 140],
      ['Amina', 'amina', '雞肉咖哩飯', 160],
      ['瓜仔肉餅飯', 'haoweixuan', '瓜仔肉餅飯', 90],
      ['富成屋', 'fuchengwu', '大蒜豚骨拉麵', 140],
      ['姊妹風味', 'guoxu', '招牌麻辣鍋', 180],
      ['阿基鍋燒麵', 'aji', '原味鍋燒意麵', 70],
    ] as const) {
      await input.fill(key);
      await page
        .getByTestId(
          'restaurant-card-detail-ccu-' +
            (id === 'aji' || id === 'haole' ? 'extended_area' : 'dachi') +
            '-' +
            id,
        )
        .click();
      await expect(
        page.getByTestId('detail-menu-section').locator('li').filter({ hasText: dish }),
      ).toContainText('$' + price);
      await expect(
        page.getByRole('link', { name: /Google Maps 查看商家/ }).first(),
      ).toHaveAttribute('href', /query_place_id=/);
      if (id === 'aji' || id === 'guoxu') {
        await page.getByTestId('full-menu').getByRole('button').first().click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
      }
      await page.goBack();
    }
    await input.fill('早參');
    await page.getByTestId('restaurant-card-detail-ccu-dachi-zaosan').click();
    await expect(page.getByRole('link', { name: /Instagram 公告/ })).toHaveAttribute(
      'href',
      /instagram.com\/zao__san/,
    );
  });
}
