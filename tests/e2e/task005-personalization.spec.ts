import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR ?? '';
const PREFERENCES_STORAGE_KEY = 'ccu_eats.preferences.v1';

async function maybeSaveScreenshot(page: Page, filename: string, fullPage = false): Promise<void> {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage });
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function waitForMapReady(page: Page): Promise<'ready' | 'unavailable'> {
  const shell = page.getByTestId('campus-map-shell');
  await expect(shell).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(
      async () => {
        const status = await shell.getAttribute('data-map-status');
        return status === 'ready' || status === 'unavailable' ? status : 'pending';
      },
      { timeout: 25_000, intervals: [300, 500, 1000] },
    )
    .not.toBe('pending');
  return (await shell.getAttribute('data-map-status')) === 'ready' ? 'ready' : 'unavailable';
}

test.describe('CCU Eats Task 005 — Local Favorites, Preferences & What-to-Eat Recommendations', () => {
  test('mobile 375px: zero localStorage on fresh visit, default-collapsed WhatToEat entry, expand ≤3 grounded cards, shuffle & favorite sync', async ({
    page,
    browserName,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');

    await waitForMapReady(page);
    await assertNoHorizontalOverflow(page);

    // 1. Untouched fresh visit writes ZERO keys to localStorage
    const initialStorageKeys = await page.evaluate(() => Object.keys(window.localStorage));
    expect(initialStorageKeys).toEqual([]);

    // 2. Preserve Task 003 5-chip quick-filter-bar invariant & compact top bar height
    const quickBarButtons = await page
      .getByTestId('quick-filter-bar')
      .locator('button[data-testid^="quick-filter-"]')
      .evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-testid')));
    expect(quickBarButtons).toEqual([
      'quick-filter-cuisine',
      'quick-filter-budget',
      'quick-filter-open-now',
      'quick-filter-free-refill',
      'quick-filter-other-features',
    ]);

    const searchBarBox = await page.getByTestId('search-control-bar').boundingBox();
    expect(searchBarBox).not.toBeNull();
    expect(searchBarBox!.height).toBeLessThanOrEqual(84);

    // 3. WhatToEat entry sits directly beneath SearchControlBar, default-collapsed, ultra-slim (<= 38px)
    const whatToEatSection = page.getByTestId('what-to-eat-section');
    await expect(whatToEatSection).toBeVisible();
    await expect(whatToEatSection).toHaveAttribute('data-expanded', 'false');
    await expect(page.getByTestId('what-to-eat-panel')).toHaveCount(0);

    const sectionBox = await whatToEatSection.boundingBox();
    expect(sectionBox).not.toBeNull();
    expect(sectionBox!.y).toBeGreaterThanOrEqual(searchBarBox!.y + searchBarBox!.height - 2);
    expect(sectionBox!.height).toBeLessThanOrEqual(38);

    // 3b. Task 005.1: Unified CampusZoneNavigator (zero divider, matches TravelModeSelector) & low-profile attribution (no visible circular (i) button)
    await expect(page.locator('.maplibregl-ctrl-attrib-button')).toBeHidden();
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('OpenStreetMap');
    const zoneTriggerBox = await page.getByTestId('zone-dropdown-trigger').boundingBox();
    const travelTriggerBox = await page.getByTestId('travel-mode-trigger').boundingBox();
    expect(zoneTriggerBox).not.toBeNull();
    expect(travelTriggerBox).not.toBeNull();
    expect(Math.abs(zoneTriggerBox!.y - travelTriggerBox!.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(zoneTriggerBox!.height - travelTriggerBox!.height)).toBeLessThanOrEqual(2);

    // 3c. Task 005.1: High-efficiency compact restaurant list cards (<= 112px each, >= 2 visible in split sheet)
    const firstArticleBox = await page
      .locator('[data-testid="mobile-bottom-sheet"] article')
      .first()
      .boundingBox();
    expect(firstArticleBox).not.toBeNull();
    expect(firstArticleBox!.height).toBeLessThanOrEqual(112);

    const visibleInSplit = await page.evaluate(() => {
      const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
      if (!sheet) return { cardHeight: 0, visibleCards: 0 };
      const sheetRect = sheet.getBoundingClientRect();
      const articles = Array.from(sheet.querySelectorAll('article'));
      const firstH = articles[0] ? Math.round(articles[0].getBoundingClientRect().height) : 0;
      const visible = articles.filter((a) => {
        const r = a.getBoundingClientRect();
        return r.top < sheetRect.bottom - 12 && r.bottom > sheetRect.top;
      }).length;
      return { cardHeight: firstH, visibleCards: visible };
    });
    expect(visibleInSplit.visibleCards).toBeGreaterThanOrEqual(2);

    const sheetBeforeExpand = await page.getByTestId('mobile-bottom-sheet').boundingBox();

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task005_1_mobile_375_after.png');
    }

    // 4. Tap to expand: floats smoothly over <main> WITHOUT shifting bottom sheet, shows <= 3 grounded cards
    await page.getByTestId('what-to-eat-toggle').click();
    await expect(whatToEatSection).toHaveAttribute('data-expanded', 'true');
    await expect(page.getByTestId('what-to-eat-panel')).toBeVisible();
    await expect
      .poll(async () => page.getByTestId('what-to-eat-panel').getAttribute('data-drawer-phase'))
      .toBe('open');
    await assertNoHorizontalOverflow(page);

    const sheetAfterExpand = await page.getByTestId('mobile-bottom-sheet').boundingBox();
    expect(sheetBeforeExpand).not.toBeNull();
    expect(sheetAfterExpand).not.toBeNull();
    expect(Math.abs(sheetAfterExpand!.y - sheetBeforeExpand!.y)).toBeLessThanOrEqual(2);

    const cards = page.locator('[data-testid^="what-to-eat-card-"]');
    const cardCount = await cards.count();
    expect(cardCount).toBeGreaterThanOrEqual(1);
    expect(cardCount).toBeLessThanOrEqual(3);

    // Confirm no card displays confirmed-closed labels
    const panelText = await page.getByTestId('what-to-eat-panel').innerText();
    expect(panelText).not.toContain('已打烊');
    expect(panelText).not.toContain('暫停營業');
    expect(panelText).not.toContain('已歇業');

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task005_1_mobile_375_what_to_eat_open.png');
    }

    // 5. Shuffle works if more than 3 eligible candidates exist
    const shuffleBtn = page.getByTestId('what-to-eat-shuffle-btn');
    if (await shuffleBtn.isVisible()) {
      const firstIdBefore = await cards.first().getAttribute('data-testid');
      await shuffleBtn.click();
      const firstIdAfter = await cards.first().getAttribute('data-testid');
      expect(firstIdAfter).not.toBe(firstIdBefore);
    }

    // 6. Clicking favorite inside WhatToEat persists in localStorage and syncs to badge
    const firstCardTestId = await cards.first().getAttribute('data-testid');
    const firstRestaurantId = firstCardTestId!.replace('what-to-eat-card-', '');
    await page.getByTestId(`what-to-eat-fav-${firstRestaurantId}`).click();
    await expect(page.getByTestId(`what-to-eat-fav-${firstRestaurantId}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('open-preferences-btn')).toContainText('1');

    // Close WhatToEat floating drawer smoothly
    await page.getByTestId('what-to-eat-toggle').click();
    await expect(page.getByTestId('what-to-eat-panel')).toHaveCount(0);

    // 7. Task 005.1 & 005.2: PreferencesModal smooth mobile sheet animation, removed landmark section & balanced top padding matching FilterModal
    await page.getByTestId('open-preferences-btn').click();
    const prefsModal = page.getByTestId('preferences-modal');
    await expect(prefsModal).toBeVisible();
    await expect.poll(async () => prefsModal.getAttribute('data-modal-phase')).toBe('open');
    await expect(prefsModal).not.toContainText('預設校園出發地標');
    const prefsHeaderPadTop = await page
      .getByTestId('preferences-modal-header')
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
    expect(prefsHeaderPadTop).toBeGreaterThanOrEqual(16);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task005_2_mobile_375_prefs_padding.png');
    }
    await page.getByTestId('prefs-close-btn').click();
    await expect(prefsModal).toHaveCount(0);

    // FilterModal header matches PreferencesModal top padding identically
    await page.getByTestId('open-filter-modal-btn').click();
    await expect(page.getByTestId('filter-modal')).toBeVisible();
    await expect
      .poll(async () => page.getByTestId('filter-modal').getAttribute('data-modal-phase'))
      .toBe('open');
    const filterHeaderPadTop = await page
      .getByTestId('filter-modal-header')
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
    expect(Math.abs(filterHeaderPadTop - prefsHeaderPadTop)).toBeLessThanOrEqual(1);
    await page.getByTestId('filter-modal-close-btn').click();
    await expect(page.getByTestId('filter-modal')).toHaveCount(0);

    // 8. Task 005.2: Zone dropdown shows concise 裕農路 & Origin menu hides 國立中正大學 / 圖書資訊大樓
    await page.getByTestId('zone-dropdown-trigger').click();
    await expect(page.getByTestId('zone-option-zhongchi')).toContainText('裕農路');
    await expect(page.getByTestId('zone-option-zhongchi')).not.toContainText(
      '大學路一段至文學路段',
    );
    await page.getByTestId('zone-dropdown-trigger').click();

    await page.getByTestId('origin-locate-trigger').click();
    await expect(page.getByTestId('origin-popover-menu')).toBeVisible();
    await expect(page.getByTestId('origin-landmark-landmark-ccu-campus')).toHaveCount(0);
    await expect(page.getByTestId('origin-landmark-landmark-ccu-library')).toHaveCount(0);
    await expect(page.getByTestId('origin-landmark-landmark-ccu-gate')).toBeVisible();
    await expect(page.getByTestId('origin-landmark-landmark-ccu-activity-center')).toBeVisible();
    await page.getByTestId('origin-locate-trigger').click();

    // 9. Task 005.2: Selecting a restaurant smoothly auto-focuses zoom >= 16.3, preserves focused zoom on close
    const mapShell = page.getByTestId('campus-map-shell');
    await page.getByTestId('restaurant-card-ccu-dachi-chiviens').click();
    await expect(page.getByTestId('quick-preview-card')).toBeVisible();
    await expect
      .poll(async () => Number(await mapShell.getAttribute('data-map-zoom')), { timeout: 6_000 })
      .toBeGreaterThanOrEqual(16.3);
    await expect
      .poll(async () => mapShell.getAttribute('data-map-idle'), { timeout: 6_000 })
      .toBe('true');

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task005_2_mobile_375_pin_focus.png');
    }

    const focusedZoom = Number(await mapShell.getAttribute('data-map-zoom'));
    await page.getByTestId('quick-preview-close').click();
    await expect(page.getByTestId('quick-preview-card')).toHaveCount(0);
    await page.waitForTimeout(350);
    const zoomAfterClose = Number(await mapShell.getAttribute('data-map-zoom'));
    expect(Math.abs(zoomAfterClose - focusedZoom)).toBeLessThanOrEqual(0.2);

    // 10. Task 005.2: Streamlined RestaurantDetailPage copy & collapsible conflict notes
    await page.getByTestId('restaurant-card-detail-ccu-dachi-chiviens').click();
    await expect(page.getByTestId('restaurant-detail-page')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('detail-hero-card')).not.toContainText('別稱：');
    await expect(page.getByTestId('detail-pricing-card')).not.toContainText('僅顯示店內實價');
    await expect(page.getByTestId('detail-opening-hours')).not.toContainText('備註：');
    await expect(page.getByTestId('detail-location-card')).not.toContainText('預設不傳送起點');
    await expect(page.getByTestId('detail-travel-disclaimer')).toHaveCount(0);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task005_2_mobile_375_detail_clean.png', true);
    }

    // Verify localStorage only stores preference schema without any coordinate fields
    const savedRaw = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      PREFERENCES_STORAGE_KEY,
    );
    expect(savedRaw).not.toBeNull();
    expect(savedRaw).toContain(firstRestaurantId);
    expect(savedRaw).not.toMatch(/latitude|longitude|"lat"|"lng"|gps|coords/i);

    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('desktop 1280px: cross-view favorite sync, PreferencesModal save + reload, live GPS non-interference, favorites-only filter, theme override & one-click clear', async ({
    page,
    browserName,
  }) => {
    test.setTimeout(90_000);
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');

    const mapStatus = await waitForMapReady(page);
    expect(mapStatus).toBe('ready');
    await assertNoHorizontalOverflow(page);

    // 1. Toggle favorite on first restaurant card in RestaurantList
    const firstFavBtn = page.locator('[data-testid^="favorite-toggle-"]').first();
    await expect(firstFavBtn).toBeVisible();
    const favTestId = await firstFavBtn.getAttribute('data-testid');
    const targetRestaurantId = favTestId!.replace('favorite-toggle-', '');

    await firstFavBtn.click();
    await expect(firstFavBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('open-preferences-btn')).toContainText('1');

    // 2. Click the restaurant card -> QuickPreviewCard shows favorited state
    await page.getByTestId(`restaurant-card-${targetRestaurantId}`).click();
    await expect(page.getByTestId('quick-preview-card')).toBeVisible();
    await expect(page.getByTestId('quick-preview-favorite-btn')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // 3. Navigate to RestaurantDetailPage -> Detail favorite button is synced
    await page.getByTestId('quick-preview-detail-link').click();
    await expect(page.getByTestId('detail-favorite-btn')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('detail-favorite-btn')).toHaveAttribute('aria-pressed', 'true');

    // Return to HomePage
    await page.getByTestId('detail-back-link').click();
    await waitForMapReady(page);
    await expect(page.getByTestId(`favorite-toggle-${targetRestaurantId}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // 4. Open PreferencesModal, verify open transition settles, configure preferences + dark theme override
    await page.getByTestId('open-preferences-btn').click();
    await expect(page.getByTestId('preferences-modal')).toBeVisible();
    await expect
      .poll(async () => page.getByTestId('preferences-modal').getAttribute('data-modal-phase'))
      .toBe('open');
    await page.getByTestId('prefs-mode-ebike').click();
    await page.getByTestId('prefs-cuisine-noodles').click();
    await page.getByTestId('prefs-travel-min-10').click();
    await page.getByTestId('prefs-theme-dark').click();
    await expect(page.getByTestId('prefs-theme-dark')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('prefs-save-btn').click();
    await expect(page.getByTestId('preferences-modal')).toHaveCount(0);

    // Theme override should immediately apply dark mode on documentElement
    await expect(page.locator('html')).toHaveAttribute('data-theme-override', 'dark');
    // Travel mode should apply saved preference
    await expect(page.getByTestId('travel-mode-trigger')).toContainText('電動車');

    // 5. FilterModal: enable favoritesOnly + personal_preference sort
    await page.getByTestId('open-filter-modal-btn').click();
    await expect(page.getByTestId('filter-modal')).toBeVisible();
    await page.getByTestId('filter-favorites-only-toggle').click();
    await page.getByTestId('filter-sort-personal_preference').click();
    await page.getByTestId('filter-modal-apply-btn').click();
    await expect(page.getByTestId('filter-modal')).toHaveCount(0);

    // Only the 1 favorited restaurant should remain visible in the list
    const visibleCards = page.locator('article button[data-testid^="restaurant-card-"]');
    await expect(visibleCards).toHaveCount(1);
    await expect(page.getByTestId(`restaurant-card-${targetRestaurantId}`)).toBeVisible();

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task005_1_desktop_1280_after.png');
    }

    // 6. Reload with mocked live GPS: saved preferences persist, but live GPS wins over saved default landmark
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (success: PositionCallback) => {
            setTimeout(() => {
              success({
                coords: {
                  latitude: 23.5625,
                  longitude: 120.4742,
                  accuracy: 18,
                  altitude: null,
                  altitudeAccuracy: null,
                  heading: null,
                  speed: null,
                  toJSON: () => ({}),
                },
                timestamp: Date.now(),
                toJSON: () => ({}),
              } as GeolocationPosition);
            }, 30);
          },
          watchPosition: () => 0,
          clearWatch: () => undefined,
        },
      });
    });

    await page.reload();
    await waitForMapReady(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme-override', 'dark');
    await expect(page.getByTestId('travel-mode-trigger')).toContainText('電動車');
    await expect(page.getByTestId('open-preferences-btn')).toContainText('1');
    // Live GPS should take effect without being overwritten by saved default landmark
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('目前位置', {
      timeout: 10_000,
    });

    // Verify localStorage NEVER persisted the GPS coordinates
    const storageAfterGps = await page.evaluate(() => {
      const dump: Record<string, string | null> = {};
      for (const key of Object.keys(window.localStorage)) {
        dump[key] = window.localStorage.getItem(key);
      }
      return JSON.stringify(dump);
    });
    expect(storageAfterGps).not.toContain('23.5625');
    expect(storageAfterGps).not.toContain('120.4742');

    // 7. One-click clear removes preference key completely and resets theme override
    await page.getByTestId('open-preferences-btn').click();
    await page.getByTestId('prefs-clear-all-btn').click();
    await page.getByTestId('prefs-clear-all-confirm-btn').click();
    await page.getByTestId('prefs-close-btn').click();

    await expect(page.locator('html')).not.toHaveAttribute('data-theme-override');
    const keysAfterClear = await page.evaluate(() => Object.keys(window.localStorage));
    expect(keysAfterClear).toEqual([]);

    expect(consoleErrors, `Console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });
});
