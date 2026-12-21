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

async function waitForMapCanvasOrFallback(page: Page): Promise<'ready' | 'unavailable'> {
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

  const finalStatus = await shell.getAttribute('data-map-status');
  return finalStatus === 'ready' ? 'ready' : 'unavailable';
}

async function waitForMapIdle(page: Page): Promise<void> {
  const shell = page.getByTestId('campus-map-shell');
  await expect
    .poll(async () => shell.getAttribute('data-map-idle'), {
      timeout: 20_000,
      intervals: [250, 500, 1000],
    })
    .toBe('true');
}

function mercatorY(lat: number): number {
  const sin = Math.sin((lat * Math.PI) / 180);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}

async function projectLngLatToCanvasPoint(
  page: Page,
  lng: number,
  lat: number,
): Promise<{ x: number; y: number }> {
  const boundsAttr = await page.getByTestId('campus-map-shell').getAttribute('data-map-bounds');
  expect(boundsAttr, 'Expected data-map-bounds attribute on campus-map-shell').toBeTruthy();

  const [west, south, east, north] = (boundsAttr ?? '').split(',').map(Number);
  const canvasBox = await page.locator('.maplibregl-canvas').boundingBox();
  expect(canvasBox).not.toBeNull();

  const x = canvasBox!.x + ((lng - west!) / (east! - west!)) * canvasBox!.width;
  const y =
    canvasBox!.y +
    ((mercatorY(lat) - mercatorY(north!)) / (mercatorY(south!) - mercatorY(north!))) *
      canvasBox!.height;

  return { x, y };
}

async function dragSheetHandle(page: Page, targetClientY: number, steps = 10): Promise<void> {
  const box = await page.getByTestId('sheet-drag-handle').boundingBox();
  expect(box, 'sheet-drag-handle bounding box missing').not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx, targetClientY, { steps });
  await page.mouse.up();
}

