import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import type { DiningZone, Restaurant } from '../src/features/restaurants/data/schema.ts';
import type { PendingCandidatesFile } from '../src/features/restaurants/domain/excelSchema.ts';
import {
  convertFieldworkWorkbooks,
  type FieldworkWorkbookInput,
} from '../src/features/restaurants/domain/fieldworkConverter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv: string[]): {
  inputs: string[];
  outEngineeringXlsx: string | null;
  forceHash: boolean;
} {
  const inputs: string[] = [];
  let outEngineeringXlsx: string | null = null;
  let forceHash = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if ((arg === '--input' || arg === '-i') && argv[i + 1]) {
      inputs.push(path.resolve(ROOT, argv[i + 1]!));
      i += 1;
    } else if ((arg === '--out-xlsx' || arg === '-o') && argv[i + 1]) {
      outEngineeringXlsx = path.resolve(ROOT, argv[i + 1]!);
      i += 1;
    } else if (arg === '--force-hash') {
      forceHash = true;
    } else if (!arg.startsWith('-')) {
      inputs.push(path.resolve(ROOT, arg));
    }
  }

  return { inputs, outEngineeringXlsx, forceHash };
}

async function main() {
  const { inputs, outEngineeringXlsx, forceHash } = parseArgs(process.argv.slice(2));
  if (inputs.length === 0) {
    console.error(
      '用法：pnpm convert:data:fieldwork --input <人工版A.xlsx> [--input <人工版B.xlsx>] [--out-xlsx <工程版預覽輸出.xlsx>] [--force-hash]',
    );
    console.error(
      '（安全原則：本工具僅執行轉換、多人衝突檢查與既有 Importer Dry-run，絕不自動改寫正式 JSON）',
    );
    process.exit(1);
  }

  const workbooks: FieldworkWorkbookInput[] = [];
  for (const filePath of inputs) {
    if (!fs.existsSync(filePath)) {
      console.error(`❌ 找不到人工工作簿檔案：${filePath}`);
      process.exit(1);
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(filePath);
    workbooks.push({ label: path.basename(filePath), workbook: wb });
  }

  const existingRestaurants = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'restaurants.json'), 'utf8'),
  ) as Restaurant[];
  const diningZones = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'dining-zones.json'), 'utf8'),
  ) as DiningZone[];
  const existingCandidatesFile = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'candidates', 'pending-restaurants.json'), 'utf8'),
  ) as PendingCandidatesFile;

  const result = convertFieldworkWorkbooks({
    workbooks,
    existingRestaurants,
    existingCandidatesFile,
    diningZones,
    forceIgnoreHashMismatch: forceHash,
  });

  console.log('=== CCU Eats 人工資料蒐集版安全轉換與差異報告 (Dry-run) ===');
  console.log(`輸入工作簿（${workbooks.length} 份）：${workbooks.map((w) => w.label).join('、')}`);
  console.log(`現行正式資料指紋：${result.metadata.currentDataHash}`);
  for (const m of result.metadata.workbookMeta) {
    console.log(
      `  - ${m.label}: format=${m.formatVersion ?? '未知'}｜engSchema=${m.engineeringSchemaVersion ?? '未知'}｜hash=${m.dataHash ?? '無'}｜hashMatch=${m.hashMatched}`,
    );
  }
  console.log(
    `變更統計：修改正式=${result.stats.modifiedRestaurants}｜新增候選=${result.stats.addedCandidates}｜更新候選=${result.stats.updatedCandidates}｜升格申請=${result.stats.promotionRequests}｜標籤異動=${result.stats.tagChanges}｜新標籤提案=${result.stats.tagProposals}｜價格異動=${result.stats.priceChanges}｜時段異動=${result.stats.hoursChanges}｜照片紀錄=${result.stats.photoRecords}`,
  );
  console.log(
    `審查摘要：合併衝突=${result.stats.mergeConflicts}｜待人工確認=${result.stats.manualReviewCount}｜Warnings=${result.warnings.length}｜Errors=${result.errors.length}`,
  );

  if (result.diffs.length > 0) {
    console.log('\n[欄位前後差異]');
    for (const d of result.diffs.slice(0, 40)) {
      console.log(
        `  - [${d.category}] (${d.sourceWorkbook}) ${d.targetName}.${d.field}: ${JSON.stringify(d.oldValue)} -> ${JSON.stringify(d.newValue)}`,
      );
    }
  }

  if (result.conflicts.length > 0) {
    console.error('\n❌ [多人編輯欄位衝突 — 已停止自動合併]');
    for (const c of result.conflicts) {
      console.error(
        `  - ${c.sheet} / ${c.targetName}.${c.field} (原值=${JSON.stringify(c.baselineValue)}): ${c.entries.map((e) => `${e.workbookLabel}=${JSON.stringify(e.value)}`).join(' vs. ')}`,
      );
    }
  }

  if (result.manualReviewItems.length > 0) {
    console.log('\n[待人工審查清單]');
    for (const item of result.manualReviewItems) {
      console.log(`  - [${item.kind}] (${item.workbookLabel}) ${item.target}: ${item.summary}`);
    }
  }

  if (result.warnings.length > 0) {
    console.log(`\n[WARNING] 共 ${result.warnings.length} 項：`);
    for (const w of result.warnings) {
      console.log(`  - [${w.code}] ${w.workbookLabel} / ${w.sheet}#${w.row}: ${w.message}`);
    }
  }

  if (result.errors.length > 0) {
    console.error(`\n❌ [ERROR] 共 ${result.errors.length} 項阻斷錯誤：`);
    for (const e of result.errors) {
      console.error(`  - [${e.code}] ${e.workbookLabel} / ${e.sheet}#${e.row}: ${e.message}`);
    }
    process.exit(1);
  }

  if (result.engineeringDryRunPlan) {
    console.log(
      `\n[既有工程版 Importer Dry-run 驗證] canApply=${result.engineeringDryRunPlan.canApply}｜Errors=${result.engineeringDryRunPlan.errors.length}｜Warnings=${result.engineeringDryRunPlan.warnings.length}｜總差異=${result.engineeringDryRunPlan.stats.totalDiffs}`,
    );
  }

  if (outEngineeringXlsx && result.engineeringWorkbook) {
    fs.mkdirSync(path.dirname(outEngineeringXlsx), { recursive: true });
    const tmp = `${outEngineeringXlsx}.tmp`;
    await result.engineeringWorkbook.xlsx.writeFile(tmp);
    fs.renameSync(tmp, outEngineeringXlsx);
    console.log(
      `\n📦 已產出可供 PO 審查之轉換後工程版工作簿：${path.relative(ROOT, outEngineeringXlsx)}`,
    );
    console.log(
      '下一步請由產品負責人審查後執行：pnpm import:data:xlsx --input <檔案> --dry-run / --apply',
    );
  } else {
    console.log('\n✅ 人工工作簿安全轉換與 Dry-run 通過（0 Errors，未寫入正式 JSON）。');
  }
}

main().catch((err) => {
  console.error('❌ 人工資料轉換失敗：', err);
  process.exit(1);
});
