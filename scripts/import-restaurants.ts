import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { DiningZoneSchema, RestaurantSchema } from '../src/features/restaurants/data/schema.ts';
import {
  csvRowToRawRestaurant,
  parseCsvText,
  planRestaurantImport,
} from '../src/features/restaurants/domain/dataImporter.ts';

function printUsage(): void {
  console.log(
    `用法：pnpm import:data --input <path.csv|path.json> [--target data/restaurants.json] [--dry-run]`,
  );
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const inputIdx = args.indexOf('--input');
const targetIdx = args.indexOf('--target');

const inputPathArg = inputIdx >= 0 ? args[inputIdx + 1] : undefined;
const targetPathArg = targetIdx >= 0 ? args[targetIdx + 1] : 'data/restaurants.json';

if (!inputPathArg) {
  printUsage();
  process.exit(1);
}

const rootDir = process.cwd();
const inputFile = path.resolve(rootDir, inputPathArg);
const targetFile = path.resolve(rootDir, targetPathArg ?? 'data/restaurants.json');
const zonesFile = path.resolve(rootDir, 'data/dining-zones.json');

const zonesRaw = JSON.parse(fs.readFileSync(zonesFile, 'utf8'));
const diningZones = Array.isArray(zonesRaw) ? zonesRaw.map((z) => DiningZoneSchema.parse(z)) : [];

const existingRaw = fs.existsSync(targetFile)
  ? JSON.parse(fs.readFileSync(targetFile, 'utf8'))
  : [];
const existingRestaurants = Array.isArray(existingRaw)
  ? existingRaw.map((r) => RestaurantSchema.parse(r))
  : [];

const rawText = fs.readFileSync(inputFile, 'utf8');
const incomingRaw: unknown[] = inputFile.endsWith('.csv')
  ? parseCsvText(rawText).map(csvRowToRawRestaurant)
  : JSON.parse(rawText);

const plan = planRestaurantImport({
  existingRestaurants,
  incomingRaw,
  diningZones,
});

console.log(`=== CCU Eats 餐廳資料匯入報告 ${dryRun ? '(DRY RUN)' : ''} ===`);
console.log(
  `新增：${plan.addedCount}｜更新：${plan.updatedCount}｜保護衝突：${plan.conflictCount}｜格式錯誤：${plan.errorCount}`,
);

for (const rec of plan.records) {
  console.log(
    `\n- [${rec.operation.toUpperCase()}] ${rec.incomingName} (id: ${rec.matchedId ?? 'N/A'})`,
  );
  if (rec.error) {
    console.error(`    錯誤：${rec.error}`);
  }
  for (const diff of rec.diffs) {
    console.log(
      `    [${diff.action}] ${diff.field}: ${JSON.stringify(diff.oldValue)} -> ${JSON.stringify(diff.newValue)}${diff.reason ? ` (${diff.reason})` : ''}`,
    );
  }
  for (const conflict of rec.conflicts) {
    console.warn(`    ⚠ 衝突保護：${conflict}`);
  }
}

if (plan.errorCount > 0) {
  console.error('\n❌ 存在格式錯誤，中止寫入。');
  process.exit(1);
}

if (dryRun) {
  console.log('\nℹ DRY RUN 模式完成，未修改目標檔案。');
  process.exit(0);
}

fs.writeFileSync(targetFile, `${JSON.stringify(plan.mergedRestaurants, null, 2)}\n`, 'utf8');
console.log(
  `\n✅ 已寫入更新後資料至 ${path.relative(rootDir, targetFile)}，請接著執行 pnpm validate:data 驗證。`,
);