test.describe('CCU Eats E2E (Task 001.2 Regression + Task 002 Production Data & Detail Page)', () => {
  test('desktop 1280px: real restaurants, zone dropdown, adaptive WebGL markers, bi-directional sync, collapsible drawer, dark mode & detail state preservation', async ({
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

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');

    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('restaurant-list')).toBeVisible();
    await expect(page.getByTestId('list-pane-header')).toContainText('58');
    // Production mode shows zero mock warning badges
    await expect(page.getByText('測試原型')).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    const mapStatus = await waitForMapCanvasOrFallback(page);
    expect(mapStatus, `[${browserName}] expected OpenFreeMap vector map to become ready`).toBe(
      'ready',
    );
    await waitForMapIdle(page);

    // Native WebGL symbol layer renderer (zero HTML DOM markers)
    const mapShell = page.getByTestId('campus-map-shell');
    await expect(mapShell).toHaveAttribute('data-map-renderer', 'webgl-symbol-layer');
    expect(await page.locator('.maplibregl-marker').count()).toBe(0);

    // Mandatory OpenFreeMap / OpenMapTiles / OpenStreetMap attribution visible on Desktop
    const attrib = page.locator('.maplibregl-ctrl-attrib');
    await expect(attrib).toBeVisible();
    await expect(attrib).toContainText('OpenStreetMap');
    await expect(attrib).toContainText('OpenMapTiles');
    await expect(attrib).toContainText('OpenFreeMap');

    // 1. Dining Zone Dropdown Navigation: 小吃 -> 中吃 -> 大吃 -> blank-map close -> recenter
    await page.getByTestId('zone-dropdown-trigger').click();
    await expect(page.getByTestId('zone-dropdown-menu')).toBeVisible();
    await expect(page.getByTestId('zone-option-xiaochi')).toContainText('小吃');
    await expect(page.getByTestId('zone-option-zhongchi')).toContainText('中吃');
    await expect(page.getByTestId('zone-option-dachi')).toContainText('大吃');

    // Jump to 小吃
    await page.getByTestId('zone-option-xiaochi').click();
    await expect(page.getByTestId('zone-dropdown-menu')).toBeHidden();
    await expect(page.getByTestId('campus-zone-navigator')).toHaveAttribute(
      'data-active-zone',
      'xiaochi',
    );
    await expect
      .poll(async () => mapShell.getAttribute('data-marker-tier'), { timeout: 6_000 })
      .toBe('detailed');
    await expect
      .poll(async () => Number((await mapShell.getAttribute('data-map-center'))?.split(',')[0]), {
        timeout: 6_000,
      })
      .toBeCloseTo(120.46916, 3);

    // Jump to 中吃
    await page.getByTestId('zone-dropdown-trigger').click();
    await page.getByTestId('zone-option-zhongchi').click();
    await expect
      .poll(async () => Number((await mapShell.getAttribute('data-map-center'))?.split(',')[0]), {
        timeout: 6_000,
      })
      .toBeCloseTo(120.46995, 3);

    // Jump to 大吃
    await page.getByTestId('zone-dropdown-trigger').click();
    await page.getByTestId('zone-option-dachi').click();
    await expect
      .poll(async () => Number((await mapShell.getAttribute('data-map-center'))?.split(',')[0]), {
        timeout: 6_000,
      })
      .toBeCloseTo(120.47172, 3);
    await expect(mapShell).toHaveAttribute('data-marker-tier', 'detailed');

    // Open dropdown then click blank map canvas -> collapses cleanly
    await page.getByTestId('zone-dropdown-trigger').click();
    await expect(page.getByTestId('zone-dropdown-menu')).toBeVisible();
    const canvas = page.locator('.maplibregl-canvas');
    const canvasBox = await canvas.boundingBox();
    expect(canvasBox).not.toBeNull();
    await page.mouse.click(canvasBox!.x + canvasBox!.width - 80, canvasBox!.y + 120);
    await expect(page.getByTestId('zone-dropdown-menu')).toBeHidden();

    // 2. Zoom out to < 14.6 -> switches to simplified icon mode
    for (let i = 0; i < 3; i += 1) {
      await page.locator('.maplibregl-ctrl-zoom-out').click();
      await page.waitForTimeout(300);
    }
    await expect
      .poll(async () => mapShell.getAttribute('data-marker-tier'), { timeout: 6_000 })
      .toBe('icon');

    // Recenter CCU via unified zone dropdown clears active zone
    await page.getByTestId('zone-dropdown-trigger').click();
    await expect(page.getByTestId('zone-dropdown-menu')).toBeVisible();
    await page.getByTestId('map-recenter-btn').click();
    await expect(page.getByTestId('campus-zone-navigator')).toHaveAttribute('data-active-zone', '');

    // Task 002.2.1-B desktop regression: +/- zoom controls remain visible & interactive on desktop
    await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible();
    await expect(page.locator('.maplibregl-ctrl-zoom-out')).toBeVisible();

    // 3. Bi-directional sync with verified real restaurants: List -> Map, then Map WebGL click -> List
    await page.getByTestId('restaurant-card-ccu-dachi-chiviens').click();
    await expect(page.getByTestId('quick-preview-card')).toContainText('食凡');
    await expect(page.getByTestId('quick-preview-card')).not.toContainText('（起點店）');
    // Task 002.2.1-A desktop regression: selecting a restaurant NEVER hides desktop left sidebar
    await expect(page.getByTestId('home-page')).toHaveAttribute(
      'data-sheet-temporarily-hidden',
      'false',
    );
    await expect(page.getByTestId('list-pane')).toBeVisible();
    await expect(mapShell).toHaveAttribute('data-selected-restaurant-id', 'ccu-dachi-chiviens');
    await expect
      .poll(async () => mapShell.getAttribute('data-map-center'), { timeout: 6_000 })
      .toBe('120.47185,23.55475');
    await expect(mapShell).toHaveAttribute('data-marker-tier', 'detailed');
    await waitForMapIdle(page);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task002_2_1_desktop_1280_regression.png');
    }

    // Click 八方雲集 bottom-anchored Bézier teardrop pin on the WebGL canvas ([120.4714502, 23.5553379])
    const markerPtBefore = await projectLngLatToCanvasPoint(page, 120.4714502, 23.5553379);
    await page.mouse.click(markerPtBefore.x, markerPtBefore.y);
    if (await page.getByRole('dialog', { name: '附近餐廳' }).isVisible())
      await page
        .getByRole('dialog', { name: '附近餐廳' })
        .getByRole('button', { name: /八方雲集/ })
        .click();

    await expect(mapShell).toHaveAttribute('data-selected-restaurant-id', 'ccu-dachi-8way', {
      timeout: 5_000,
    });
    await expect(page.getByTestId('restaurant-card-ccu-dachi-8way')).toHaveAttribute(
      'data-selected',
      'true',
    );
    await expect(page.getByTestId('quick-preview-card')).toContainText('八方雲集');
    await expect(page.getByTestId('quick-preview-card')).not.toContainText('（嘉義中大店）');

    await expect
      .poll(async () => mapShell.getAttribute('data-map-center'), { timeout: 6_000 })
      .toContain('120.47145,23.5553');
    await waitForMapIdle(page);
    const savedCenter = await mapShell.getAttribute('data-map-center');
    const savedZoom = await mapShell.getAttribute('data-map-zoom');

    // 4. Dark Mode preservation
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(mapShell).toHaveAttribute('data-map-theme', 'dark');
    await expect(page.getByTestId('quick-preview-card')).toContainText('八方雲集');
    await waitForMapIdle(page);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task002_2_desktop_1280_dark.png');
    }

    await page.emulateMedia({ colorScheme: 'light' });
    await waitForMapIdle(page);

    // 5. Desktop collapsible drawer & fullscreen list mode
    await page.getByTestId('desktop-drawer-toggle').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');
    await expect(page.getByTestId('quick-preview-card')).toContainText('八方雲集');
    await expect(mapShell).toHaveAttribute('data-map-center', savedCenter ?? '');
    await expect(mapShell).toHaveAttribute('data-map-zoom', savedZoom ?? '');
    await assertNoHorizontalOverflow(page);

    await page.getByTestId('desktop-expand-list-btn').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    await expect(page.getByTestId('map-pane')).toBeHidden();
    await assertNoHorizontalOverflow(page);

    await page.getByTestId('desktop-return-map-btn').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');
    await expect(page.getByTestId('map-pane')).toBeVisible();

    // 6. Navigate to complete real restaurant detail page (A-bao) and return -> HomePage state preserved!
    await page.getByTestId('restaurant-card-ccu-zhongchi-abao').click();
    await expect(page.getByTestId('quick-preview-card')).toContainText('A-bao 阿寶早午餐');
    await expect(page.getByTestId('quick-preview-card')).not.toContainText('（民雄中正大學店）');
    await page.getByTestId('quick-preview-detail-link').click();
    await expect(page).toHaveURL(/\/restaurant\/abao-ccu$/);
    await expect(page.getByTestId('restaurant-detail-page')).toBeVisible();
    // Detail page MUST render full official name including full-width parentheses & branch info cleanly
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'A-bao 阿寶早午餐（民雄中正大學店）',
    );
    await expect(page.getByTestId('detail-menu-section')).toContainText('泡菜蛋餅');
    await assertNoHorizontalOverflow(page);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task002-desktop-1280-detail-light.png', true);
    }

    // Return to HomePage -> A-bao selection & split view preserved
    await page.getByTestId('detail-back-link').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');
    await expect(page.getByTestId('quick-preview-card')).toContainText('A-bao 阿寶早午餐');

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
  });

  test('direct detail route avoids loading MapLibre, supports reload, partial data & 404 on mobile 375px', async ({
    browser,
    browserName,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      isMobile: true,
      colorScheme: 'light',
    });
    const page = await context.newPage();

    const requestedUrls: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('request', (req) => requestedUrls.push(req.url()));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Direct visit to complete restaurant detail page (A-bao)
    await page.goto('/restaurant/abao-ccu');
    await expect(page.getByTestId('restaurant-detail-page')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('A-bao 阿寶早午餐');
    await expect(page.getByTestId('opening-status-badge')).toHaveText(/^(營業中|休息中|即將打烊)$/);
    // In-Store Actual Price Policy: zero delivery prices or $0 on detail & menu
    await expect(page.getByTestId('detail-pricing-card')).toContainText('$75–$120');
    await expect(page.getByTestId('detail-pricing-card')).not.toContainText('$55–$110');
    await expect(page.getByTestId('detail-pricing-card')).not.toContainText('外送參考');
    await expect(page.getByTestId('detail-menu-section')).toContainText('$50');
    await expect(page.getByTestId('detail-menu-section')).toContainText('泡菜蛋餅');
    await expect(page.getByTestId('detail-menu-section')).not.toContainText('$55');
    await expect(page.getByTestId('restaurant-detail-page')).not.toContainText('$0');
    await expect(page.getByTestId('detail-opening-hours')).toContainText('06:30–16:00');
    await expect(page.getByTestId('detail-phone-link')).toHaveAttribute('href', 'tel:052720677');

    // Task 002.1-C: Official Google Maps Directions + Business Search links (zero raw lat,lng)
    const abaoDirectionsHref = await page
      .getByTestId('detail-directions-link')
      .getAttribute('href');
    const abaoPlaceHref = await page.getByTestId('detail-external-map-link').getAttribute('href');
    expect(abaoDirectionsHref).toMatch(
      /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/,
    );
    expect(abaoDirectionsHref).not.toMatch(/destination=23\.\d+,120\.\d+/);
    expect(abaoPlaceHref).toMatch(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
    expect(abaoPlaceHref).not.toMatch(/query=23\.\d+,120\.\d+/);
    await assertNoHorizontalOverflow(page);

    // Performance check: direct visit to /restaurant/:slug downloads ZERO maplibre / CampusMap chunks!
    const mapAssetRequests = requestedUrls.filter((u) => /maplibre|CampusMap|openfreemap/i.test(u));
    expect(
      mapAssetRequests,
      `Detail page should not download MapLibre/map chunks, got: ${mapAssetRequests.join(', ')}`,
    ).toEqual([]);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task002_1_detail_nav_mobile.png', true);
    }

    // Dark mode detail page
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await assertNoHorizontalOverflow(page);
    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task002-mobile-375-detail-dark.png', true);
    }
    await page.emulateMedia({ colorScheme: 'light' });

    // 2. 麥香堡 has a confirmed phone. 南方快炒 still has no contact details.
    await page.goto('/restaurant/maixiangbao-ccu');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('麥香堡早午餐');
    await expect(page.getByTestId('detail-pricing-card')).toBeVisible();
    await expect(page.getByTestId('detail-phone-link')).toHaveAttribute('href', 'tel:052723486');
    await expect(page.getByTestId('restaurant-detail-page')).not.toContainText('$0');
    const mxbDirectionsHref = await page.getByTestId('detail-directions-link').getAttribute('href');
    expect(mxbDirectionsHref).toMatch(
      /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/,
    );
    await assertNoHorizontalOverflow(page);

    if (browserName === 'chromium') {
      await maybeSaveScreenshot(page, 'task002-mobile-375-detail-partial-light.png', true);
    }

    await page.goto('/restaurant/nanfang-ccu');
    await expect(page.getByTestId('detail-contact-empty')).toBeVisible();
    await expect(page.getByTestId('detail-phone-link')).toHaveCount(0);

    // 3. Direct reload on cross-midnight restaurant (財哥鹹酥雞) + doorplate/contact conflict badges
    await page.goto('/restaurant/caige-fried-chicken');
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('財哥鹹酥雞');
    await expect(page.getByTestId('detail-opening-hours')).toContainText('18:00–隔日 02:00');
    await expect(page.getByTestId('restaurant-detail-page')).toContainText('升學一街20號');
    const caigeDirectionsHref = await page
      .getByTestId('detail-directions-link')
      .getAttribute('href');
    expect(caigeDirectionsHref).toMatch(
      /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/,
    );
    expect(caigeDirectionsHref).not.toMatch(/destination=23\.\d+,120\.\d+/);
    await assertNoHorizontalOverflow(page);

    // 4. Invalid slug -> clean 404 screen & return home
    await page.goto('/restaurant/non-existent-ccu-slug');
    await expect(page.getByTestId('restaurant-not-found')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    await context.close();
  });

  for (const vp of [
    { width: 375, height: 812, label: '375' },
    { width: 390, height: 844, label: '390' },
    { width: 430, height: 932, label: '430' },
  ]) {
    test(`mobile ${vp.label}px: bottom sheet drag 3 modes, zone dropdown, map pan, zoom-out icon tier, compact attribution, real data & detail return`, async ({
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
      await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
        'data-sheet-mode',
        'map',
      );
      await page.getByTestId('sheet-drag-handle').press('ArrowUp');
      // Task 001.2 regression: no top 3-segment tabs on mobile
      await expect(page.getByTestId('view-mode-switcher')).toHaveCount(0);
      await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
        'data-sheet-mode',
        'split',
      );
      await waitForMapCanvasOrFallback(page);
      await waitForMapIdle(page);
      await assertNoHorizontalOverflow(page);

      const mapShell = page.getByTestId('campus-map-shell');
      await expect(mapShell).toHaveAttribute('data-map-renderer', 'webgl-symbol-layer');
      expect(await page.locator('.maplibregl-marker').count()).toBe(0);
      await expect(page.getByTestId('list-pane-header')).toHaveCount(0);

      // Task 002.2.1-B: Mobile omits top-right +/- zoom controls and leaves zero empty control boxes
      await expect(page.locator('.maplibregl-ctrl-zoom-in')).toHaveCount(0);
      await expect(page.locator('.maplibregl-ctrl-zoom-out')).toHaveCount(0);
      await expect(page.locator('.maplibregl-ctrl-top-right .maplibregl-ctrl-group')).toHaveCount(
        0,
      );
      const topRightChildCount = await page.evaluate(
        () => document.querySelector('.maplibregl-ctrl-top-right')?.children.length ?? 0,
      );
      expect(topRightChildCount).toBe(0);

      // In-Store Actual Price Policy: delivery prices never shown in list cards
      await expect(page.getByTestId('restaurant-card-ccu-zhongchi-abao')).toContainText('$75–$120');
      await expect(page.getByTestId('restaurant-card-ccu-zhongchi-abao')).not.toContainText(
        '外送參考',
      );

      // 1. Mobile Campus Zone Dropdown via tap (大吃) + blank-map tap closes menu
      await page.getByTestId('zone-dropdown-trigger').tap();
      await expect(page.getByTestId('zone-dropdown-menu')).toBeVisible();
      await page.getByTestId('zone-option-dachi').tap();
      await expect(page.getByTestId('zone-dropdown-menu')).toBeHidden();
      await expect
        .poll(async () => mapShell.getAttribute('data-marker-tier'), { timeout: 6_000 })
        .toBe('detailed');

      await page.getByTestId('zone-dropdown-trigger').tap();
      await expect(page.getByTestId('zone-dropdown-menu')).toBeVisible();
      const canvasBox = await page.locator('.maplibregl-canvas').boundingBox();
      expect(canvasBox).not.toBeNull();
      await page.mouse.click(
        (canvasBox?.x ?? 0) + (canvasBox?.width ?? vp.width) * 0.65,
        (canvasBox?.y ?? 96) + 72,
      );
      await expect(page.getByTestId('zone-dropdown-menu')).toBeHidden();

      // 2. Low-profile AttributionControl shows required legal credits cleanly without visible circular (i) button
      const attrib = page.locator('.maplibregl-ctrl-attrib');
      await expect(attrib).toBeVisible();
      await expect(page.locator('.maplibregl-ctrl-attrib-button')).toBeHidden();
      const attribBox = await attrib.boundingBox();
      expect(attribBox).not.toBeNull();
      expect(attribBox!.height).toBeLessThanOrEqual(28);
      await expect(attrib).toContainText('OpenFreeMap');
      await expect(attrib).toContainText('OpenMapTiles');
      await expect(attrib).toContainText('OpenStreetMap');

      // Task 002.2.1-A: Split mode -> select restaurant -> sheet smoothly hides off-screen -> close -> restores split!
      const sheetLoc = page.getByTestId('mobile-bottom-sheet');
      await expect(sheetLoc).toHaveAttribute('data-sheet-mode', 'split');
      await expect(sheetLoc).toHaveAttribute('data-sheet-hidden', 'false');
      await waitForMapIdle(page);
      if (browserName === 'chromium' && vp.label === '375') {
        await maybeSaveScreenshot(page, 'task002_2_1_mobile_375_before_select_split.png');
      }

      const assertHiddenSheetPreviewLayout = async () => {
        await expect
          .poll(
            async () =>
              page.evaluate(() => {
                const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
                const preview = document.querySelector('[data-testid="quick-preview-card"]');
                const previewWrap = document.querySelector(
                  '[data-testid="mobile-quick-preview-container"]',
                );
                const attribEl = document.querySelector('.maplibregl-ctrl-attrib');
                const attribWrapper = document.querySelector('.maplibregl-ctrl-bottom-right');
                if (!sheet || !preview || !previewWrap || !attribEl) return false;
                const sheetSettled =
                  typeof sheet.getAnimations === 'function'
                    ? sheet.getAnimations().every((anim) => anim.playState !== 'running')
                    : true;
                const previewSettled =
                  typeof previewWrap.getAnimations === 'function'
                    ? previewWrap.getAnimations().every((anim) => anim.playState !== 'running')
                    : true;
                const attribSettled =
                  attribWrapper && typeof attribWrapper.getAnimations === 'function'
                    ? attribWrapper.getAnimations().every((anim) => anim.playState !== 'running')
                    : true;
                const sheetTop = Math.round(sheet.getBoundingClientRect().top);
                const sheetOpacity = parseFloat(getComputedStyle(sheet).opacity);
                const previewPhase = previewWrap.getAttribute('data-preview-phase');
                const previewTop = Math.round(preview.getBoundingClientRect().top);
                const attribBottom = Math.round(attribEl.getBoundingClientRect().bottom);
                return (
                  sheetSettled &&
                  previewSettled &&
                  attribSettled &&
                  previewPhase === 'open' &&
                  sheetOpacity === 0 &&
                  sheetTop >= window.innerHeight &&
                  attribBottom <= previewTop + 4
                );
              }),
            { timeout: 3_000, intervals: [80, 120, 160] },
          )
          .toBe(true);

        const metrics = await page.evaluate(() => {
          const main = document.querySelector('main');
          const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
          const preview = document.querySelector('[data-testid="quick-preview-card"]');
          const attribEl = document.querySelector('.maplibregl-ctrl-attrib');
          return {
            mainScrollTop: main?.scrollTop ?? -1,
            docScrollTop: document.documentElement.scrollTop,
            innerHeight: window.innerHeight,
            sheetTop: sheet ? Math.round(sheet.getBoundingClientRect().top) : -1,
            sheetPointerEvents: sheet ? getComputedStyle(sheet).pointerEvents : '',
            previewTop: preview ? Math.round(preview.getBoundingClientRect().top) : null,
            previewBottom: preview ? Math.round(preview.getBoundingClientRect().bottom) : null,
            attribBottom: attribEl ? Math.round(attribEl.getBoundingClientRect().bottom) : null,
          };
        });
        expect(metrics.mainScrollTop, 'main.scrollTop must stay 0 when preview is open').toBe(0);
        expect(metrics.docScrollTop, 'document scrollTop must stay 0 when preview is open').toBe(0);
        expect(
          metrics.sheetTop,
          'Temporarily hidden Bottom Sheet must slide completely below viewport',
        ).toBeGreaterThanOrEqual(metrics.innerHeight);
        expect(metrics.sheetPointerEvents).toBe('none');
        expect(metrics.previewTop).not.toBeNull();
        expect(metrics.previewBottom!).toBeLessThanOrEqual(metrics.innerHeight);
        // Attribution (i) stays cleanly visible above QuickPreviewCard (never occluded)
        expect(metrics.attribBottom).not.toBeNull();
        expect(metrics.attribBottom!).toBeLessThanOrEqual(metrics.previewTop! + 4);
      };

      type TransitionSampleFrame = {
        sheetTop: number;
        sheetOpacity: number;
        previewPhase: string | null;
        previewTop: number | null;
        previewOpacity: number | null;
      };

      // Arm in-page rAF + MutationObserver BEFORE triggering tap/click so zero frames are missed on slow software WebGL
      const armSheetPreviewSampler = async (targetHidden: 'true' | 'false') => {
        await page.evaluate((expectedHidden) => {
          const w = window as unknown as {
            __ccuAnimPromise?: Promise<TransitionSampleFrame[]>;
          };
          w.__ccuAnimPromise = new Promise<TransitionSampleFrame[]>((resolve) => {
            const start = performance.now();
            let flippedAt: number | null = null;
            let done = false;
            const frames: TransitionSampleFrame[] = [];

            const record = () => {
              if (done) return;
              const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
              const previewWrap = document.querySelector(
                '[data-testid="mobile-quick-preview-container"]',
              );
              if (
                flippedAt === null &&
                sheet?.getAttribute('data-sheet-hidden') === expectedHidden
              ) {
                flippedAt = performance.now();
              }
              frames.push({
                sheetTop: sheet ? Math.round(sheet.getBoundingClientRect().top) : -1,
                sheetOpacity: sheet ? parseFloat(getComputedStyle(sheet).opacity) : -1,
                previewPhase: previewWrap?.getAttribute('data-preview-phase') ?? null,
                previewTop: previewWrap
                  ? Math.round(previewWrap.getBoundingClientRect().top)
                  : null,
                previewOpacity: previewWrap
                  ? parseFloat(getComputedStyle(previewWrap).opacity)
                  : null,
              });
              const finished =
                flippedAt !== null
                  ? performance.now() - flippedAt >= 520
                  : performance.now() - start >= 3_500;
              if (finished) {
                done = true;
                window.clearInterval(intervalId);
                observer?.disconnect();
                resolve(frames);
              }
            };

            const sheetEl = document.querySelector('[data-testid="mobile-bottom-sheet"]');
            const observer = sheetEl
              ? new MutationObserver(() => {
                  record();
                })
              : null;
            observer?.observe(sheetEl!, {
              attributes: true,
              attributeFilter: ['data-sheet-hidden', 'data-preview-phase'],
            });

            const intervalId = window.setInterval(record, 16);
            const rafLoop = () => {
              record();
              if (!done) requestAnimationFrame(rafLoop);
            };
            requestAnimationFrame(rafLoop);
          });
        }, targetHidden);
      };

      const collectSheetPreviewSamples = () =>
        page.evaluate(async () => {
          const w = window as unknown as {
            __ccuAnimPromise?: Promise<TransitionSampleFrame[]>;
          };
          return (await w.__ccuAnimPromise) ?? [];
        });

      // Task 002.2.1 Animation Verification (OPEN): record live frames while opening from `split`
      const initialSplitTop = await page.evaluate(() => {
        const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
        return sheet ? Math.round(sheet.getBoundingClientRect().top) : -1;
      });
      await armSheetPreviewSampler('true');

      await page.getByTestId('restaurant-card-ccu-dachi-chiviens').tap();
      const openFrames = await collectSheetPreviewSamples();
      await expect(page.getByTestId('quick-preview-card')).toContainText('食凡');
      await expect(sheetLoc).toHaveAttribute('data-sheet-hidden', 'true');
      await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');
      await waitForMapIdle(page);
      await assertHiddenSheetPreviewLayout();

      const settledPreviewTop = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="mobile-quick-preview-container"]');
        return el ? Math.round(el.getBoundingClientRect().top) : -1;
      });
      // Confirm visible mid-slide frames exist during OPEN (neither instant vanish nor instant pop-in!)
      expect(
        openFrames.some(
          (f) =>
            f.sheetTop > initialSplitTop + 15 && f.sheetTop < vp.height && f.sheetOpacity >= 0.85,
        ),
        'Bottom Sheet must visibly glide downward while opaque during open transition',
      ).toBe(true);
      expect(
        openFrames.some((f) => f.previewTop !== null && f.previewTop > settledPreviewTop + 12),
        'QuickPreviewCard must glide upward from below viewport instead of popping at final position',
      ).toBe(true);

      if (browserName === 'chromium' && vp.label === '375') {
        await maybeSaveScreenshot(page, 'task002_2_1_mobile_375_after_select.png');
      }

      // Task 002.2.1 Animation Verification (CLOSE): record live frames while closing back to `split`
      await armSheetPreviewSampler('false');

      await page.getByTestId('quick-preview-close').click();
      const closeFrames = await collectSheetPreviewSamples();
      await expect(page.getByTestId('quick-preview-card')).toHaveCount(0);
      await expect(sheetLoc).toHaveAttribute('data-sheet-hidden', 'false');
      await expect(sheetLoc).toHaveAttribute('data-sheet-mode', 'split');

      // Confirm QuickPreviewCard stayed mounted in `closing` phase gliding down & Sheet glided back up!
      expect(
        closeFrames.some(
          (f) =>
            f.previewPhase === 'closing' &&
            f.previewTop !== null &&
            f.previewTop > settledPreviewTop + 12 &&
            (f.previewOpacity ?? 0) >= 0.85,
        ),
        'QuickPreviewCard must stay mounted and visibly glide downward during close transition',
      ).toBe(true);
      expect(
        closeFrames.some((f) => f.sheetTop > initialSplitTop + 15 && f.sheetTop < vp.height),
        'Bottom Sheet must visibly glide upward back into split position during close transition',
      ).toBe(true);

      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const main = document.querySelector('main');
              const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
              if (!main || !sheet) return 9999;
              const sheetSettled =
                typeof sheet.getAnimations === 'function'
                  ? sheet.getAnimations().every((anim) => anim.playState !== 'running')
                  : true;
              if (!sheetSettled || parseFloat(getComputedStyle(sheet).opacity) < 0.99) return 9999;
              const mainRect = main.getBoundingClientRect();
              const expectedSplitTop = Math.round(mainRect.top + mainRect.height * (1 - 0.475));
              return Math.abs(Math.round(sheet.getBoundingClientRect().top) - expectedSplitTop);
            }),
          { timeout: 3_000, intervals: [80, 120] },
        )
        .toBeLessThanOrEqual(4);

      if (browserName === 'chromium' && vp.label === '375') {
        await maybeSaveScreenshot(page, 'task002_2_1_mobile_375_after_close_restored.png');
      }

      // 3. Bottom Sheet drag DOWN: split -> map
      await dragSheetHandle(page, vp.height - 40);
      await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');
      await assertNoHorizontalOverflow(page);

      // Task 002.1-B + Task 002.2.1-A: In `map` mode, tapping pins hides sheet without page scroll,
      // and closing preview restores exact `map` mode (sheetTop ≈ innerHeight - 56, never split!)
      await waitForMapIdle(page);
      const assertRestoredMapModePeek = async () => {
        await expect
          .poll(
            async () =>
              page.evaluate(() => {
                const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
                if (!sheet) return 9999;
                const sheetSettled =
                  typeof sheet.getAnimations === 'function'
                    ? sheet.getAnimations().every((anim) => anim.playState !== 'running')
                    : true;
                if (!sheetSettled || parseFloat(getComputedStyle(sheet).opacity) < 0.99) {
                  return 9999;
                }
                return Math.abs(
                  Math.round(sheet.getBoundingClientRect().top) - (window.innerHeight - 56),
                );
              }),
            { timeout: 2_500, intervals: [80, 120, 160] },
          )
          .toBeLessThanOrEqual(2);

        const metrics = await page.evaluate(() => {
          const main = document.querySelector('main');
          const sheet = document.querySelector('[data-testid="mobile-bottom-sheet"]');
          const zone = document.querySelector('[data-testid="zone-dropdown-trigger"]');
          return {
            mainScrollTop: main?.scrollTop ?? -1,
            docScrollTop: document.documentElement.scrollTop,
            innerHeight: window.innerHeight,
            sheetTop: sheet ? Math.round(sheet.getBoundingClientRect().top) : -1,
            zoneTop: zone ? Math.round(zone.getBoundingClientRect().top) : -1,
          };
        });
        expect(metrics.mainScrollTop, 'main.scrollTop must stay 0 in map mode').toBe(0);
        expect(metrics.docScrollTop, 'document scrollTop must stay 0 in map mode').toBe(0);
        expect(Math.abs(metrics.sheetTop - (metrics.innerHeight - 56))).toBeLessThanOrEqual(2);
        expect(metrics.zoneTop).toBeGreaterThanOrEqual(48);
      };

      // Tap first pin (食凡 at [120.4718514, 23.5547543])
      const chiviensPt = await projectLngLatToCanvasPoint(page, 120.4718514, 23.5547543);
      await page.mouse.click(chiviensPt.x, chiviensPt.y);
      if (await page.getByRole('dialog', { name: '附近餐廳' }).isVisible())
        await page
          .getByRole('dialog', { name: '附近餐廳' })
          .getByRole('button', { name: /食凡/ })
          .click();
      await expect(page.getByTestId('quick-preview-card')).toContainText('食凡');
      await expect(page.getByTestId('quick-preview-card')).not.toContainText('（起點店）');
      await expect(sheetLoc).toHaveAttribute('data-sheet-hidden', 'true');
      await waitForMapIdle(page);
      await assertHiddenSheetPreviewLayout();

      // Consecutively tap second pin (八方雲集 at [120.4714502, 23.5553379]) -> sheet stays hidden, preview updates
      const bafangPt = await projectLngLatToCanvasPoint(page, 120.4714502, 23.5553379);
      await page.mouse.click(bafangPt.x, bafangPt.y);
      if (await page.getByRole('dialog', { name: '附近餐廳' }).isVisible())
        await page
          .getByRole('dialog', { name: '附近餐廳' })
          .getByRole('button', { name: /八方雲集/ })
          .click();
      await expect(page.getByTestId('quick-preview-card')).toContainText('八方雲集');
      await expect(page.getByTestId('quick-preview-card')).not.toContainText('（嘉義中大店）');
      await expect(sheetLoc).toHaveAttribute('data-sheet-hidden', 'true');
      await waitForMapIdle(page);
      await assertHiddenSheetPreviewLayout();

      // Close preview card cleanly -> restores `map` peek mode cleanly (zero whitespace)
      await page.getByTestId('quick-preview-close').click();
      await expect(page.getByTestId('quick-preview-card')).toHaveCount(0);
      await expect(sheetLoc).toHaveAttribute('data-sheet-hidden', 'false');
      await expect(sheetLoc).toHaveAttribute('data-sheet-mode', 'map');
      await assertRestoredMapModePeek();

      // Task 001.2 regression: map pan works cleanly in map mode without dragging bottom sheet
      const beforeCenter = await mapShell.getAttribute('data-map-center');
      await page.mouse.move(vp.width / 2, vp.height * 0.4);
      await page.mouse.down();
      await page.mouse.move(vp.width / 2 - 70, vp.height * 0.4 - 50, { steps: 8 });
      await page.mouse.up();
      await expect
        .poll(async () => mapShell.getAttribute('data-map-center'), { timeout: 5_000 })
        .not.toBe(beforeCenter);
      await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'map');

      // Task 001.2 + Task 002.2.1-B regression: zoom out WITHOUT +/- buttons via accessible keyboard '-' -> icon tier
      // (Note: Playwright mobile WebKit does not support mouse.wheel; keyboard '-' verifies MapLibre's accessible zoom fallback on both engines)
      const mobileCanvas = page.locator('.maplibregl-canvas');
      await mobileCanvas.focus();
      for (let i = 0; i < 4; i += 1) {
        await page.keyboard.press('-');
        await page.waitForTimeout(350);
      }
      await expect
        .poll(async () => mapShell.getAttribute('data-marker-tier'), { timeout: 6_000 })
        .toBe('icon');

      // 4. Bottom Sheet full swipe UP: map -> list, scroll list, select restaurant, detail round-trip, & restore!
      await dragSheetHandle(page, 90, 12);
      await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
      await expect(page.getByTestId('list-pane-header')).toBeVisible();
      await assertNoHorizontalOverflow(page);

      // Scroll list down before selecting so we verify exact scrollTop restoration
      await page.evaluate(() => {
        const lp = document.querySelector('[data-testid="list-pane"]');
        if (lp) lp.scrollTop = 220;
      });
      await page.waitForTimeout(150);

      // Select A-bao from `list` mode -> sheet temporarily hides (no overlap!), QuickPreview displays cleanly
      await page.getByTestId('restaurant-card-ccu-zhongchi-abao').tap();
      await expect(page.getByTestId('quick-preview-card')).toContainText('A-bao 阿寶早午餐');
      await expect(page.getByTestId('quick-preview-card')).not.toContainText('（民雄中正大學店）');
      await expect(page.getByTestId('quick-preview-card')).toContainText('$75–$120');
      await expect(page.getByTestId('quick-preview-card')).not.toContainText('外送參考');
      await expect(sheetLoc).toHaveAttribute('data-sheet-hidden', 'true');
      await assertHiddenSheetPreviewLayout();

      if (browserName === 'chromium' && vp.label === '375') {
        // Dark mode verification with hidden sheet + glowing selected pin + QuickPreview
        await page.emulateMedia({ colorScheme: 'dark' });
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
        await waitForMapIdle(page);
        await maybeSaveScreenshot(page, 'task002_2_1_mobile_375_selected_dark.png');
        await page.emulateMedia({ colorScheme: 'light' });
      }

      // Navigate to DetailPage & return -> QuickPreview remains open & sheet remains hidden (ZERO overlap!)
      await page.getByTestId('quick-preview-detail-link').tap();
      await expect(page).toHaveURL(/\/restaurant\/abao-ccu$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'A-bao 阿寶早午餐（民雄中正大學店）',
      );

      await page.getByTestId('detail-back-link').tap();
      await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
      await expect(page.getByTestId('quick-preview-card')).toContainText('A-bao 阿寶早午餐');
      await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
        'data-sheet-hidden',
        'true',
      );

      // Close QuickPreview after returning -> restores `list` mode AND saved scrollTop!
      await page.getByTestId('quick-preview-close').click();
      await expect(page.getByTestId('quick-preview-card')).toHaveCount(0);
      await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
        'data-sheet-hidden',
        'false',
      );
      await expect(page.getByTestId('mobile-bottom-sheet')).toHaveAttribute(
        'data-sheet-mode',
        'list',
      );
      await page.waitForTimeout(300);
      const restoredScrollTop = await page.evaluate(
        () => document.querySelector('[data-testid="list-pane"]')?.scrollTop ?? 0,
      );
      expect(restoredScrollTop).toBeGreaterThanOrEqual(180);

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
      await context.close();
    });
  }

  test('map tile/style failure fallback & recovery retry while keeping real restaurant list usable', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 430, height: 932 });
    let shouldBlockMap = true;
    await page.route('https://tiles.openfreemap.org/**', (route) => {
      if (shouldBlockMap) return route.abort('failed');
      return route.continue();
    });

    await page.goto('/');

    await expect(page.getByTestId('map-fallback-overlay')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('restaurant-list')).toBeVisible();

    await page.getByTestId('restaurant-card-ccu-zhongchi-8guo').click();
    await expect(page.getByTestId('quick-preview-card')).toContainText('8鍋臭臭鍋');
    await assertNoHorizontalOverflow(page);

    shouldBlockMap = false;
    await page.getByTestId('map-retry-btn').click();
    const recoveredStatus = await waitForMapCanvasOrFallback(page);
    expect(recoveredStatus).toBe('ready');
    await expect(page.getByTestId('map-fallback-overlay')).toBeHidden();

    expect(pageErrors).toEqual([]);
  });

  test('WebGL unsupported fallback keeps real restaurant list 100% operational', async ({
    page,
  }) => {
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

    await expect(page.getByTestId('map-fallback-overlay')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('map-fallback-overlay')).toContainText('WebGL');
    await expect(page.getByTestId('restaurant-list')).toBeVisible();

    await page.getByTestId('map-fallback-list-btn').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    await page.getByTestId('restaurant-card-ccu-campus-louisa').click();
    await expect(page.getByTestId('quick-preview-card')).toContainText('路易莎咖啡');

    expect(pageErrors).toEqual([]);
  });
});
test('密集區逐店選取與單一命中', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/');
  const shell = page.getByTestId('campus-map-shell');
  await expect(shell).toHaveAttribute('data-map-status', 'ready', { timeout: 25000 });
  const input = page.getByTestId('search-input');
  const dialog = page.getByRole('dialog', { name: '附近餐廳' });
  for (const [query, lng, lat, names] of [
    ['神農一街10號附5號', 120.47245135, 23.5566917, ['Amina', '港飲港食']],
    ['神農路129之3號', 120.4714548, 23.5565432, ['晨間廚房', '鮮茶道']],
    ['神農路135號', 120.4714484, 23.5570418, ['早安山丘', '六妹']],
    ['神農一街', 120.472445, 23.556803, ['嘉農小館', '傻師傅']],
  ] as const) {
    await input.fill(query);
    await page.waitForTimeout(700);
    for (const name of names) {
      await waitForMapIdle(page);
      const pt = await projectLngLatToCanvasPoint(page, lng, lat);
      await page.mouse.click(pt.x, pt.y);
      await expect(dialog).toBeVisible();
      if (query.includes('附5') || query.includes('129之3'))
        await expect(dialog.getByRole('button')).toHaveCount(names.length + 1);
      if (name === 'Amina') await maybeSaveScreenshot(page, 'chooser.png');
      await dialog.getByRole('button', { name: new RegExp(name) }).click();
      await expect(page.getByTestId('quick-preview-card')).toContainText(name);
      await page.waitForTimeout(750);
      await page.getByTestId('quick-preview-close').click();
      await page.waitForTimeout(600);
    }
  }
  for (const [name, lng, lat] of [
    ['南方快炒', 120.4718797, 23.5570774],
    ['中正鹹水雞', 120.4714645, 23.5573025],
  ] as const) {
    await input.fill(name);
    await expect(shell).toHaveAttribute('data-rendered-restaurant-count', '1');
    await page.waitForTimeout(800);
    await waitForMapIdle(page);
    const pt = await projectLngLatToCanvasPoint(page, lng, lat);
    await page.mouse.click(pt.x, pt.y - 12);
    await expect(page.getByTestId('quick-preview-card')).toContainText(name);
    await page.getByTestId('quick-preview-close').click();
    await page.waitForTimeout(650);
  }
  await input.fill('港飲港食');
  await expect(shell).toHaveAttribute('data-rendered-restaurant-count', '1');
  await waitForMapIdle(page);
  const pt = await projectLngLatToCanvasPoint(page, 120.4724513, 23.5566917);
  await page.mouse.click(pt.x, pt.y - 14);
  await expect(page.getByTestId('quick-preview-card')).toContainText('港飲港食');
  await expect(dialog).toHaveCount(0);
});

