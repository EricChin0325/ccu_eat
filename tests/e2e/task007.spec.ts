import { test, expect, type Page } from '@playwright/test';

async function enterRadar(page: Page) {
  const toggle = page.getByTestId('what-to-eat-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  await page.getByTestId('radar-entry').click();
  const dialog = page.getByRole('dialog', { name: '餐廳雷達' });
  await expect(dialog).toBeVisible();
  return dialog;
}

function parseCenter(raw: string | null): [number, number] {
  const [lng, lat] = (raw ?? '0,0').split(',').map(Number);
  return [lng ?? 0, lat ?? 0];
}

test('沿用搜尋、零間與單店、清除不回寫，無 WebGL 可連抽並以原生快速預覽查看詳情', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined });
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: () => null });
  });
  await page.goto('/');

  const search = page.getByTestId('search-input');
  await search.fill('不可能符合的餐廳名稱');

  const dlg = await enterRadar(page);
  const submit = dlg.getByText('幫我抽一間');
  await expect(submit).toBeDisabled();

  await dlg.getByRole('button', { name: '清除條件' }).click();
  await expect(dlg).toContainText('58 間符合');

  await dlg.getByText('飯類', { exact: true }).click();
  const count = dlg.locator('[aria-live=polite] strong');
  const rice = Number(await count.innerText());
  expect(rice).toBeGreaterThan(0);

  await dlg.getByText('麵類', { exact: true }).click();
  expect(Number(await count.innerText())).toBeGreaterThan(rice);

  await submit.click();
  // Radar completes into native QuickPreviewCard without any custom result drawer
  await expect(dlg).toHaveCount(0);
  const preview = page.getByTestId('quick-preview-card');
  await expect(preview).toBeVisible();
  const firstTitle = await preview.locator('h2').innerText();

  // Bottom-left redraw button + bottom-right detail link
  const redrawBtn = page.getByTestId('quick-preview-redraw-btn');
  const detailLink = page.getByTestId('quick-preview-detail-link');
  await expect(redrawBtn).toBeVisible();
  await expect(redrawBtn).toHaveText('再抽一間');
  await expect(detailLink).toBeVisible();
  const [redrawBox, detailBox] = await Promise.all([
    redrawBtn.boundingBox(),
    detailLink.boundingBox(),
  ]);
  expect(redrawBox!.x).toBeLessThan(detailBox!.x);

  // Consecutive redraw picks a different restaurant in the same round
  await redrawBtn.click();
  await expect(preview.locator('h2')).not.toHaveText(firstTitle);

  // Reopening chooser preserves active radar filters, and Escape keeps HomePage search untouched
  const edit = page.getByRole('button', { name: '修改抽選條件' });
  await expect(page.locator('.radar-burst')).toHaveCount(0);
  await edit.click();
  const chooserAgain = page.getByRole('dialog', { name: '餐廳雷達' });
  await expect(chooserAgain.getByText('飯類', { exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(chooserAgain).toHaveCount(0);
  await expect(search).toHaveValue('不可能符合的餐廳名稱');

  // Single-store match hides redraw button and opens detail page cleanly
  await search.fill('戀夏冰淇淋鬆餅');
  const singleDlg = await enterRadar(page);
  await expect(singleDlg.locator('[aria-live=polite] strong')).toHaveText('1');
  await singleDlg.getByText('幫我抽一間').click();
  await expect(singleDlg).toHaveCount(0);
  await expect(preview).toBeVisible();
  await expect(preview.locator('h2')).toContainText('鹿初');
  await expect(page.getByTestId('quick-preview-redraw-btn')).toHaveCount(0);

  await expect(edit).toBeVisible();
  await page.getByTestId('quick-preview-detail-link').click();
  await expect(page).toHaveURL(/restaurant\/luchu-brunch/);
  await expect(page.getByTestId('detail-menu-section')).toContainText('戀夏冰淇淋鬆餅');
});

test('手機實機動畫順序：移動時先顯示 Scheme B 圓點、抵達後才淡入雷達，關閉保留視角且手動點擊無重抽', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'WebGL camera coverage on Chromium');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  const shell = page.getByTestId('campus-map-shell');
  await expect(shell).toHaveAttribute('data-map-status', /ready|degraded/);

  const dlg = await enterRadar(page);
  await dlg.getByText('幫我抽一間').click();

  const stage = dlg.getByTestId('radar-stage');
  await expect(stage).toBeVisible();
  await expect(stage).toHaveAttribute('data-live', 'true');

  // 1. Immediately during intro camera flight (before data-sweep), candidate dots exist and rings are hidden
  await expect(stage.locator('.radar-point')).toHaveCount(58);
  const introCheck = await stage.evaluate((el) => {
    const ringsWrap = el.querySelector<HTMLElement>('.radar-rings-wrap');
    const dot = el.querySelector<HTMLElement>('.radar-point');
    const afterStyle = dot ? getComputedStyle(dot, '::after') : null;
    const ringsOpacity = ringsWrap ? Number(getComputedStyle(ringsWrap).opacity) : -1;
    return {
      isSweeping: el.dataset.sweep === 'true',
      ringsOpacity,
      dotBg: afterStyle?.backgroundColor ?? '',
      dotBorderColor: afterStyle?.borderTopColor ?? '',
    };
  });
  // Verify Scheme B dark dot color (#FF7466) and dark halo stroke (#141A24)
  expect(introCheck.dotBg).toBe('rgb(255, 116, 102)');
  expect(introCheck.dotBorderColor).toBe('rgb(20, 26, 36)');
  if (!introCheck.isSweeping) {
    expect(introCheck.ringsOpacity).toBeLessThan(0.2);
  }

  // 2. Radar fades in once camera arrives at scan framing
  await expect(stage).toHaveAttribute('data-sweep', 'true', { timeout: 3000 });
  await expect
    .poll(async () =>
      stage.evaluate((el) => {
        const ringsWrap = el.querySelector<HTMLElement>('.radar-rings-wrap');
        return ringsWrap ? Number(getComputedStyle(ringsWrap).opacity) : 0;
      }),
    )
    .toBeGreaterThan(0.5);

  // Start per-frame monitor across lock -> handoff -> QuickPreview to verify zero black fallback flash
  // and zero MobileBottomSheet bounce-up / bounce-down flash.
  await page.evaluate(() => {
    const win = window as unknown as {
      __handoffAudit?: { fallbackFlashes: number; sheetFlashes: number; stop: () => void };
    };
    let active = true;
    const audit = {
      fallbackFlashes: 0,
      sheetFlashes: 0,
      stop: () => {
        active = false;
      },
    };
    win.__handoffAudit = audit;
    const check = () => {
      if (!active) return;
      const fallback = document.querySelector<HTMLElement>('.radar-fallback');
      if (fallback && getComputedStyle(fallback).display !== 'none') {
        audit.fallbackFlashes += 1;
      }
      const sheet = document.querySelector<HTMLElement>('[data-testid="mobile-bottom-sheet"]');
      if (sheet) {
        const rect = sheet.getBoundingClientRect();
        const opacity = Number(getComputedStyle(sheet).opacity);
        if (opacity > 0.05 && rect.top < window.innerHeight - 4) {
          audit.sheetFlashes += 1;
        }
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });

  // 3. Scan finishes into normal map UI + native QuickPreviewCard with 再抽一間
  await expect(dlg).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator('[data-radar-map]')).toHaveCount(0);
  const preview = page.getByTestId('quick-preview-card');
  await expect(preview).toBeVisible();
  await expect(page.getByTestId('quick-preview-redraw-btn')).toBeVisible();
  await expect(page.getByTestId('search-input')).toBeVisible();
  await expect(page.getByTestId('what-to-eat-toggle')).toBeVisible();

  // Wait briefly for mobile QuickPreview enter transition to settle, then verify zero flashes occurred
  await page.waitForTimeout(350);
  const handoffAudit = await page.evaluate(() => {
    const win = window as unknown as {
      __handoffAudit?: { fallbackFlashes: number; sheetFlashes: number; stop: () => void };
    };
    win.__handoffAudit?.stop();
    return {
      fallbackFlashes: win.__handoffAudit?.fallbackFlashes ?? -1,
      sheetFlashes: win.__handoffAudit?.sheetFlashes ?? -1,
    };
  });
  expect(handoffAudit.fallbackFlashes).toBe(0);
  expect(handoffAudit.sheetFlashes).toBe(0);
  const beforeDrag = await shell.getAttribute('data-map-center');
  await page.mouse.move(195, 220);
  await page.mouse.down();
  await page.mouse.move(140, 260, { steps: 6 });
  await page.mouse.up();
  // MapLibre publishes the dragged center on moveend, after inertia settles.
  await expect.poll(() => shell.getAttribute('data-map-center')).not.toBe(beforeDrag);

  const centerBeforeClose = parseCenter(await shell.getAttribute('data-map-center'));
  const zoomBeforeClose = Number(await shell.getAttribute('data-map-zoom'));

  // 4. Click × on QuickPreviewCard -> closes preview & preserves EXACT current center & zoom (no fly-back)
  await page.getByTestId('quick-preview-close').click();
  await expect(page.getByTestId('mobile-quick-preview-container')).toHaveCount(0, {
    timeout: 2000,
  });
  await expect(shell).toHaveAttribute('data-selected-restaurant-id', '');

  // Wait 500ms to confirm no delayed camera easeTo or snap-back happens
  await page.waitForTimeout(500);
  const centerAfterClose = parseCenter(await shell.getAttribute('data-map-center'));
  const zoomAfterClose = Number(await shell.getAttribute('data-map-zoom'));
  expect(centerAfterClose[0]).toBeCloseTo(centerBeforeClose[0], 5);
  expect(centerAfterClose[1]).toBeCloseTo(centerBeforeClose[1], 5);
  expect(zoomAfterClose).toBeCloseTo(zoomBeforeClose, 3);

  // 5. Normal manual selection from list opens QuickPreviewCard WITHOUT 再抽一間 button
  await page.locator('[data-testid^="restaurant-card-"]').first().click();
  await expect(page.getByTestId('quick-preview-card')).toBeVisible();
  await expect(page.getByTestId('quick-preview-redraw-btn')).toHaveCount(0);
  await expect(page.getByTestId('quick-preview-edit-radar')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('平板可中斷掃描還原視角、重複點擊只抽一次、連續重抽正常且關閉不跳回', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'WebGL camera coverage on Chromium');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  const shell = page.getByTestId('campus-map-shell');
  await expect(shell).toHaveAttribute('data-map-status', /ready|degraded/);
  const initialCenter = parseCenter(await shell.getAttribute('data-map-center'));

  // Rapid double-click triggers single scan; Escape mid-scan cancels and restores pre-scan camera
  const dlg = await enterRadar(page);
  const start = dlg.getByText('幫我抽一間');
  await start.evaluate((el: HTMLButtonElement) => {
    el.click();
    el.click();
  });
  await expect(dlg).toHaveAttribute('data-phase', 'scan');
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0, { timeout: 2500 });
  await expect(page.locator('[data-radar-map]')).toHaveCount(0);

  await page.waitForTimeout(200);
  const restoredCenter = parseCenter(await shell.getAttribute('data-map-center'));
  expect(restoredCenter[0]).toBeCloseTo(initialCenter[0], 4);
  expect(restoredCenter[1]).toBeCloseTo(initialCenter[1], 4);

  // Run full draw -> consecutive redraw -> close keeps winner viewport
  const dlg2 = await enterRadar(page);
  await dlg2.getByText('幫我抽一間').evaluate((el: HTMLButtonElement) => {
    el.click();
    el.click();
  });
  await expect(dlg2.getByTestId('radar-stage')).toHaveAttribute('data-live', 'true');
  await expect(dlg2).toHaveCount(0, { timeout: 15000 });

  const preview = page.getByTestId('quick-preview-card');
  await expect(preview).toBeVisible();
  const winner1 = await preview.locator('h2').innerText();

  // Consecutive redraw from QuickPreviewCard enters round 2 with 57 dots
  await page.getByTestId('quick-preview-redraw-btn').click();
  const redrawDlg = page.getByRole('dialog', { name: '餐廳雷達' });
  await expect(redrawDlg).toHaveAttribute('data-phase', 'scan');
  await expect(redrawDlg.locator('.radar-point')).toHaveCount(57);
  await expect(redrawDlg).toHaveCount(0, { timeout: 15000 });

  await expect(preview).toBeVisible();
  await expect(preview.locator('h2')).not.toHaveText(winner1);

  const centerBeforeClose = parseCenter(await shell.getAttribute('data-map-center'));
  const zoomBeforeClose = Number(await shell.getAttribute('data-map-zoom'));

  await page.getByTestId('quick-preview-close').click();
  await expect(page.getByTestId('mobile-quick-preview-container')).toHaveCount(0, {
    timeout: 2000,
  });
  await page.waitForTimeout(450);

  const centerAfterClose = parseCenter(await shell.getAttribute('data-map-center'));
  const zoomAfterClose = Number(await shell.getAttribute('data-map-zoom'));
  expect(centerAfterClose[0]).toBeCloseTo(centerBeforeClose[0], 5);
  expect(centerAfterClose[1]).toBeCloseTo(centerBeforeClose[1], 5);
  expect(zoomAfterClose).toBeCloseTo(zoomBeforeClose, 3);
  expect(errors).toEqual([]);
});

