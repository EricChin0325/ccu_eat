import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR ?? '';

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

test.describe('CCU Eats Task 004 — Origin Selection, Road Graph Routing & Multi-Modal Estimates', () => {
  test('desktop 1280px light/dark: Scheme B layout, bottom-right zoom above locate, landmark + manual map pick, 3 modes, scooter parking, sorting, detail opt-in & zero localStorage persistence', async ({
    page,
    browserName,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    let geoCalledCount = 0;

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.addInitScript(() => {
      const geo = navigator.geolocation;
      if (geo) {
        const orig = geo.getCurrentPosition.bind(geo);
        geo.getCurrentPosition = (...args) => {
          (window as unknown as { __GEO_CALLED__?: number }).__GEO_CALLED__ =
            ((window as unknown as { __GEO_CALLED__?: number }).__GEO_CALLED__ ?? 0) + 1;
          return orig(...args);
        };
      }
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');

    const mapStatus = await waitForMapReady(page);
    expect(mapStatus, 'Desktop MapLibre should initialize cleanly').toBe('ready');
    await assertNoHorizontalOverflow(page);

    // 1. No auto GPS prompt on initial load, default origin = 中正大學校門口
    geoCalledCount = await page.evaluate(
      () => (window as unknown as { __GEO_CALLED__?: number }).__GEO_CALLED__ ?? 0,
    );
    expect(geoCalledCount).toBe(0);

    const mapShell = page.getByTestId('campus-map-shell');
    await expect(mapShell).toHaveAttribute('data-origin-kind', 'landmark');
    await expect(mapShell).toHaveAttribute('data-travel-mode', 'walking');
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('中正大學校門口');

    // 2. Scheme B top horizontal alignment: zone-dropdown-trigger (left) vs travel-mode-trigger (right)
    const zoneBox = await page.getByTestId('zone-dropdown-trigger').boundingBox();
    const travelBox = await page.getByTestId('travel-mode-trigger').boundingBox();
    expect(zoneBox).not.toBeNull();
    expect(travelBox).not.toBeNull();
    expect(Math.abs(zoneBox!.y - travelBox!.y)).toBeLessThanOrEqual(4);
    expect(zoneBox!.x + zoneBox!.width).toBeLessThan(travelBox!.x);
    await expect(page.getByTestId('travel-mode-menu')).toHaveCount(0);

    // 3. Desktop zoom +/- controls live at bottom-right ABOVE locate button & attribution
    const zoomInBox = await page.locator('.maplibregl-ctrl-zoom-in').boundingBox();
    const locateBox = await page.getByTestId('origin-locate-trigger').boundingBox();
    expect(zoomInBox).not.toBeNull();
    expect(locateBox).not.toBeNull();
    expect(zoomInBox!.y + zoomInBox!.height).toBeLessThanOrEqual(locateBox!.y + 2);

    // Wait for static road graph to settle and show real OSM road distance on cards
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '步行',
    );
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).not.toContainText(
      '計算中',
    );

    // 4. Switch to E-bike & Scooter (checking parking selector & Louisa walk override)
    await page.getByTestId('travel-mode-trigger').click();
    await expect(page.getByTestId('travel-mode-menu')).toBeVisible();
    await expect(page.getByTestId('travel-mode-menu')).toContainText('紅磚道');

    await page.getByTestId('travel-mode-option-ebike').click();
    await expect(mapShell).toHaveAttribute('data-travel-mode', 'ebike');
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '電動車',
    );

    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('travel-mode-option-scooter').click();
    await expect(page.getByTestId('scooter-parking-section')).toBeVisible();
    await page.getByTestId('parking-option-moto-lot-east-gate').click();
    await expect(mapShell).toHaveAttribute('data-travel-mode', 'scooter');
    // Gate (outside interior) -> 食凡 uses road_network; -> Louisa uses out->in multimodal
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '機車',
    );
    await expect(page.getByTestId('restaurant-card-travel-ccu-campus-louisa')).toContainText(
      '含步行轉乘',
    );

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_desktop_1280_light.png');
    }

    // 5. Landmark switch (inside campus 圖書資訊大樓 -> in->out & in->in walk override)
    await page.getByTestId('origin-locate-trigger').click();
    await expect(page.getByTestId('origin-popover-menu')).toBeVisible();
    await page.getByTestId('origin-landmark-landmark-ccu-library').click();
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('圖書資訊大樓');
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '含步行轉乘',
    );
    await expect(page.getByTestId('restaurant-card-travel-ccu-campus-louisa')).toContainText(
      '校內禁行機車',
    );

    // 6. QuickPreview + Detail page opt-in Google Maps origin & multimodal legs breakdown
    await page.getByTestId('restaurant-card-ccu-dachi-chiviens').click();
    await expect(page.getByTestId('quick-preview-travel')).toContainText('含步行轉乘');
    await page.getByTestId('quick-preview-detail-link').click();
    await expect(page.getByTestId('detail-travel-estimate')).toContainText('機車估計');
    await expect(page.getByTestId('detail-travel-legs')).toBeVisible();

    const defaultHref = await page.getByTestId('detail-directions-link').getAttribute('href');
    expect(defaultHref).not.toContain('&origin=');
    await page.getByTestId('detail-include-origin-toggle').check();
    const optInHref = await page.getByTestId('detail-directions-link').getAttribute('href');
    expect(optInHref).toContain('&origin=');
    await page.getByTestId('detail-back-link').click();

    // 7. Manual map-click origin picking & Distance sorting via FilterModal
    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-pick-map-btn').click();
    await expect(page.getByTestId('map-pick-origin-banner')).toBeVisible();
    const canvasBox = await page.locator('.maplibregl-canvas').boundingBox();
    expect(canvasBox).not.toBeNull();
    await page.mouse.click(
      canvasBox!.x + canvasBox!.width * 0.55,
      canvasBox!.y + canvasBox!.height * 0.5,
    );
    await expect(mapShell).toHaveAttribute('data-origin-kind', 'manual_map');
    await expect(page.getByTestId('map-pick-origin-banner')).toHaveCount(0);

    await page.getByTestId('open-filter-modal-btn').click();
    await page.getByTestId('filter-sort-distance_asc').click();
    await page.getByTestId('filter-modal-apply-btn').click();
    await expect(page.getByTestId('restaurant-list')).toBeVisible();

    // 8. Dark mode contrast check + screenshot + zero localStorage
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(mapShell).toHaveAttribute('data-map-theme', 'dark');
    await page.waitForTimeout(400);
    await assertNoHorizontalOverflow(page);
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_desktop_1280_dark.png');
    }

    const storageKeys = await page.evaluate(() => Object.keys(localStorage));
    expect(storageKeys).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  for (const width of [375, 390, 430] as const) {
    test(`mobile ${width}px: clean Scheme B top alignment, zero zoom buttons, zero overflow & quick preview travel`, async ({
      page,
      browserName,
    }) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.setViewportSize({ width, height: 812 });
      await page.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' });
      await page.goto('/');

      const status = await waitForMapReady(page);
      expect(status).toBe('ready');
      await assertNoHorizontalOverflow(page);

      // Mobile has ZERO +/- zoom buttons
      await expect(page.locator('.maplibregl-ctrl-zoom-in')).toHaveCount(0);
      await expect(page.locator('.maplibregl-ctrl-zoom-out')).toHaveCount(0);

      // Top-left Zone selector and Top-right TravelModeSelector on same horizontal line with no overlap
      const zoneBox = await page.getByTestId('zone-dropdown-trigger').boundingBox();
      const travelBox = await page.getByTestId('travel-mode-trigger').boundingBox();
      expect(zoneBox).not.toBeNull();
      expect(travelBox).not.toBeNull();
      expect(Math.abs(zoneBox!.y - travelBox!.y)).toBeLessThanOrEqual(4);
      expect(zoneBox!.x + zoneBox!.width).toBeLessThan(travelBox!.x);

      // Locate button cleanly visible above attribution & bottom sheet
      const locateBox = await page.getByTestId('origin-locate-trigger').boundingBox();
      expect(locateBox).not.toBeNull();
      expect(locateBox!.x + locateBox!.width).toBeLessThanOrEqual(width);

      if (browserName === 'chromium' && width === 375) {
        await maybeSaveScreenshot(page, 'task004_mobile_375_light.png');
      } else if (browserName === 'chromium' && width === 390) {
        await maybeSaveScreenshot(page, 'task004_mobile_390_dark.png');
      }

      // Open TravelModeSelector on mobile without horizontal overflow
      await page.getByTestId('travel-mode-trigger').click();
      await expect(page.getByTestId('travel-mode-menu')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      await page.getByTestId('travel-mode-option-ebike').click();

      // Open QuickPreview and check travel summary
      await page.getByTestId('restaurant-card-ccu-dachi-chiviens').click();
      await expect(page.getByTestId('quick-preview-travel')).toContainText('電動車');

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    });
  }

  test('geolocation scenarios: active GPS, denied permission preserves origin, and out-of-area requires user confirmation', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 800 });

    // Scenario A: Permission Denied (preserves landmark selection cleanly)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) => {
            err({
              code: 1,
              message: 'Denied',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            });
          },
        },
      });
    });

    await page.goto('/');
    await waitForMapReady(page);
    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-landmark-landmark-ccu-library').click();

    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-use-gps-btn').click();
    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute('data-gps-status', 'denied');
    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute(
      'data-origin-kind',
      'landmark',
    );
    await expect(page.getByTestId('gps-status-banner')).toContainText('未授權位置權限');
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('圖書資訊大樓');

    // Scenario B: Out-of-Service-Area GPS (Taipei) -> honest straight-line & explicit switch prompt
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            ok({
              coords: {
                latitude: 25.0478,
                longitude: 121.517,
                accuracy: 25,
                altitude: null,
                altitudeAccuracy: null,
                heading: null,
                speed: null,
                toJSON: () => ({}),
              },
              timestamp: Date.now(),
              toJSON: () => ({}),
            });
          },
        },
      });
    });

    await page.goto('/');
    await waitForMapReady(page);
    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-use-gps-btn').click();

    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute('data-origin-kind', 'gps');
    await expect(page.getByTestId('out-of-area-banner')).toBeVisible();
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '僅直線參考',
    );
    await page.getByTestId('out-of-area-switch-gate-btn').click();
    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute(
      'data-origin-kind',
      'landmark',
    );
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('中正大學校門口');

    expect(pageErrors).toEqual([]);
  });

  test('degradation: static road graph fetch failure still loads stores and falls back honestly to rough_estimate', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/routing/ccu-road-graph.v1.json*', (route) => route.abort());
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    await expect(page.getByTestId('restaurant-list')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '粗略估算',
    );

    // Switch origin to Library + scooter mode -> fallback must reflect parking lot changes honestly
    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-landmark-landmark-ccu-library').click();
    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('travel-mode-option-scooter').click();
    await expect(page.getByTestId('parking-option-auto')).toContainText('暫設 X/Y/Z 通用區');
    await expect(page.getByTestId('restaurant-card-travel-ccu-campus-louisa')).toContainText(
      '粗略估算（校內改計步行）',
    );

    await page.getByTestId('parking-option-moto-lot-east-gate').click();
    const eastText = await page
      .getByTestId('restaurant-card-travel-ccu-dachi-chiviens')
      .innerText();

    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('parking-option-moto-lot-undergrad-dorm').click();
    const dormText = await page
      .getByTestId('restaurant-card-travel-ccu-dachi-chiviens')
      .innerText();
    expect(eastText).not.toEqual(dormText);

    expect(pageErrors).toEqual([]);
  });
});
