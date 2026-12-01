import { chromium } from '@playwright/test';

const COUNTS = [30, 50, 100];
const BASE_URL = process.env.PERF_BASE_URL ?? 'http://127.0.0.1:5173';
const LABEL = process.env.PERF_LABEL ?? 'run';

async function benchmarkCount(browser, count) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();

  await page.goto(`${BASE_URL}/tests/perf/perf-harness.html?count=${count}`, {
    waitUntil: 'domcontentloaded',
  });

  await page.waitForFunction(
    () => {
      const el = document.querySelector('[data-testid="campus-map-shell"]');
      return el && el.getAttribute('data-map-status') === 'ready';
    },
    { timeout: 25_000 },
  );
  await page.waitForTimeout(400);

  const beforeStats = await page.evaluate(() => ({
    domMarkerElements: document.querySelectorAll('.maplibregl-marker').length,
    totalMapDomNodes: document.querySelectorAll('.maplibregl-map *').length,
    renderCountBefore: window.__PERF_RENDER_COUNT__ ?? 0,
  }));

  await page.evaluate(() => {
    const samples = [];
    let last = performance.now();
    let running = true;
    const step = (now) => {
      samples.push(now - last);
      last = now;
      if (running) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    window.__STOP_SAMPLER__ = () => {
      running = false;
      return samples;
    };
  });

  const canvas = page.locator('.maplibregl-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('Canvas bounding box missing');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  const drags = [
    [cx, cy, cx - 120, cy - 90, 12],
    [cx - 80, cy - 40, cx + 120, cy + 80, 12],
    [cx + 60, cy + 40, cx - 100, cy + 70, 10],
    [cx, cy, cx + 90, cy - 110, 6],
  ];

  for (const [x1, y1, x2, y2, steps] of drags) {
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move(x2, y2, { steps });
    await page.mouse.up();
    await page.waitForTimeout(180);
  }

  await page.locator('.maplibregl-ctrl-zoom-in').click();
  await page.waitForTimeout(300);
  await page.locator('.maplibregl-ctrl-zoom-out').click();
  await page.waitForTimeout(350);

  const after = await page.evaluate(() => {
    const samples = window.__STOP_SAMPLER__();
    const sorted = [...samples].sort((a, b) => a - b);
    const avg = samples.reduce((s, v) => s + v, 0) / Math.max(1, samples.length);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const max = sorted[sorted.length - 1] ?? 0;
    const dropped = samples.filter((ms) => ms > 25).length;
    return {
      frameCount: samples.length,
      avgFrameMs: Number(avg.toFixed(2)),
      p95FrameMs: Number(p95.toFixed(2)),
      maxFrameMs: Number(max.toFixed(2)),
      droppedFramesOver25ms: dropped,
      effectiveFps: Number((1000 / Math.max(1, avg)).toFixed(1)),
      renderCountAfter: window.__PERF_RENDER_COUNT__ ?? 0,
    };
  });

  await context.close();

  return {
    label: LABEL,
    markerCount: count,
    domMarkerElements: beforeStats.domMarkerElements,
    totalMapDomNodes: beforeStats.totalMapDomNodes,
    reactRendersDuringInteraction: after.renderCountAfter - beforeStats.renderCountBefore,
    ...after,
  };
}

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
});

const results = [];
for (const count of COUNTS) {
  results.push(await benchmarkCount(browser, count));
}
await browser.close();
console.log(JSON.stringify(results, null, 2));
