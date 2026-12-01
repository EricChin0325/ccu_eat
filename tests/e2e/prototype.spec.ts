import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR ?? '';

async function maybeSaveScreenshot(page: Page, filename: string): Promise<void> {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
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

async function waitForMapCanvasOrFallback(page: Page): Promise<'ready' | 'unavailable'> {
  const shell = page.getByTestId('campus-map-shell');
  await expect(shell).toBeVisible();
  await expect
    .poll(
      async () => {
        const status = await shell.getAttribute('data-map-status');
        return status === 'ready' || status === 'unavailable' ? status : 'pending';
      },
      { timeout: 25_000, intervals: [300, 500, 1000] },
    )
    .not.toBe('pending');

  const finalStatus = await shell.getAttribute('data-map-status');
  return finalStatus === 'ready' ? 'ready' : 'unavailable';
}

test.describe('CCU Eats Phase C Prototype E2E', () => {
  test('desktop 1280px: vector map load, pan/zoom, bi-directional sync, 3 modes, state preservation, light/dark, detail subroute & basic perf', async ({
    page,
    browserName,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');

    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('restaurant-list')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Basic navigation performance measurement
    const perf = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as
        PerformanceNavigationTiming | undefined;
      return {
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        loadMs: nav ? Math.round(nav.loadEventEnd) : null,
      };
    });
    expect(perf.domContentLoadedMs).not.toBeNull();

    const mapStatus = await waitForMapCanvasOrFallback(page);
    expect(mapStatus, `[${browserName}] expected OpenFreeMap vector map to become ready`).toBe(
      'ready',
    );

    // Verify mandatory OpenFreeMap / OpenMapTiles / OpenStreetMap attribution is visible
    const attrib = page.locator('.maplibregl-ctrl-attrib');
    await expect(attrib).toBeVisible();
    await expect(attrib).toContainText('OpenStreetMap');
    await expect(attrib).toContainText('OpenMapTiles');
    await expect(attrib).toContainText('OpenFreeMap');

    // Verify map pan (drag) & zoom button change camera coordinates
    const mapShell = page.getByTestId('campus-map-shell');
    const initialCenter = await mapShell.getAttribute('data-map-center');
    const initialZoom = Number(await mapShell.getAttribute('data-map-zoom'));

    const canvas = page.locator('.maplibregl-canvas');
    const canvasBox = await canvas.boundingBox();
    expect(canvasBox).not.toBeNull();
    if (canvasBox) {
      await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        canvasBox.x + canvasBox.width / 2 + 110,
        canvasBox.y + canvasBox.height / 2 + 70,
        { steps: 8 },
      );
      await page.mouse.up();
    }

    await expect
      .poll(async () => mapShell.getAttribute('data-map-center'), { timeout: 5_000 })
      .not.toBe(initialCenter);

    await page.locator('.maplibregl-ctrl-zoom-in').click();
    await expect
      .poll(async () => Number(await mapShell.getAttribute('data-map-zoom')), { timeout: 5_000 })
      .toBeGreaterThan(initialZoom);

    // Bi-directional sync: List -> Map
    await page.getByTestId('restaurant-card-mock-ccu-001').click();
    await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬快餐便當 A');
    await expect(page.getByTestId('map-marker-mock-ccu-001')).toHaveAttribute(
      'data-selected',
      'true',
    );

    if (browserName === 'chromium') {
      await page.waitForTimeout(550);
      await maybeSaveScreenshot(page, 'desktop-1280-split-light.png');
    }

    // Bi-directional sync: Map Marker -> List (mock-ccu-002 is directly adjacent to mock-ccu-001 in viewport)
    await page.getByTestId('map-marker-mock-ccu-002').click();
    await expect(page.getByTestId('restaurant-card-mock-ccu-002')).toHaveAttribute(
      'data-selected',
      'true',
    );
    await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬麵食館 B');

    // Record camera state before mode switches & dark theme switch
    await page.waitForTimeout(450);
    const savedCenter = await mapShell.getAttribute('data-map-center');
    const savedZoom = await mapShell.getAttribute('data-map-zoom');

    // Switch to Dark Mode and verify theme & state preservation
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(mapShell).toHaveAttribute('data-map-theme', 'dark');
    await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬麵食館 B');
    await expect(mapShell).toHaveAttribute('data-map-center', savedCenter ?? '');

    if (browserName === 'chromium') {
      await page.waitForTimeout(700);
      await maybeSaveScreenshot(page, 'desktop-1280-split-dark.png');
    }

    // Switch back to light for mode screenshots, test 3 modes + hidden -> re-shown map canvas
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Mode 1 -> List (hides map)
    await page.getByTestId('mode-btn-list').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    await expect(page.getByTestId('map-pane')).toBeHidden();
    await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬麵食館 B');
    await assertNoHorizontalOverflow(page);
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'desktop-1280-list.png');
    }

    // Mode 2 -> Fullscreen Map (re-shows hidden map; verify canvas dimensions & preserved viewport/selection)
    await page.getByTestId('mode-btn-map').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');
    await expect(page.getByTestId('map-pane')).toBeVisible();
    await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬麵食館 B');
    await expect(mapShell).toHaveAttribute('data-map-center', savedCenter ?? '');
    await expect(mapShell).toHaveAttribute('data-map-zoom', savedZoom ?? '');

    const reshownBox = await canvas.boundingBox();
    expect(reshownBox?.width ?? 0).toBeGreaterThan(800);
    expect(reshownBox?.height ?? 0).toBeGreaterThan(400);
    await assertNoHorizontalOverflow(page);
    if (browserName === 'chromium') {
      await page.waitForTimeout(500);
      await maybeSaveScreenshot(page, 'desktop-1280-map.png');
    }

    console.log(
      `[perf:${browserName}] domContentLoaded=${perf.domContentLoadedMs}ms load=${perf.loadMs}ms`,
    );

    // Unknown/missing data entry check + SPA sub-route navigation & refresh
    await page.getByTestId('mode-btn-split').click();
    await page.getByTestId('restaurant-card-mock-ccu-006').click();
    await expect(page.getByTestId('quick-preview-card')).toContainText('價位待查證');
    await expect(page.getByTestId('quick-preview-card')).toContainText('營業時間待查證');

    await page.getByTestId('quick-preview-detail-link').click();
    await expect(page).toHaveURL(/\/restaurant\/mock-partial-unknown$/);
    await expect(page.getByTestId('restaurant-detail-page')).toContainText(
      '[測試] 欄位缺漏容錯店 F',
    );

    // Direct refresh on SPA sub-route
    await page.reload();
    await expect(page.getByTestId('restaurant-detail-page')).toContainText(
      '[測試] 欄位缺漏容錯店 F',
    );
    await expect(page.getByTestId('restaurant-detail-page')).toContainText('待查證');

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  });

  for (const vp of [
    { width: 375, height: 812, label: '375' },
    { width: 390, height: 844, label: '390' },
    { width: 430, height: 932, label: '430' },
  ]) {
    test(`mobile ${vp.label}px: zero overflow, touch-friendly controls, modes & light/dark`, async ({
      browser,
      browserName,
    }) => {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: true,
        isMobile: true,
        colorScheme: 'light',
      });
      const page = await context.newPage();

      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.goto('/');
      await expect(page.getByTestId('home-page')).toBeVisible();
      await waitForMapCanvasOrFallback(page);
      await assertNoHorizontalOverflow(page);

      // Tap restaurant card via touch
      await page.getByTestId('restaurant-card-mock-ccu-003').tap();
      await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬校內餐飲 C');
      await assertNoHorizontalOverflow(page);

      if (browserName === 'chromium' && vp.label === '375') {
        await page.waitForTimeout(550);
        await maybeSaveScreenshot(page, 'mobile-375-split-light.png');

        await page.emulateMedia({ colorScheme: 'dark' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        await page.waitForTimeout(700);
        await maybeSaveScreenshot(page, 'mobile-375-split-dark.png');
        await page.emulateMedia({ colorScheme: 'light' });
      }

      // Switch through all 3 modes on mobile with tap
      await page.getByTestId('mode-btn-map').tap();
      await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');
      await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬校內餐飲 C');
      await assertNoHorizontalOverflow(page);

      if (browserName === 'chromium' && vp.label === '390') {
        await page.waitForTimeout(550);
        await maybeSaveScreenshot(page, 'mobile-390-map.png');
      }

      await page.getByTestId('mode-btn-list').tap();
      await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
      await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬校內餐飲 C');
      await assertNoHorizontalOverflow(page);

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
      await context.close();
    });
  }

  test('map tile/style failure fallback & recovery retry while keeping restaurant list usable', async ({
    page,
    browserName,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 430, height: 932 });
    let shouldBlockMap = true;
    await page.route('https://tiles.openfreemap.org/**', (route) => {
      if (shouldBlockMap) {
        return route.abort('failed');
      }
      return route.continue();
    });

    await page.goto('/');

    // Map enters unavailable fallback without crashing
    await expect(page.getByTestId('map-fallback-overlay')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('restaurant-list')).toBeVisible();

    // User can still browse & select restaurants seamlessly
    await page.getByTestId('restaurant-card-mock-ccu-002').click();
    await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬麵食館 B');
    await assertNoHorizontalOverflow(page);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'mobile-430-map-fallback.png');
    }

    // Unblock OpenFreeMap and trigger retry -> map recovers cleanly
    shouldBlockMap = false;
    await page.getByTestId('map-retry-btn').click();
    const recoveredStatus = await waitForMapCanvasOrFallback(page);
    expect(recoveredStatus).toBe('ready');
    await expect(page.getByTestId('map-fallback-overlay')).toBeHidden();

    expect(pageErrors).toEqual([]);
  });

  test('WebGL unsupported fallback keeps restaurant list 100% operational', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        contextId: string,
        ...args: unknown[]
      ): RenderingContext | null {
        if (contextId === 'webgl' || contextId === 'webgl2' || contextId === 'experimental-webgl') {
          return null;
        }
        return original.apply(this, [contextId, ...args] as Parameters<typeof original>);
      } as typeof original;
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    await expect(page.getByTestId('map-fallback-overlay')).toBeVisible();
    await expect(page.getByTestId('map-fallback-overlay')).toContainText('WebGL');
    await expect(page.getByTestId('restaurant-list')).toBeVisible();

    // Switching to list mode via fallback CTA works cleanly
    await page.getByTestId('map-fallback-list-btn').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    await page.getByTestId('restaurant-card-mock-ccu-005').click();
    await expect(page.getByTestId('quick-preview-card')).toContainText('[測試] 模擬輕食咖啡 E');

    expect(pageErrors).toEqual([]);
  });
});
