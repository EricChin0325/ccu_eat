import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
const read = (name) => JSON.parse(readFileSync('data/' + name + '.json', 'utf8'));
const allowed = new Set();
for (const r of read('restaurants')) {
  for (const p of r.menu?.menuPhotos ?? []) {
    if (!p.url.startsWith('/menus/')) continue;
    assert.match(p.url, /^\/menus\/[a-zA-Z0-9-]+\.webp$/);
    assert.equal(p.licenseStatus, 'official_authorized');
    allowed.add(p.url.slice(1));
    allowed.add(p.url.slice(1).replace(/\.webp$/, '-thumb.webp'));
  }
}
const pending = read('candidates/pending-restaurants');
const forbidden = [
  'mock-restaurants',
  'pending-restaurants',
  'internal-price-research',
  'reasonExcludedFromPublic',
  'originalMinItemPrice',
  'movedMenuItems',
  'researchCategory',
  'reasonNotPublished',
  'mock-ccu-',
  'cand-',
  'isMockData:!0',
  '測試資料壓測',
  'debugLayer',
  'stressTest',
  read('research/internal-price-research').policyVersion,
  ...read('fixtures/mock-restaurants').flatMap((r) => [r.name, r.slug, r.id]),
  ...pending.candidates.flatMap((r) => [r.name, r.candidateId]),
  ...pending.excludedClosed.map((r) => r.name),
];
const files = readdirSync('dist', { recursive: true }).filter((f) =>
  statSync('dist/' + f).isFile(),
);
assert(files.includes('index.html'));
for (const f of files) {
  const bytes = readFileSync('dist/' + f);
  if (allowed.delete(f)) {
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    assert(bytes.equals(readFileSync('public/' + f)));
    continue;
  }
  assert(/\.(html|svg|js|css)$/.test(f) || f === 'routing/ccu-road-graph.v1.json', f);
  const content = f + bytes.toString();
  for (const key of forbidden) assert(!content.includes(key), f + ' contains ' + key);
}
assert.deepEqual([...allowed], []);
console.log('已檢查公開檔案', files.length);
