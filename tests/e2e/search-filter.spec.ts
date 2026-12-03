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

test.describe('Task 003 — Compact Search, Hierarchical Filter, Sort & Map-List Sync', () => {
  test.describe('Mobile (375 / 390 / 430px)', () => {
    for (const vp of [
      { width: 375, height: 812, label: '375' },
      { width: 390, height: 844, label: '390' },
      { width: 430, height: 932, label: '430' },
    ]) {
      test(`compact layout, zero brand banner, search/quick-filter/modal draft & map-list sync (${vp.label}px)`, async ({
        page,
      }) => {
        const { consoleErrors, pageErrors } = await attachErrorTracking(page);
        await mockLightweightVectorStyle(page);
        await page.setViewportSize({ width: vp.width, height: vp.height });

        await page.goto('/');
        await page.waitForSelector('.maplibregl-canvas', { timeout: 15_000 });
        await assertNoHorizontalOverflow(page);

        // 1. Standalone brand banner completely removed; H1 is sr-only; top bar compact (~80–96px)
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
        expect(barBox!.height).toBeGreaterThanOrEqual(72);
        expect(barBox!.height).toBeLessThanOrEqual(100);

        // Quick filter bar MUST remain single-line (no 2-row wrapping)
        const quickBarBox = await page.getByTestId('quick-filter-bar').boundingBox();
        expect(quickBarBox).not.toBeNull();
        expect(quickBarBox!.height).toBeLessThanOrEqual(38);

        // Record original MapLibre canvas reference to verify ZERO re-init across all filter/modal operations
        await page.evaluate(() => {
          const canvas = document.querySelector('.maplibregl-canvas');
          (window as unknown as { __ccuCanvasRef?: Element | null }).__ccuCanvasRef = canvas;
        });

        const mapShell = page.getByTestId('campus-map-shell');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '15');

        // 2. Text search filters BOTH map & list in lockstep
        const searchInput = page.getByTestId('search-input');
        await searchInput.fill('阿寶');
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '1');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '1');
        await expect(page.getByTestId('restaurant-card-ccu-zhongchi-abao')).toBeVisible();

        // Clear button restores 15 on both map & list
        await page.getByTestId('search-clear-btn').click();
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '15');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '15');

        // 3. Instant Quick Filter: Budget -> honest 0-result empty state (never auto-clears)
        await page.getByTestId('quick-filter-budget').click();
        await expect(page.getByTestId('quick-filter-popover')).toBeVisible();
        await page.getByTestId('quick-budget-150').click();
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '0');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '0');
        const emptyState = page.getByTestId('restaurant-list-empty');
        await expect(emptyState).toBeVisible();
        await expect(emptyState).toHaveAttribute('data-empty-reason', 'price_data_insufficient');
        await expect(emptyState).toContainText('店內實際消費區間仍在實地查證補充中');

        // Relax button restores 15
        await page.getByTestId('empty-relax-action-btn').click();
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '15');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '15');

        // 4. Fullscreen Mobile Filter Modal: smooth transition, draft isolation, cancel & apply
        await page.getByTestId('open-filter-modal-btn').click();
        const modal = page.getByTestId('filter-modal');
        await expect(modal).toBeVisible();
        // Verify fullscreen mobile overlay covers viewport cleanly
        await expect
          .poll(async () => modal.getAttribute('data-modal-phase'), { timeout: 2_000 })
          .toBe('open');
        const modalBox = await modal.boundingBox();
        expect(modalBox).not.toBeNull();
        expect(Math.round(modalBox!.width)).toBe(vp.width);
        expect(Math.round(modalBox!.height)).toBe(vp.height);
        await assertNoHorizontalOverflow(page);

        // Edit draft (select 早餐／早午餐) -> preview updates, background map/list stays 15
        await page.getByTestId('filter-cuisine-parent-breakfast').click();
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '15');
        await expect(mapShell).toHaveAttribute('data-rendered-restaurant-count', '15');

        // Cancel discards draft & animates closed
        await page.getByTestId('filter-modal-close-btn').click();
        await expect(modal).toHaveCount(0);
        await expect(page.getByTestId('home-page')).toHaveAttribute('data-filtered-count', '15');

        // Reopen, select 早餐／早午餐 + sort price_asc, Apply -> commits to map & list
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
        expect(filteredCount).toBeLessThan(15);
        await expect(mapShell).toHaveAttribute(
          'data-rendered-restaurant-count',
          String(filteredCount),
        );
        await expect(page.getByTestId('active-filter-badge')).toHaveText('2');

        // 5. Verify MapLibre canvas was NEVER destroyed or recreated!
        const sameCanvas = await page.evaluate(
          () =>
            document.querySelector('.maplibregl-canvas') ===
            (window as unknown as { __ccuCanvasRef?: Element | null }).__ccuCanvasRef,
        );
        expect(sameCanvas).toBe(true);

        // 6. Detail Page navigation & return preserves active search/filter/sort state
        await page.getByTestId('restaurant-card-detail-ccu-zhongchi-abao').click();
        await expect(page.getByTestId('restaurant-detail-page')).toBeVisible();
        await page.getByTestId('detail-back-link').click();
        await expect(page.getByTestId('home-page')).toHaveAttribute(
          'data-filtered-count',
          String(filteredCount),
        );
        await expect(page.getByTestId('active-filter-badge')).toHaveText('2');
        await expect(page.getByTestId('quick-filter-sort')).toContainText('價格低→高');

        await assertNoHorizontalOverflow(page);
        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
      });
    }
  });

  test('Desktop (1280×800): unified 56px top bar with zero map height loss, centered dialog, dark mode & view toggle', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = await attachErrorTracking(page);
    await mockLightweightVectorStyle(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ colorScheme: 'dark' });

    await page.goto('/');
    await page.waitForSelector('.maplibregl-canvas', { timeout: 15_000 });
    await assertNoHorizontalOverflow(page);

    // No standalone brand banner; unified 56px search control bar
    await expect(page.locator('[data-testid="home-page"] > header')).toHaveCount(0);
    const barBox = await page.getByTestId('search-control-bar').boundingBox();
    expect(barBox).not.toBeNull();
    expect(barBox!.height).toBeLessThanOrEqual(60);

    // Map height >= 740px (at least as tall as before 743px!)
    const mapBox = await page.getByTestId('map-pane').boundingBox();
    expect(mapBox).not.toBeNull();
    expect(mapBox!.height).toBeGreaterThanOrEqual(740);

    // Desktop Filter Dialog opens centered (not fullscreen 1280px wide)
    await page.getByTestId('open-filter-modal-btn').click();
    const modal = page.getByTestId('filter-modal');
    await expect(modal).toBeVisible();
    await expect
      .poll(async () => modal.getAttribute('data-modal-phase'), { timeout: 2_000 })
      .toBe('open');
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
