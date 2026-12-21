import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DiningZone, Restaurant } from '../src/features/restaurants/data/schema.ts';
import { buildCcuEatsWorkbook } from '../src/features/restaurants/domain/excelExporter.ts';
import type {
  InternalPriceResearchFile,
  PendingCandidatesFile,
} from '../src/features/restaurants/domain/excelSchema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv: string[]): { output: string } {
  let output = path.join(ROOT, 'exports', 'CCU_Eats_餐廳資料總表.xlsx');
  for (let i = 0; i < argv.length; i += 1) {
    if ((argv[i] === '--output' || argv[i] === '-o') && argv[i + 1]) {
      output = path.resolve(ROOT, argv[i + 1]!);
      i += 1;
    }
  }
  return { output };
}

function getGitCommitShort(): string {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

async function main() {
  const { output } = parseArgs(process.argv.slice(2));
  const restaurants = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'restaurants.json'), 'utf8'),
  ) as Restaurant[];
  const diningZones = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'dining-zones.json'), 'utf8'),
  ) as DiningZone[];
  const candidatesFile = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'candidates', 'pending-restaurants.json'), 'utf8'),
  ) as PendingCandidatesFile;

  const researchPath = path.join(ROOT, 'data', 'research', 'internal-price-research.json');
  const internalPriceResearch = fs.existsSync(researchPath)
    ? (JSON.parse(fs.readFileSync(researchPath, 'utf8')) as InternalPriceResearchFile)
    : null;

  const gitCommit = getGitCommitShort();
  const result = buildCcuEatsWorkbook({
    restaurants,
    diningZones,
    candidatesFile,
    internalPriceResearch,
    gitCommit,
  });

  fs.mkdirSync(path.dirname(output), { recursive: true });
  const tmpPath = `${output}.tmp`;
  await result.workbook.xlsx.writeFile(tmpPath);
  fs.renameSync(tmpPath, output);

  console.log('=== CCU Eats Excel 匯出完成 (pnpm export:data:xlsx) ===');
  console.log(`輸出檔案：${path.relative(ROOT, output)}`);
  console.log(`工作表數：${result.sheetNames.length}（${result.sheetNames.join(' / ')}）`);
  console.log(
    `正式餐廳：${restaurants.length}｜候選餐廳：${candidatesFile.candidates.length}｜歇業排除：${candidatesFile.excludedClosed.length}｜內部研究價格紀錄：${internalPriceResearch?.records.length ?? 0}`,
  );
  console.log(
    `驗證狀態：${result.validationSummary.errors.length} Errors / ${result.validationSummary.warnings.length} Warnings｜dataHash: ${result.dataHash}｜commit: ${gitCommit}`,
  );
}

main().catch((err) => {
  console.error('❌ Excel 匯出失敗：', err);
  process.exit(1);
});
