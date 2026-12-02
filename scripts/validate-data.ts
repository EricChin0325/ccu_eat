import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { validateRestaurantDataset } from '../src/features/restaurants/domain/dataValidator.ts';

const rootDir = process.cwd();
const zonesPath = path.join(rootDir, 'data', 'dining-zones.json');
const restaurantsPath = path.join(rootDir, 'data', 'restaurants.json');

const strictWarnings = process.argv.includes('--strict-warnings');

function readJsonFile(filePath: string): unknown {
  const text = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(text);
}

try {
  const diningZonesRaw = readJsonFile(zonesPath);
  const restaurantsRaw = readJsonFile(restaurantsPath);

  const result = validateRestaurantDataset({
    diningZonesRaw,
    restaurantsRaw,
  });

  console.log('=== CCU Eats 資料驗證報告 (pnpm validate:data) ===');
  console.log(
    `生活圈數量：${result.stats.diningZoneCount}｜正式餐廳數量：${result.stats.restaurantCount}｜已查證：${result.stats.verifiedCount}｜逾期項目：${result.stats.staleCount}`,
  );
  console.log(`各生活圈分布：${JSON.stringify(result.stats.byZone)}`);

  if (result.errors.length > 0) {
    console.error(`\n[ERROR] 共 ${result.errors.length} 項致命錯誤：`);
    for (const err of result.errors) {
      console.error(`  - [${err.code}] ${err.target}: ${err.message}`);
    }
  }

  if (result.warnings.length > 0) {
    console.warn(`\n[WARNING] 共 ${result.warnings.length} 項待補完／覆核提醒：`);
    for (const warn of result.warnings) {
      console.warn(`  - [${warn.code}] ${warn.target}: ${warn.message}`);
    }
  }

  if (!result.valid) {
    console.error('\n❌ 資料驗證失敗：請修正所有 ERROR 後再提交。');
    process.exit(1);
  }

  if (strictWarnings && result.warnings.length > 0) {
    console.error('\n❌ 嚴格模式啟用且存在 WARNING。');
    process.exit(1);
  }

  console.log('\n✅ 資料驗證通過（0 Errors）。');
} catch (error) {
  console.error('❌ 無法讀取或解析資料檔案：', error instanceof Error ? error.message : error);
  process.exit(1);
}
