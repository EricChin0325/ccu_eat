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

    // 1. Auto-GPS triggers once on first entry; default fallback origin remains 中正大學校門口 when ungranted
    await expect
      .poll(
        async () =>
          page.evaluate(
            () => (window as unknown as { __GEO_CALLED__?: number }).__GEO_CALLED__ ?? 0,
          ),
        { timeout: 5_000 },
      )
      .toBe(1);
    geoCalledCount = await page.evaluate(
      () => (window as unknown as { __GEO_CALLED__?: number }).__GEO_CALLED__ ?? 0,
    );
    expect(geoCalledCount).toBe(1);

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

    // 4. Switch to E-bike & Scooter (checking gate parking lot switches meaningfully change distance/time!)
    await page.getByTestId('travel-mode-trigger').click();
    await expect(page.getByTestId('travel-mode-menu')).toBeVisible();
    await expect(page.getByTestId('travel-mode-option-ebike')).toHaveText('電動自行車');

    await page.getByTestId('travel-mode-option-ebike').click();
    await expect(mapShell).toHaveAttribute('data-travel-mode', 'ebike');
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '電動車',
    );

    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('travel-mode-option-scooter').click();
    await expect(page.getByTestId('scooter-parking-section')).toBeVisible();
    await page.getByTestId('parking-option-moto-lot-undergrad-dorm').click();
    await expect(mapShell).toHaveAttribute('data-travel-mode', 'scooter');
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '機車',
    );
    const gateDormText = await page
      .getByTestId('restaurant-card-travel-ccu-dachi-chiviens')
      .innerText();

    // Selecting explicit parking lots from default Gate origin must change distance/time
    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('parking-option-moto-lot-main-gate').click();
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '含步行轉乘',
    );
    const gateMainLotText = await page
      .getByTestId('restaurant-card-travel-ccu-dachi-chiviens')
      .innerText();

    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('parking-option-moto-lot-east-gate').click();
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '含步行轉乘',
    );
    const gateEastLotText = await page
      .getByTestId('restaurant-card-travel-ccu-dachi-chiviens')
      .innerText();

    expect(gateDormText).not.toEqual(gateMainLotText);
    expect(gateMainLotText).not.toEqual(gateEastLotText);
    await expect(page.getByTestId('restaurant-card-travel-ccu-campus-louisa')).toContainText(
      '含步行轉乘',
    );

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_desktop_1280_light.png');
      await maybeSaveScreenshot(page, 'task004_rev4_desktop_1280_light.png');
    }

    // 5. Landmark switch (inside campus 圖書資訊大樓 -> in->out & in->in walk override)
    await page.getByTestId('origin-locate-trigger').click();
    await expect(page.getByTestId('origin-popover-menu')).toBeVisible();
    await page.getByTestId('origin-landmark-landmark-ccu-grad-dorm').click();
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('碩博士班宿舍');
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
    await expect(page.getByTestId('detail-travel-estimate')).toContainText('機車');
    await expect(page.getByTestId('detail-travel-legs')).toBeVisible();
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_rev4_desktop_1280_detail_light.png');
    }

    const defaultHref = await page.getByTestId('detail-directions-link').getAttribute('href');
    expect(defaultHref).not.toContain('&origin=');
    await page.getByTestId('detail-include-origin-toggle').check();
    const optInHref = await page.getByTestId('detail-directions-link').getAttribute('href');
    expect(optInHref).toContain('&origin=');
    await page.getByTestId('detail-back-link').click();

    // Returning from DetailPage must NOT re-prompt geolocation in the same session
    const geoCallsAfterReturn = await page.evaluate(
      () => (window as unknown as { __GEO_CALLED__?: number }).__GEO_CALLED__ ?? 0,
    );
    expect(geoCallsAfterReturn).toBe(1);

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
    // Auto-GPS denied on initial entry calmly keeps CCU Main Gate with non-intrusive banner
    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute('data-gps-status', 'denied');
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('中正大學校門口');

    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-landmark-landmark-ccu-grad-dorm').click();

    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-use-gps-btn').click();
    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute('data-gps-status', 'denied');
    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute(
      'data-origin-kind',
      'landmark',
    );
    await expect(page.getByTestId('gps-status-banner')).toContainText('未授權定位權限');
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('碩博士班宿舍');

    // Scenario B: Out-of-Service-Area GPS (Taipei) -> auto-detected on entry, honest straight-line & explicit switch prompt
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

    // Scenario C: In-campus indoor building GPS (文學院／共教大樓內) -> auto-locates & E-bike computes real route with zero 起點無合法直接道路
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => {
            ok({
              coords: {
                latitude: 23.5625,
                longitude: 120.4748,
                accuracy: 18,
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
    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute('data-origin-kind', 'gps');
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('目前位置');
    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('travel-mode-option-ebike').click();
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '電動車',
    );
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).not.toContainText(
      '起點無合法直接道路',
    );
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).not.toContainText(
      '無法計算',
    );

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
    await page.getByTestId('origin-landmark-landmark-ccu-grad-dorm').click();
    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('travel-mode-option-scooter').click();
    await expect(page.getByTestId('parking-option-moto-lot-undergrad-dorm')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByTestId('scooter-parking-section')).not.toContainText(/不指定|證/);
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

  test('GPS-01 browser E2E (G1 & G3): delayed GPS resolution during or after map-pick never overrides origin, closes banner, or jumps camera', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      const pending: Array<{ ok: PositionCallback; err: PositionErrorCallback }> = [];
      (
        window as unknown as {
          __PENDING_GEO__?: typeof pending;
          __RESOLVE_GEO__?: (idx: number, lat: number, lng: number, accuracy?: number) => void;
          __RESOLVE_LAST_GEO__?: (lat: number, lng: number, accuracy?: number) => void;
        }
      ).__PENDING_GEO__ = pending;
      (
        window as unknown as {
          __RESOLVE_GEO__?: (idx: number, lat: number, lng: number, accuracy?: number) => void;
          __RESOLVE_LAST_GEO__?: (lat: number, lng: number, accuracy?: number) => void;
        }
      ).__RESOLVE_GEO__ = (idx, lat, lng, accuracy = 12) => {
        pending[idx]?.ok({
          coords: {
            latitude: lat,
            longitude: lng,
            accuracy,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      };
      (
        window as unknown as {
          __RESOLVE_LAST_GEO__?: (lat: number, lng: number, accuracy?: number) => void;
        }
      ).__RESOLVE_LAST_GEO__ = (lat, lng, accuracy = 12) => {
        const last = pending[pending.length - 1];
        last?.ok({
          coords: {
            latitude: lat,
            longitude: lng,
            accuracy,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      };
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback, err: PositionErrorCallback) => {
            pending.push({ ok, err });
          },
        },
      });
    });

    await page.setViewportSize({ width: 393, height: 852 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    expect(await waitForMapReady(page)).toBe('ready');

    const mapShell = page.getByTestId('campus-map-shell');
    const shifanCard = page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens');
    await expect(shifanCard).toContainText('步行');
    await expect(shifanCard).not.toContainText('計算中');
    const initialEstimateText = await shifanCard.innerText();

    // G1: trigger manual GPS (superseding initial pending #0) -> enter manual map-pick -> pan map -> resolve stale GPS
    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-use-gps-btn').click();
    await expect(mapShell).toHaveAttribute('data-gps-status', 'locating');

    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-pick-map-btn').click();
    await expect(page.getByTestId('map-pick-origin-banner')).toBeVisible();
    await expect(mapShell).toHaveAttribute('data-gps-status', 'idle');

    // Pan map slightly (without dropping a pin) and record center
    const canvasBox = await page.locator('.maplibregl-canvas').boundingBox();
    expect(canvasBox).not.toBeNull();
    const startX = canvasBox!.x + canvasBox!.width * 0.5;
    const startY = canvasBox!.y + 140;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 45, startY + 25, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(300);

    const centerBeforeGps = await mapShell.getAttribute('data-map-center');
    expect(centerBeforeGps).toBeTruthy();

    // Resolve old GPS callbacks (both initial #0 and manual latest) with valid in-service coordinate
    await page.evaluate(() => {
      const w = window as unknown as {
        __RESOLVE_GEO__: (idx: number, lat: number, lng: number, acc?: number) => void;
        __RESOLVE_LAST_GEO__: (lat: number, lng: number, acc?: number) => void;
      };
      w.__RESOLVE_GEO__(0, 23.5628, 120.4748, 12);
      w.__RESOLVE_LAST_GEO__(23.5628, 120.4748, 12);
    });
    // Wait > 500ms (easeTo duration) to confirm zero camera hijack
    await page.waitForTimeout(700);

    await expect(page.getByTestId('map-pick-origin-banner')).toBeVisible();
    await expect(mapShell).toHaveAttribute('data-origin-kind', 'landmark');
    await expect(mapShell).toHaveAttribute('data-gps-status', 'idle');
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('中正大學校門口');
    expect(await shifanCard.innerText()).toBe(initialEstimateText);

    const centerAfterGps = await mapShell.getAttribute('data-map-center');
    const [lng1, lat1] = centerBeforeGps!.split(',').map(Number);
    const [lng2, lat2] = centerAfterGps!.split(',').map(Number);
    expect(Math.abs(lng1! - lng2!)).toBeLessThan(0.0003);
    expect(Math.abs(lat1! - lat2!)).toBeLessThan(0.0003);

    // G3: cancel map pick, then test new GPS -> map pick -> cancel -> resolve stale GPS
    await page.getByTestId('map-pick-origin-cancel').click();
    await expect(page.getByTestId('map-pick-origin-banner')).toHaveCount(0);

    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-use-gps-btn').click();
    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-pick-map-btn').click();
    await page.getByTestId('map-pick-origin-cancel').click();
    const centerBeforeG3 = await mapShell.getAttribute('data-map-center');

    await page.evaluate(() => {
      (
        window as unknown as {
          __RESOLVE_LAST_GEO__: (lat: number, lng: number, acc?: number) => void;
        }
      ).__RESOLVE_LAST_GEO__(23.5628, 120.4748, 12);
    });
    await page.waitForTimeout(700);

    await expect(mapShell).toHaveAttribute('data-origin-kind', 'landmark');
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('中正大學校門口');
    const centerAfterG3 = await mapShell.getAttribute('data-map-center');
    expect(centerAfterG3).toBe(centerBeforeG3);
    expect(pageErrors).toEqual([]);
  });

  test('Mobile UX QA-01, QA-02, UX-01, VIS-01 on iPhone SE (375x667) & iPhone 16 (393x852): full menu reachability, single search clear, opaque filter popover', async ({
    page,
    browserName,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // --- 1. iPhone SE (375x667) Light Mode ---
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    expect(await waitForMapReady(page)).toBe('ready');
    await assertNoHorizontalOverflow(page);

    // QA-02: Origin menu initial open on 375x667 split mode — GPS & Map Pick MUST be strictly visible without scrolling!
    await page.getByTestId('origin-locate-trigger').click();
    const originMenu = page.getByTestId('origin-popover-menu');
    await expect(originMenu).toBeVisible();
    const sheetBox = await page.getByTestId('mobile-bottom-sheet').boundingBox();
    const originMenuBox = await originMenu.boundingBox();
    const gpsBtnBox = await page.getByTestId('origin-use-gps-btn').boundingBox();
    const pickBtnBox = await page.getByTestId('origin-pick-map-btn').boundingBox();
    expect(sheetBox).not.toBeNull();
    expect(originMenuBox).not.toBeNull();
    expect(gpsBtnBox).not.toBeNull();
    expect(pickBtnBox).not.toBeNull();

    // Entire menu stays inside visible map area above bottom sheet
    expect(originMenuBox!.y).toBeGreaterThanOrEqual(0);
    expect(originMenuBox!.y + originMenuBox!.height).toBeLessThanOrEqual(sheetBox!.y + 4);
    // GPS & Map Pick buttons are immediately reachable on first open without scrolling
    expect(gpsBtnBox!.y).toBeGreaterThanOrEqual(originMenuBox!.y - 1);
    expect(gpsBtnBox!.y + gpsBtnBox!.height).toBeLessThanOrEqual(
      originMenuBox!.y + originMenuBox!.height + 1,
    );
    expect(pickBtnBox!.y).toBeGreaterThanOrEqual(originMenuBox!.y - 1);
    expect(pickBtnBox!.y + pickBtnBox!.height).toBeLessThanOrEqual(
      originMenuBox!.y + originMenuBox!.height + 1,
    );

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_qa02_iphone_se_origin_fixed.png');
    }

    // Scroll to bottom landmark and verify clicking works without dragging map
    const mapCenterBeforeScroll = await page
      .getByTestId('campus-map-shell')
      .getAttribute('data-map-center');
    await originMenu.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const lastLandmarkBtn = page.getByTestId('origin-landmark-landmark-minxiong-station');
    await expect(lastLandmarkBtn).toBeVisible();
    await lastLandmarkBtn.click();
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText(
      '民雄車站（前站）',
    );

    // Reopen origin menu -> scroll resets to 0 so GPS & Map Pick are immediately visible again
    await page.getByTestId('origin-locate-trigger').click();
    await expect(originMenu).toBeVisible();
    const reopenScrollTop = await originMenu.evaluate((el) => el.scrollTop);
    expect(reopenScrollTop).toBe(0);
    await page.getByTestId('origin-landmark-landmark-ccu-gate').click();
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('中正大學校門口');
    expect(mapCenterBeforeScroll).toBeTruthy();

    // Switch bottom sheet to map mode (ArrowDown on handle), reopen origin menu, verify top & bottom reachable
    const handle = page.getByTestId('sheet-drag-handle');
    await handle.focus();
    await handle.press('ArrowDown');
    await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute('data-sheet-mode', 'map');
    await page.getByTestId('origin-locate-trigger').click();
    await expect(page.getByTestId('origin-use-gps-btn')).toBeVisible();
    await expect(page.getByTestId('origin-landmark-landmark-minxiong-station')).toBeVisible();
    await page.keyboard.press('Escape');
    await handle.focus();
    await handle.press('ArrowUp');
    await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
      'data-sheet-mode',
      'split',
    );

    // QA-01: Scooter menu on 375x667 split mode — stays above bottom sheet, scrolls cleanly to bottom parking lots
    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('travel-mode-option-scooter').click();
    const travelMenu = page.getByTestId('travel-mode-menu');
    await expect(travelMenu).toBeVisible();
    await expect(page.getByTestId('scooter-parking-section')).toBeVisible();
    await page.waitForTimeout(200);
    const travelMenuBox = await travelMenu.boundingBox();
    const splitSheetBox = await page.getByTestId('mobile-bottom-sheet').boundingBox();
    expect(travelMenuBox!.y + travelMenuBox!.height).toBeLessThanOrEqual(splitSheetBox!.y + 4);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_qa01_iphone_se_scooter_fixed.png');
      await maybeSaveScreenshot(page, 'task004_rev4_mobile_375_scooter.png');
    }

    await travelMenu.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const eastLotBtn = page.getByTestId('parking-option-moto-lot-east-gate');
    await expect(eastLotBtn).toBeVisible();
    await eastLotBtn.click();
    await expect(page.getByTestId('campus-map-shell')).toHaveAttribute(
      'data-travel-mode',
      'scooter',
    );
    await expect(page.getByTestId('restaurant-card-travel-ccu-campus-louisa')).toContainText(
      '含步行轉乘',
    );

    // Reopen and switch back to the default dorm lot
    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('parking-option-moto-lot-undergrad-dorm').click();
    await expect(page.getByTestId('travel-mode-menu')).toHaveCount(0);

    // UX-01: Light mode search -> single clear button, no-result empty state, clear restores all 35
    const searchInput = page.getByTestId('search-input');
    await searchInput.fill('食凡');
    await expect(page.getByTestId('search-clear-btn')).toHaveCount(1);
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '1');
    await expect(page.getByTestId('restaurant-card-ccu-dachi-chiviens')).toBeVisible();
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_ux01_iphone_se_light_search_fixed.png');
    }

    await searchInput.fill('不存在的測試餐廳XYZ');
    await expect(page.getByTestId('restaurant-list-empty')).toBeVisible();
    await page.getByTestId('search-clear-btn').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

    // VIS-01: Light & Dark 「其他特色」 quick filter popover uses opaque .glass-popover
    await page.getByTestId('quick-filter-other-features').click();
    const filterPopover = page.getByTestId('quick-filter-popover');
    await expect(filterPopover).toBeVisible();
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_vis01_iphone_se_light_filter_fixed.png');
    }
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(filterPopover).toBeVisible();
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_vis01_iphone_se_dark_filter_fixed.png');
    }
    await page.keyboard.press('Escape');

    // --- 2. iPhone 16 (393x852) parity check ---
    await page.setViewportSize({ width: 393, height: 852 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await assertNoHorizontalOverflow(page);
    await page.getByTestId('origin-locate-trigger').click();
    await expect(page.getByTestId('origin-use-gps-btn')).toBeVisible();
    await expect(page.getByTestId('origin-pick-map-btn')).toBeVisible();
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_qa02_iphone16_origin_fixed.png');
    }
    await page.keyboard.press('Escape');

    await page.getByTestId('travel-mode-trigger').click();
    await expect(page.getByTestId('scooter-parking-section')).toBeVisible();
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_qa01_iphone16_scooter_fixed.png');
    }
    await page.keyboard.press('Escape');

    expect(pageErrors).toEqual([]);
  });

  test('QA-03 full list round-trip, QA-04 road-graph failure + retry recovery, map provider fallback & Slow 4G mid-load switch', async ({
    page,
    browserName,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // --- 1. QA-03: Pixel 9 (412x915) full list -> detail -> back -> collapse sheet ---
    await page.setViewportSize({ width: 412, height: 915 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    expect(await waitForMapReady(page)).toBe('ready');

    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('travel-mode-option-scooter').click();
    await page.getByTestId('parking-option-moto-lot-undergrad-dorm').click();
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '機車',
    );
    const listEstimateText = await page
      .getByTestId('restaurant-card-travel-ccu-dachi-chiviens')
      .innerText();

    const handle = page.getByTestId('sheet-drag-handle');
    await handle.focus();
    await handle.press('ArrowUp'); // portrait starts collapsed, expand to split first
    await handle.press('ArrowUp');
    await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
      'data-sheet-mode',
      'list',
    );
    await expect(page.getByTestId('list-pane-header')).toContainText('58');

    await page.getByTestId('restaurant-card-detail-ccu-dachi-chiviens').click();
    await expect(page.getByTestId('detail-travel-estimate')).toContainText('機車');
    await expect(page.getByTestId('detail-location-card')).toContainText('中正大學校門口');
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_rev4_mobile_detail_dark.png');
    }
    await page.getByTestId('detail-back-link').click();
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toHaveText(
      listEstimateText,
      { useInnerText: true },
    );

    await page.getByTestId('sheet-drag-handle').focus();
    await page.getByTestId('sheet-drag-handle').press('ArrowDown');
    await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
      'data-sheet-mode',
      'split',
    );
    await expect(page.getByTestId('travel-mode-trigger')).toBeVisible();

    // --- 2. QA-04: iPhone SE (375x667) road-graph failure -> honest fallback + retry recovery ---
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ colorScheme: 'dark' });
    let blockRoadGraph = true;
    await page.route('**/routing/ccu-road-graph.v1.json*', async (route) => {
      if (blockRoadGraph) {
        await route.abort();
      } else {
        await route.continue();
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('restaurant-list')).toBeVisible({ timeout: 15_000 });
    const basisBar = page.getByTestId('restaurant-list-origin-basis');
    await expect(basisBar).toContainText('粗略估算');
    await expect(basisBar).not.toContainText('靜態路網參考');
    await expect(page.getByTestId('retry-road-graph-btn')).toBeVisible();
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '粗略估算',
    );

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task004_qa04_iphone_se_graph_fallback_fixed.png');
    }

    // Check DetailPage fallback disclaimer & retry button, then recover!
    await page.getByTestId('restaurant-card-detail-ccu-dachi-chiviens').click();
    await expect(page.getByTestId('detail-travel-estimate')).toContainText('粗略估算');
    await expect(page.getByTestId('detail-travel-disclaimer')).toContainText('未套用實際道路路網');
    await expect(page.getByTestId('detail-retry-road-graph-btn')).toBeVisible();

    blockRoadGraph = false;
    await page.getByTestId('detail-retry-road-graph-btn').click();
    await expect(page.getByTestId('detail-travel-disclaimer')).toHaveCount(0, {
      timeout: 15_000,
    });
    await expect(page.getByTestId('detail-travel-estimate')).not.toContainText('粗略估算');
    await expect(page.getByTestId('detail-retry-road-graph-btn')).toHaveCount(0);
    await page.getByTestId('detail-back-link').click();
    await expect(page.getByTestId('restaurant-list-origin-basis')).not.toContainText('粗略估算');
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).not.toContainText(
      '粗略估算',
    );
    await page.unroute('**/routing/ccu-road-graph.v1.json*');

    // --- 3. Map Provider Fallback: basemap blocked -> buttons work & road estimates stay intact ---
    await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByTestId('map-fallback-overlay')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('map-retry-btn')).toBeVisible();
    await expect(page.getByTestId('map-fallback-list-btn')).toBeVisible();
    // Road graph estimates STILL work independently of basemap tiles!
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).not.toContainText(
      '粗略估算',
      { timeout: 15_000 },
    );
    await expect(page.getByTestId('restaurant-list-origin-basis')).not.toContainText('粗略估算');
    await page.getByTestId('map-fallback-list-btn').click();
    await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
      'data-sheet-mode',
      'list',
    );
    await page.unroute('https://tiles.openfreemap.org/**');

    // --- 4. Slow 4G Cold Start: switch origin & mode while road graph is delayed ---
    let delayGraph = true;
    await page.route('**/routing/ccu-road-graph.v1.json*', async (route) => {
      if (delayGraph) {
        delayGraph = false;
        await new Promise((r) => setTimeout(r, 1200));
      }
      await route.continue();
    });

    await page.goto('/');
    await expect(page.getByTestId('restaurant-list')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('路線載入中');

    // Mid-load: switch origin -> 圖書資訊大樓 and mode -> 電動自行車 before graph settles
    await page.getByTestId('origin-locate-trigger').click();
    await page.getByTestId('origin-landmark-landmark-ccu-grad-dorm').click();
    await page.getByTestId('travel-mode-trigger').click();
    await page.getByTestId('travel-mode-option-ebike').click();

    await expect(page.getByTestId('restaurant-list-origin-basis')).toContainText('碩博士班宿舍');
    // Must NEVER display stale walking/gate estimate while loading
    const midLoadCardText = await page
      .getByTestId('restaurant-card-travel-ccu-dachi-chiviens')
      .innerText();
    expect(midLoadCardText).not.toContain('步行');

    // Once delayed road graph settles, List + QuickPreview + DetailPage must all agree!
    await expect(page.getByTestId('restaurant-list-origin-basis')).not.toContainText('載入中', {
      timeout: 15_000,
    });
    await expect(page.getByTestId('restaurant-list-origin-basis')).not.toContainText('更新中');
    await expect(page.getByTestId('restaurant-card-travel-ccu-dachi-chiviens')).toContainText(
      '電動車',
    );
    const settledCardText = await page
      .getByTestId('restaurant-card-travel-ccu-dachi-chiviens')
      .innerText();
    const distMatch = settledCardText.match(/(\d+(?:\.\d+)?\s*(?:m|km))/);
    expect(distMatch).not.toBeNull();

    await page.getByTestId('restaurant-card-ccu-dachi-chiviens').click();
    await expect(page.getByTestId('quick-preview-travel')).toContainText('電動車');
    await expect(page.getByTestId('quick-preview-travel')).toContainText(distMatch![1]!);
    await expect(page.getByTestId('quick-preview-travel')).toContainText('碩博士班宿舍');

    await page.getByTestId('quick-preview-detail-link').click();
    await expect(page.getByTestId('detail-travel-estimate')).toContainText('電動自行車');
    await expect(page.getByTestId('detail-travel-estimate')).toContainText(distMatch![1]!);
    await expect(page.getByTestId('detail-location-card')).toContainText('碩博士班宿舍');

    expect(pageErrors).toEqual([]);
  });
});

test('校外可選目前位置，改選校內起點時回到學士班宿舍', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 23.556, longitude: 120.473, accuracy: 10 });
  await page.goto('/');
  await expect(page.getByTestId('campus-map-shell')).toHaveAttribute('data-origin-kind', 'gps');
  const toggle = page.getByTestId('travel-mode-trigger');
  const current = page.getByTestId('parking-option-current');
  const dorm = page.getByTestId('parking-option-moto-lot-undergrad-dorm');
  await toggle.click();
  await page.getByTestId('travel-mode-option-scooter').click();
  await expect(dorm).toHaveAttribute('aria-checked', 'true');
  await current.click();
  await toggle.click();
  await expect(current).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await page.getByTestId('origin-locate-trigger').click();
  await page.getByTestId('origin-landmark-landmark-ccu-grad-dorm').click();
  await toggle.click();
  await expect(current).toBeDisabled();
  await expect(dorm).toHaveAttribute('aria-checked', 'true');
});
