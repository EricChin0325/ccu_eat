import { expect, test } from '@playwright/test';

const MOCK_STYLE_JSON = {
  version: 8,
  name: 'CCU Test Minimal Style',
  sources: {
    openmaptiles: {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: { 'background-color': '#f5f5f5' },
    },
  ],
};

async function stubMapStyle(page: import('@playwright/test').Page) {
  await page.route('https://tiles.openfreemap.org/**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(MOCK_STYLE_JSON),
    });
  });
}

test.describe('i18n — Auto-English Detection & Manual Language Switcher', () => {
  test.describe('Auto-English for en-US browser', () => {
    test.use({ locale: 'en-US', viewport: { width: 390, height: 844 } });

    test('automatically renders English UI and writes zero LocalStorage keys on first visit', async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      await stubMapStyle(page);
      await page.goto('/');

      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('html')).toHaveAttribute('data-locale', 'en');
      await expect(page.getByTestId('search-input')).toHaveAttribute(
        'placeholder',
        /Search places, dishes/i,
      );
      await expect(page.getByTestId('open-filter-modal-btn')).toContainText('Filters');
      await expect(page.getByTestId('open-preferences-btn')).toHaveAttribute(
        'aria-label',
        'Preferences & Saved Places',
      );
      await expect(page.getByTestId('what-to-eat-toggle')).toContainText('Not sure what to eat?');

      // Zero LocalStorage keys written for an untouched session
      const storageLength = await page.evaluate(() => window.localStorage.length);
      expect(storageLength).toBe(0);

      // Zero horizontal overflow on 390px mobile in English mode
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      expect(consoleErrors).toEqual([]);
    });
  });

  test.describe('Auto-English for non-Chinese international student browser (vi-VN)', () => {
    test.use({ locale: 'vi-VN', viewport: { width: 375, height: 812 } });

    test('resolves non-Chinese device locale to English with zero horizontal overflow at 375px', async ({
      page,
    }) => {
      await stubMapStyle(page);
      await page.goto('/');

      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('html')).toHaveAttribute('data-locale', 'en');
      await expect(page.getByTestId('open-filter-modal-btn')).toContainText('Filters');
      await expect(page.getByTestId('what-to-eat-toggle')).toContainText('Not sure what to eat?');

      // Verify map zone button in English when WebGL map is active (headless WebKit may use map fallback)
      const zoneBtn = page.getByTestId('zone-dropdown-trigger');
      if (await zoneBtn.isVisible().catch(() => false)) {
        await expect(zoneBtn).toContainText('CCU Area');
      }

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  });

  test.describe('Manual switching in PreferencesModal & full bilingual flow', () => {
    test.use({ locale: 'zh-TW', viewport: { width: 1280, height: 800 } });

    test('places language switcher in lower-middle of PreferencesModal, switches live, persists across reload, and shows Chinese signboard on detail page', async ({
      page,
    }) => {
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      await stubMapStyle(page);
      await page.goto('/');

      // Starts in Traditional Chinese for zh-TW browser
      await expect(page.locator('html')).toHaveAttribute('data-locale', 'zh-TW');
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant-TW');
      await expect(page.getByTestId('open-preferences-btn')).toContainText('偏好');

      // Open Preferences modal
      await page.getByTestId('open-preferences-btn').click();
      await expect(page.getByTestId('preferences-modal')).toBeVisible();

      // Verify language section is positioned below Appearance and above Privacy section
      const themeBox = await page.getByTestId('prefs-theme-system').boundingBox();
      const langBox = await page.getByTestId('prefs-language-section').boundingBox();
      const clearBtnBox = await page.getByTestId('prefs-clear-all-btn').boundingBox();
      expect(themeBox).not.toBeNull();
      expect(langBox).not.toBeNull();
      expect(clearBtnBox).not.toBeNull();
      expect(langBox!.y).toBeGreaterThan(themeBox!.y);
      expect(langBox!.y).toBeLessThan(clearBtnBox!.y);

      // Switch to English — updates live immediately
      await page.getByTestId('prefs-lang-en').click();
      await expect(page.locator('html')).toHaveAttribute('data-locale', 'en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByTestId('preferences-modal')).toHaveAttribute(
        'aria-label',
        'Preferences & Saved',
      );
      await expect(page.getByTestId('preferences-modal')).toContainText('Save Preferences');
      await expect(page.getByTestId('prefs-lang-en')).toHaveAttribute('aria-pressed', 'true');

      // Close modal and verify Home UI, search in English, QuickPreview, and persistence
      await page.getByTestId('prefs-close-btn').click();
      await expect(page.getByTestId('open-filter-modal-btn')).toContainText('Filters');
      const zoneBtn = page.getByTestId('zone-dropdown-trigger');
      if (await zoneBtn.isVisible().catch(() => false)) {
        await expect(zoneBtn).toContainText('CCU Area');
      }

      // Search using English dish keyword
      await page.getByTestId('search-input').fill('beef noodle');
      await page.waitForTimeout(250);
      const filteredCount = Number(
        await page.getByTestId('home-page').getAttribute('data-filtered-count'),
      );
      expect(filteredCount).toBeGreaterThanOrEqual(1);

      // Reload and verify English preference persists
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-locale', 'en');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByTestId('open-filter-modal-btn')).toContainText('Filters');

      // Click first restaurant card -> QuickPreview -> Detail page
      const firstCard = page.locator('[data-testid^="restaurant-card-"]').first();
      await firstCard.click();
      await expect(page.getByTestId('quick-preview-card')).toBeVisible();
      await expect(page.getByTestId('quick-preview-detail-link')).toContainText('Details');

      await page.getByTestId('quick-preview-detail-link').click();
      await expect(page.getByTestId('restaurant-detail-page')).toBeVisible();
      await expect(page.getByTestId('detail-back-link')).toContainText('Back to Map');
      await expect(page.getByTestId('detail-chinese-signboard')).toBeVisible();
      await expect(page.getByTestId('detail-chinese-signboard')).toContainText('Chinese Signboard');

      // Return home and switch back to Traditional Chinese
      await page.getByTestId('detail-back-link').click();
      await expect(page.getByTestId('home-page')).toBeVisible();
      await page.getByTestId('open-preferences-btn').click();
      await page.getByTestId('prefs-lang-zh-TW').click();
      await expect(page.locator('html')).toHaveAttribute('data-locale', 'zh-TW');
      await expect(page.getByTestId('preferences-modal')).toContainText('儲存偏好');

      // Verify zero horizontal overflow on desktop 1280px
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      expect(consoleErrors).toEqual([]);
    });
  });
});
