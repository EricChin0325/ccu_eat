import { expect, test } from '@playwright/test';

for (const [width, height, mode] of [
  [375, 667, 'map'],
  [430, 932, 'map'],
  [667, 375, 'split'],
  [768, 1024, 'split'],
  [1280, 800, 'split'],
] as const) {
  test(`initial view ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const home = page.getByTestId('home-page');
    await expect(home).toHaveAttribute('data-view-mode', mode);
    if (mode === 'map') {
      const sheet = page.getByTestId('mobile-bottom-sheet');
      await expect(sheet).toHaveAttribute('data-sheet-mode', 'map');
      await page.getByTestId('sheet-drag-handle').click();
      await expect(sheet).toHaveAttribute('data-sheet-mode', 'split');
      await page.setViewportSize({ width: height, height: width });
      await page.setViewportSize({ width, height });
      await expect(sheet).toHaveAttribute('data-sheet-mode', 'split');
    }
  });
}
