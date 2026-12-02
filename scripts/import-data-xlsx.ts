import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import type { DiningZone, Restaurant } from '../src/features/restaurants/data/schema.ts';
import { planExcelWorkbookImport } from '../src/features/restaurants/domain/excelImporter.ts';
import type { PendingCandidatesFile } from '../src/features/restaurants/domain/excelSchema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv: string[]): {
  inputPath: string | null;
  apply: boolean;
  forceHash: boolean;
} {
  let inputPath: string | null = null;
  let apply = false;
  let forceHash = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === '--input' || arg === '-i') && argv[i + 1]) {
      inputPath = path.resolve(ROOT, argv[i + 1]!);
      i += 1;
    } else if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dry-run') {
      apply = false;
    } else if (arg === '--force-hash') {
      forceHash = true;
    }
  }

  return { inputPath, apply, forceHash };
}

function writeJsonAtomically(targetPath: string, data: unknown): void {
  const tmpPath = `${targetPath}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

async function main() {
  const { inputPath, apply, forceHash } = parseArgs(process.argv.slice(2));
  if (!inputPath) {
    console.error(
      '用法：pnpm import:data:xlsx --input exports/CCU_Eats_餐廳資料總表.xlsx [--dry-run | --apply] [--force-hash]',
    );
    process.exit(1);
  }
  if (!fs.existsSync(inputPath)) {
    console.error(`❌ 找不到輸入 Excel 檔案：${inputPath}`);
    process.exit(1);
  }

  const restaurantsPath = path.join(ROOT, 'data', 'restaurants.json');
  const zonesPath = path.join(ROOT, 'data', 'dining-zones.json');
  const candidatesPath = path.join(ROOT, 'data', 'candidates', 'pending-restaurants.json');

  const existingRestaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf8')) as Restaurant[];
  const diningZones = JSON.parse(fs.readFileSync(zonesPath, 'utf8')) as DiningZone[];
  const existingCandidatesFile = JSON.parse(
    fs.readFileSync(candidatesPath, 'utf8'),
  ) as PendingCandidatesFile;

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(inputPath);

  const plan = planExcelWorkbookImport({
    workbook,
    existingRestaurants,
    existingCandidatesFile,
    diningZones,
    forceIgnoreHashMismatch: forceHash,
  });

  console.log(`=== CCU Eats Excel 匯入預覽 (${apply ? '--apply' : '--dry-run'}) ===`);
  console.log(`輸入檔案：${path.relative(ROOT, inputPath)}`);
  console.log(
    `版本資訊：schema=${plan.metadata.excelSchemaVersion ?? '未知'}｜excelHash=${plan.metadata.excelDataHash ?? '無'}｜currentHash=${plan.metadata.currentDataHash}｜hashMatch=${plan.metadata.hashMatched}`,
  );
  console.log(
    `變更統計：更新餐廳=${plan.stats.updatedRestaurants}｜新增正式=${plan.stats.addedRestaurants}｜自動分流候選=${plan.stats.routedCandidates}｜更新候選=${plan.stats.updatedCandidates}｜新增歇業=${plan.stats.addedClosed}｜總欄位差異=${plan.stats.totalDiffs}`,
  );

  if (plan.diffs.length > 0) {
    console.log('\n[欄位差異明細]');
    for (const d of plan.diffs.slice(0, 40)) {
      console.log(
        `  - [${d.action}] ${d.sheet} / ${d.restaurantId}.${d.field}: ${JSON.stringify(d.oldValue)} -> ${JSON.stringify(d.newValue)}`,
      );
    }
    if (plan.diffs.length > 40) {
      console.log(`  ... 其餘 ${plan.diffs.length - 40} 項差異略`);
    }
  }

  if (plan.tagProposals.length > 0) {
    console.log('\n[新標籤提案審查]');
    for (const p of plan.tagProposals) {
      console.log(`  - [${p.status}] ${p.category}:${p.tagId} (${p.label}) — ${p.reason}`);
    }
  }

  if (plan.warnings.length > 0) {
    console.log(`\n[WARNING] 共 ${plan.warnings.length} 項提醒：`);
    for (const w of plan.warnings) {
      console.log(`  - [${w.code}] ${w.sheet}#${w.row} (${w.target}): ${w.message}`);
    }
  }

  if (plan.errors.length > 0) {
    console.error(`\n❌ [ERROR] 共 ${plan.errors.length} 項阻斷錯誤（禁止寫入）：`);
    for (const e of plan.errors) {
      console.error(`  - [${e.code}] ${e.sheet}#${e.row} (${e.target}): ${e.message}`);
    }
    process.exit(1);
  }

  if (!apply) {
    console.log(
      '\n✅ Dry-run 通過（0 Errors，未寫入任何檔案）。確認無誤後可加上 --apply 正式寫入。',
    );
    return;
  }

  if (!plan.canApply) {
    console.error('\n❌ 驗證未通過，拒絕寫入。');
    process.exit(1);
  }

  writeJsonAtomically(restaurantsPath, plan.mergedRestaurants);
  writeJsonAtomically(candidatesPath, plan.mergedCandidatesFile);
  console.log(
    `\n✅ 已原子寫入 data/restaurants.json（${plan.mergedRestaurants.length} 家）與 data/candidates/pending-restaurants.json（${plan.mergedCandidatesFile.candidates.length} 家候選）。`,
  );
  console.log('建議接著執行：pnpm validate:data && pnpm export:data:xlsx');
}

main().catch((err) => {
  console.error('❌ Excel 匯入執行失敗：', err);
  process.exit(1);
});
