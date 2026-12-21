import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Restaurant } from '../src/features/restaurants/data/schema.ts';
import type { PendingCandidatesFile } from '../src/features/restaurants/domain/excelSchema.ts';
import { buildFieldworkWorkbook } from '../src/features/restaurants/domain/fieldworkExporter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv: string[]): { output: string } {
  let output = path.join(ROOT, 'exports', 'CCU_Eats_人工資料蒐集版.xlsx');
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
  const candidatesFile = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'data', 'candidates', 'pending-restaurants.json'), 'utf8'),
  ) as PendingCandidatesFile;

  const gitCommit = getGitCommitShort();
  const result = buildFieldworkWorkbook({
    restaurants,
    candidatesFile,
    gitCommit,
  });

  fs.mkdirSync(path.dirname(output), { recursive: true });
  const tmpPath = `${output}.tmp`;
  await result.workbook.xlsx.writeFile(tmpPath);
  fs.renameSync(tmpPath, output);

  console.log('=== CCU Eats 人工資料蒐集版 Excel 匯出完成 (pnpm export:data:fieldwork) ===');
  console.log(`輸出檔案：${path.relative(ROOT, output)}`);
  console.log(`工作表數：${result.sheetNames.length}（${result.sheetNames.join(' / ')}）`);
  console.log(
    `涵蓋店家：共 ${result.stats.totalRestaurants} 家（正式 ${result.stats.productionCount} + 候選 ${result.stats.candidateCount}）｜高優先調查：${result.stats.highPrioritySurveyCount} 家`,
  );
  console.log(
    `標籤治理：正式啟用 ${result.stats.officialTagCount} 個（核心非料理 ${result.stats.coreNonCuisineTagCount} 個｜核准料理細分類 ${result.stats.approvedSubcategoryCount} 個｜暫緩細分類 ${result.stats.deferredSubcategoryCount} 個）｜封存歷史決策 ${result.stats.archivedDecisionCount} 個｜dataHash: ${result.dataHash}｜commit: ${gitCommit}`,
  );
}

main().catch((err) => {
  console.error('❌ 人工資料蒐集版匯出失敗：', err);
  process.exit(1);
});