test('手機地圖共址觸控及預算篩選', async ({ browser }) => {
  test.setTimeout(90000);
  const page = await browser.newPage({
    viewport: { width: 390, height: 850 },
    hasTouch: true,
    colorScheme: 'light',
  });
  await page.goto('/');
  const shell = page.getByTestId('campus-map-shell');
  await expect(shell).toHaveAttribute('data-map-status', 'ready', { timeout: 25000 });
  await dragSheetHandle(page, 810);
  await page.getByTestId('search-input').fill('神農一街10號附5號');
  await expect(shell).toHaveAttribute('data-rendered-restaurant-count', '2');
  await waitForMapIdle(page);
  const pt = await projectLngLatToCanvasPoint(page, 120.47245135, 23.5566917);
  await page.touchscreen.tap(pt.x, pt.y);
  const dialog = page.getByRole('dialog', { name: '附近餐廳' });
  await expect(dialog.getByRole('button', { name: /Amina/ })).toBeVisible();
  await maybeSaveScreenshot(page, 'phone-choice.png');
  await dialog.getByRole('button', { name: /港飲港食/ }).tap();
  await expect(page.getByTestId('quick-preview-card')).toContainText('港飲港食');
  await waitForMapIdle(page);
  await maybeSaveScreenshot(page, 'phone-focus.png');
  await page.getByTestId('quick-preview-close').tap();
  await page.getByTestId('quick-filter-budget').tap();
  await page.getByTestId('quick-budget-slider').fill('140');
  await expect(shell).toHaveAttribute('data-rendered-restaurant-count', '2');
  await page.getByTestId('quick-budget-slider').fill('90');
  await expect(shell).toHaveAttribute('data-rendered-restaurant-count', '1');
  await page.close();
});
