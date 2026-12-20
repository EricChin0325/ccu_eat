import { expect, test, type Page } from '@playwright/test';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

async function attachErrorTracking(page: Page) {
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
  return { consoleErrors, pageErrors };
}

async function mockLightweightVectorStyle(page: Page) {
  await page.route(STYLE_URL, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        version: 8,
        name: 'CCU Eats Test Style',
        sources: {},
        layers: [
          {
            id: 'background',
            type: 'background',
            paint: { 'background-color': '#eef2ec' },
          },
        ],
      }),
    });
  });
}

async function assertNoHorizontalOverflow(page: Page) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(dims.scrollWidth).toBeLessThanOrEqual(dims.innerWidth);
}

test.describe('Task 003 (Revision) — Compact 5-Chip Quick Filter, 10-TWD Budget Slider & Map-List Sync', () => {
  test.describe('Mobile (375 / 390 / 430px)', () => {
    for (const vp of [
      { width: 375, height: 812, label: '375' },
      { width: 390, height: 844, label: '390' },
      { width: 430, height: 932, label: '430' },
    ]) {
      test(`compact control bar, 5-chip order, 10-TWD budget slider, 免費續/其他特色 & modal sync (${vp.label}px)`, async ({
        page,
      }) => {
        const { consoleErrors, pageErrors } = await attachErrorTracking(page);
        await mockLightweightVectorStyle(page);
        await page.setViewportSize({ width: vp.width, height: vp.height });

        await page.goto('/');
        await page.waitForSelector('.maplibregl-canvas', { timeout: 15_000 });
        await assertNoHorizontalOverflow(page);

        // 1. Standalone brand banner completely removed; H1 is sr-only; tighter mobile bar (~79px <= 84px)
        await expect(page.locator('[data-testid="home-page"] > header')).toHaveCount(0);
        const h1Rect = await page.locator('h1').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { width: r.width, height: r.height };
        });
        expect(h1Rect.width).toBeLessThanOrEqual(1);
        expect(h1Rect.height).toBeLessThanOrEqual(1);

        const barBox = await page.getByTestId('search-control-bar').boundingBox();
        expect(barBox).not.toBeNull();
        expect(barBox!.y).toBe(0);
        expect(barBox!.height).toBeGreaterThanOrEqual(68);
        expect(barBox!.height).toBeLessThanOrEqual(84);

        // Quick filter bar MUST remain single-line & follow strict 5-pill order (no home sort button)
        const quickBar = page.getByTestId('quick-filter-bar');
        const quickBarBox = await quickBar.boundingBox();
        expect(quickBarBox).not.toBeNull();
        expect(quickBarBox!.height).toBeLessThanOrEqual(34);

        const pillIds = await quickBar
          .locator('button')
          .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
        expect(pillIds).toEqual([
          'quick-filter-cuisine',
          'quick-filter-budget',
          'quick-filter-open-now',
          'quick-filter-free-refill',
          'quick-filter-other-features',
        ]);
        await expect(page.getByTestId('quick-filter-sort')).toHaveCount(0);
        await expect(page.getByTestId('quick-filter-open-now')).toHaveText('營業中');

        // Record original MapLibre canvas reference to verify ZERO re-init across all filter/modal operations
        await page.evaluate(() => {
          const canvas = document.querySelector('.maplibregl-canvas');
          (window as unknown as { __ccuCanvasRef?: Element | null }).__ccuCanvasRef = canvas;
        });

        const mapShell = page.getByTestId('campus-map-shell');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '58');

        // 2. Text search filters BOTH map & list in lockstep
        const searchInput = page.getByTestId('search-input');
        await searchInput.fill('阿寶');
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '1');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '1');
        await expect(page.getByTestId('restaurant-card-ccu-zhongchi-abao')).toBeVisible();

        // Clear button restores 58 on both map & list
        await page.getByTestId('search-clear-btn').click();
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '58');

        // 3. Budget horizontal 10-TWD slider (50–300): hidden until click, opening does NOT auto-apply finite budget
        await expect(page.getByTestId('quick-budget-slider')).toHaveCount(0);
        await page.getByTestId('quick-filter-budget').click();
        const quickSlider = page.getByTestId('quick-budget-slider');
        await expect(quickSlider).toBeVisible();
        await expect(quickSlider).toHaveAttribute('min', '50');
        await expect(quickSlider).toHaveAttribute('max', '300');
        await expect(quickSlider).toHaveAttribute('step', '10');
        await expect(quickSlider).toHaveAttribute('data-unlimited', 'true');
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');

        // Real rapid back-and-forth pointer drag: thumb center, red fill bar & dollar readout stay strictly synchronized!
        const sliderBox = await quickSlider.boundingBox();
        expect(sliderBox).not.toBeNull();
        const dragY = sliderBox!.y + sliderBox!.height / 2;
        await page.mouse.move(sliderBox!.x + sliderBox!.width * 0.5, dragY);
        await page.mouse.down();
        for (const frac of [0.15, 0.85, 0.25, 0.95, 0.4, 0.65, 0.44]) {
          const targetX = sliderBox!.x + 11 + (sliderBox!.width - 22) * frac;
          await page.mouse.move(targetX, dragY);
          const sync = await page.evaluate(() => {
            const input = document.querySelector<HTMLInputElement>(
              '[data-testid="quick-budget-slider"]',
            );
            const fill = document.querySelector<HTMLElement>('[data-testid="quick-budget-fill"]');
            const label = document.querySelector<HTMLElement>(
              '[data-testid="quick-budget-value-label"]',
            );
            if (!input || !fill || !label) return null;
            const inputRect = input.getBoundingClientRect();
            const fillRect = fill.getBoundingClientRect();
            const min = Number(input.min);
            const max = Number(input.max);
            const val = Number(input.value);
            const ratio = (val - min) / (max - min);
            const expectedCenterX = inputRect.left + 11 + (inputRect.width - 22) * ratio;
            return {
              val,
              labelText: label.textContent?.trim() ?? '',
              desyncPx: Math.abs(fillRect.right - expectedCenterX),
              transitionDuration: getComputedStyle(fill).transitionDuration,
            };
          });
          expect(sync).not.toBeNull();
          expect(sync!.transitionDuration).toBe('0s');
          expect(sync!.desyncPx).toBeLessThanOrEqual(2);
          expect(sync!.labelText).toContain(`$${sync!.val}`);
        }
        await page.mouse.up();

        // Final dragged value ($160) settles immediately with zero catch-up lag
        await quickSlider.fill('160');
        await expect(page.getByTestId('quick-filter-budget')).toContainText('$160 內');
        await expect(page.getByTestId('quick-budget-value-label')).toHaveText('$160 元以內');
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '46');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '46');

        // Verify -10 / +10 steppers & quick tick jump ($250)
        await page.getByTestId('quick-budget-inc-btn').click();
        await expect(page.getByTestId('quick-filter-budget')).toContainText('$170 內');
        await page.getByTestId('quick-budget-dec-btn').click();
        await expect(page.getByTestId('quick-filter-budget')).toContainText('$160 內');
        await page.getByTestId('quick-budget-tick-250').click();
        await expect(page.getByTestId('quick-filter-budget')).toContainText('$250 內');

        // Click 不限預算 inside popover -> instantly resets back to 58
        await page.getByTestId('quick-budget-unlimited-btn').click();
        await expect(page.getByTestId('quick-filter-budget')).toContainText('預算');
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '58');

        // 4. Verify 免費續 (4) & 其他特色 (5) quick popovers
        await page.getByTestId('quick-filter-free-refill').click();
        await expect(
          page.getByTestId('quick-filter-popover').locator('[data-testid^="quick-refill-"]'),
        ).toHaveCount(4);

        await page.getByTestId('quick-filter-other-features').click();
        await expect(
          page.getByTestId('quick-filter-popover').locator('[data-testid^="quick-other-"]'),
        ).toHaveCount(5);

        // Close popover by clicking trigger again
        await page.getByTestId('quick-filter-other-features').click();
        await expect(page.getByTestId('quick-filter-popover')).toHaveCount(0);

        // 5. Fullscreen Mobile Filter Modal: smooth transition, draft budget slider + unified feature groups, cancel & apply
        await page.getByTestId('open-filter-modal-btn').click();
        const modal = page.getByTestId('filter-modal');
        await expect(modal).toBeVisible();
        await expect
          .poll(async () => modal.getAttribute('data-modal-phase'), { timeout: 2_000 })
          .toBe('open');
        const modalBox = await modal.boundingBox();
        expect(modalBox).not.toBeNull();
        expect(Math.round(modalBox!.width)).toBe(vp.width);
        expect(Math.round(modalBox!.height)).toBe(vp.height);
        await assertNoHorizontalOverflow(page);

        await expect(page.getByTestId('filter-section-free-refill').locator('button')).toHaveCount(
          4,
        );
        await expect(
          page.getByTestId('filter-section-other-features').locator('button'),
        ).toHaveCount(5);

        // Preview both budget rules without changing the map.
        await page.getByTestId('filter-budget-slider').fill('180');
        await expect(page.getByTestId('filter-modal-apply-btn')).toContainText('47 間');
        await page.getByTestId('filter-budget-slider').fill('100');
        await expect(page.getByTestId('filter-modal-apply-btn')).toContainText('34 間');
        await page.getByTestId('strict-budget').check();
        await expect(page.getByTestId('filter-modal-apply-btn')).toContainText('15 間');
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '58');

        // Cancel discards draft & animates closed
        await page.getByTestId('filter-modal-close-btn').click();
        await expect(modal).toHaveCount(0);
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '58');
        await expect(page.getByTestId('quick-filter-budget')).toContainText('預算');

        // Reopen, select 早餐／早午餐 + sort price_asc inside modal, Apply -> commits to map & list
        await page.getByTestId('open-filter-modal-btn').click();
        await expect(modal).toBeVisible();
        await page.getByTestId('filter-cuisine-parent-breakfast').click();
        await page.getByTestId('filter-sort-price_asc').click();
        await page.getByTestId('filter-modal-apply-btn').click();
        await expect(modal).toHaveCount(0);

        const filteredCountStr = await page
          .getByTestId('home-page')
          .getAttribute('data-filtered-count');
        const filteredCount = Number(filteredCountStr);
        expect(filteredCount).toBeGreaterThan(0);
        expect(filteredCount).toBeLessThan(58);
        await expect(mapShell).toHaveAttribute(
          'data-rendered-restaurant-count',
          String(filteredCount),
        );
        await expect(page.getByTestId('active-filter-badge')).toHaveText('2');

        // 6. Verify MapLibre canvas was NEVER destroyed or recreated!
        const sameCanvas = await page.evaluate(
          () =>
            document.querySelector('.maplibregl-canvas') ===
            (window as unknown as { __ccuCanvasRef?: Element | null }).__ccuCanvasRef,
        );
        expect(sameCanvas).toBe(true);

        // 7. Detail Page navigation & return preserves active cuisine + FilterModal sort state
        await page.getByTestId('restaurant-card-detail-ccu-zhongchi-abao').click();
        await expect(page.getByTestId('restaurant-detail-page')).toBeVisible();
        await page.getByTestId('detail-back-link').click();
        await expect(page.getByTestId('home-page')).toHaveAttribute(
          'data-filtered-count',
          String(filteredCount),
        );
        await expect(page.getByTestId('active-filter-badge')).toHaveText('2');

        await assertNoHorizontalOverflow(page);
        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
      });
    }
  });

  test('Desktop (1280×800): sleek 53px bar, 5-chip order, anchored popovers below trigger pills, budget slider, centered dialog, dark mode & view toggle', async ({
    page,
    browserName,
  }) => {
    const { consoleErrors, pageErrors } = await attachErrorTracking(page);
    await mockLightweightVectorStyle(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: 'dark' });

    await page.goto('/');
    await page.waitForSelector('.maplibregl-canvas', { timeout: 15_000 });
    await assertNoHorizontalOverflow(page);

    // No standalone brand banner; sleek ~53px unified top bar (even taller map >= 743px!)
    await expect(page.locator('[data-testid="home-page"] > header')).toHaveCount(0);
    const barBox = await page.getByTestId('search-control-bar').boundingBox();
    expect(barBox).not.toBeNull();
    expect(barBox!.height).toBeLessThanOrEqual(56);

    const mapBox = await page.getByTestId('map-pane').boundingBox();
    expect(mapBox).not.toBeNull();
    expect(mapBox!.height).toBeGreaterThanOrEqual(743);

    // Desktop syncs identical 5-chip order with zero quick sort pill
    const pillIds = await page
      .getByTestId('quick-filter-bar')
      .locator('button')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
    expect(pillIds).toEqual([
      'quick-filter-cuisine',
      'quick-filter-budget',
      'quick-filter-open-now',
      'quick-filter-free-refill',
      'quick-filter-other-features',
    ]);
    await expect(page.getByTestId('quick-filter-sort')).toHaveCount(0);

    // Rev 4: Verify all 4 desktop quick-filter popovers anchor directly beneath their trigger pill
    // (NOT hardcoded to left: 16px over the restaurant list) and stay safely within viewport bounds.
    for (const triggerId of [
      'quick-filter-cuisine',
      'quick-filter-budget',
      'quick-filter-free-refill',
      'quick-filter-other-features',
    ] as const) {
      const triggerBtn = page.getByTestId(triggerId);
      await triggerBtn.click();
      const popover = page.getByTestId('quick-filter-popover');
      await expect(popover).toBeVisible();
      const triggerBox = await triggerBtn.boundingBox();
      const popoverBox = await popover.boundingBox();
      expect(triggerBox).not.toBeNull();
      expect(popoverBox).not.toBeNull();
      // Anchored below trigger button (not stuck at left: 16px)
      expect(popoverBox!.x).toBeGreaterThan(200);
      expect(Math.abs(popoverBox!.x - triggerBox!.x)).toBeLessThanOrEqual(24);
      expect(popoverBox!.y).toBeGreaterThanOrEqual(triggerBox!.y + triggerBox!.height - 1);
      expect(popoverBox!.x + popoverBox!.width).toBeLessThanOrEqual(1280 - 12);
    }

    // Capture anchored popover screenshot in light mode for visual inspection
    if (browserName === 'chromium' && process.env.E2E_SCREENSHOT_DIR) {
      const fs = await import('node:fs');
      const path = await import('node:path');
      fs.mkdirSync(process.env.E2E_SCREENSHOT_DIR, { recursive: true });
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForTimeout(200);
      await page.screenshot({
        path: path.join(process.env.E2E_SCREENSHOT_DIR, 'task004_rev4_desktop_filter_anchored.png'),
      });
      await page.emulateMedia({ colorScheme: 'dark' });
    }

    // Quick budget slider syncs with FilterModal
    await page.getByTestId('quick-filter-budget').click();
    await page.getByTestId('quick-budget-slider').fill('220');
    await expect(page.getByTestId('quick-filter-budget')).toContainText('$220 內');

    // Desktop Filter Dialog opens centered and reflects synced $220 budget
    await page.getByTestId('open-filter-modal-btn').click();
    const modal = page.getByTestId('filter-modal');
    await expect(modal).toBeVisible();
    await expect
      .poll(async () => modal.getAttribute('data-modal-phase'), { timeout: 2_000 })
      .toBe('open');
    await expect(page.getByTestId('filter-budget-value-label')).toHaveText('$220 元以內');
    const modalBox = await modal.boundingBox();
    expect(modalBox).not.toBeNull();
    expect(modalBox!.width).toBeLessThanOrEqual(620);

    // Escape closes dialog
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);

    // Desktop view mode toggle still works cleanly inside the unified top bar
    await page.getByTestId('desktop-expand-list-btn').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'list');
    await page.getByTestId('desktop-return-map-btn').click();
    await expect(page.getByTestId('home-page')).toHaveAttribute('data-view-mode', 'split');

    await assertNoHorizontalOverflow(page);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