test('桌面淺色模式：Scheme B 圓點一致、詳情頁返回保留重抽且關閉不移動鏡頭', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'WebGL camera coverage on Chromium');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  const shell = page.getByTestId('campus-map-shell');
  await expect(shell).toHaveAttribute('data-map-status', /ready|degraded/);

  const dlg = await enterRadar(page);
  await dlg.getByText('幫我抽一間').click();
  const stage = dlg.getByTestId('radar-stage');
  await expect(stage).toBeVisible();

  // Verify Scheme B light dot color (#DF473D) and white stroke (#FFFFFF)
  const lightDot = await stage.evaluate((el) => {
    const dot = el.querySelector<HTMLElement>('.radar-point');
    const style = dot ? getComputedStyle(dot, '::after') : null;
    return {
      bg: style?.backgroundColor ?? '',
      stroke: style?.borderTopColor ?? '',
    };
  });
  expect(lightDot.bg).toBe('rgb(223, 71, 61)');
  expect(lightDot.stroke).toBe('rgb(255, 255, 255)');

  // Wait for handoff to desktop floating QuickPreviewCard
  await expect(dlg).toHaveCount(0, { timeout: 20000 });
  const preview = page.getByTestId('quick-preview-card');
  await expect(preview).toBeVisible();
  const winnerTitle = await preview.locator('h2').innerText();
  await expect(page.getByTestId('quick-preview-redraw-btn')).toBeVisible();

  // Navigate to detail page and back -> QuickPreviewCard & redraw preserved
  await page.getByTestId('quick-preview-detail-link').click();
  await expect(page).toHaveURL(/\/restaurant\//);
  await page.getByTestId('detail-back-link').click();
  await expect(page.getByTestId('home-page')).toBeVisible();
  await expect(shell).toHaveAttribute('data-map-status', /ready|degraded/);
  await expect(preview).toBeVisible();
  await expect(preview.locator('h2')).toHaveText(winnerTitle);
  await expect(page.getByTestId('quick-preview-redraw-btn')).toBeVisible();

  const centerBeforeClose = parseCenter(await shell.getAttribute('data-map-center'));
  const zoomBeforeClose = Number(await shell.getAttribute('data-map-zoom'));
  await page.getByTestId('quick-preview-close').click();
  await expect(preview).toHaveCount(0);
  await page.waitForTimeout(450);

  const centerAfterClose = parseCenter(await shell.getAttribute('data-map-center'));
  const zoomAfterClose = Number(await shell.getAttribute('data-map-zoom'));
  expect(centerAfterClose[0]).toBeCloseTo(centerBeforeClose[0], 5);
  expect(centerAfterClose[1]).toBeCloseTo(centerBeforeClose[1], 5);
  expect(zoomAfterClose).toBeCloseTo(zoomBeforeClose, 3);
  expect(errors).toEqual([]);
});

test('掃描圓包住全部點位，順時針淘汰後交接原生快速預覽並支援再抽一間', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() =>
    Object.defineProperty(window, 'WebGL2RenderingContext', { value: undefined }),
  );
  await page.goto('/');

  const dlg = await enterRadar(page);
  await dlg.getByText('幫我抽一間').click();

  const stage = dlg.getByTestId('radar-stage');
  await expect(stage).toHaveAttribute('data-sweep', 'true', { timeout: 3000 });
  const remaining = stage.locator('.radar-point:not([data-passed])');
  await expect.poll(() => remaining.count()).toBeLessThan(58);
  await expect(remaining).not.toHaveCount(1);

  const outside = await stage.evaluate((el) => {
    const ring = el.querySelector('.radar-rings')!;
    const rect = el.getBoundingClientRect();
    return Array.from(el.querySelectorAll('.radar-point')).filter((dot) => {
      const d = dot.getBoundingClientRect();
      return (
        Math.hypot(d.x - rect.x - rect.width / 2, d.y - rect.y - rect.height / 2) + 5 >
        ring.clientWidth / 2
      );
    }).length;
  });
  expect(outside).toBe(0);

  await expect(stage).toHaveAttribute('data-lock', 'true', { timeout: 12000 });
  await expect(remaining).toHaveCount(1);
  await expect(remaining).toHaveAttribute('data-winner', 'true');

  await expect
    .poll(() =>
      stage.evaluate((el) => {
        const ring = el.querySelector<HTMLElement>('.radar-rings')!;
        return ring.getBoundingClientRect().width / ring.offsetWidth;
      }),
    )
    .toBeLessThan(0.65);

  // Handoff to native QuickPreviewCard
  await expect(dlg).toHaveCount(0, { timeout: 10000 });
  const preview = page.getByTestId('quick-preview-card');
  await expect(preview).toBeVisible();

  await expect(page.locator('.radar-burst b')).toHaveCount(12);
  await expect(page.locator('.radar-burst')).toHaveCount(0);
  // Trigger redraw and verify 57 remaining dots, then cancel cleanly with Escape
  await page.getByTestId('quick-preview-redraw-btn').click();
  const redrawDlg = page.getByRole('dialog', { name: '餐廳雷達' });
  await expect(redrawDlg.locator('.radar-point')).toHaveCount(57);
  await page.keyboard.press('Escape');
  await expect(redrawDlg).toHaveCount(0, { timeout: 2500 });
});
