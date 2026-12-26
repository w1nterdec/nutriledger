#!/usr/bin/env node
/**
 * 种子流水线（代码在仓内，产物在仓外 —— 分发形态已拍板：公开仓不装成分表数据）
 *
 * 用法：
 *   node tools/seed/build.ts --source <原始csv> --overlay <人工定性json> --out <仓外目录>
 *
 * 输入：
 *   --source   源数据 CSV（每 100 g 营养值，列名见 README；数值留空 = 未知，绝不补 0）
 *   --overlay  人工定性 overlay（state/食部/类目/别名/份量），缺项条目进打标队列、不进 seed.json
 * 输出（全部写在 --out，必须在仓库外）：
 *   seed.json / manifest.json / qa-report.json
 *
 * 确定性：重跑字节一致。generated_at 取 SOURCE_DATE_EPOCH，缺省用 1970-01-01T00:00:00Z。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_VERSION } from '../../src/db/schema';
import { num, parseCsv } from './csv';
import { normName, stableSort } from './normalize';
import { quotaReport, validate } from './validate';
import type { CurateRecord, Manifest, QaIssue, SeedFood } from './types';

interface Args {
  source: string;
  overlay: string;
  out: string;
}

function parseArgs(argv: readonly string[]): Args {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const source = get('--source');
  const overlay = get('--overlay');
  const out = get('--out');
  if (!source || !overlay || !out) {
    throw new Error('用法: --source <csv> --overlay <json> --out <仓外目录>');
  }
  return { source, overlay, out };
}

/** 产物不得落进仓库：写进仓内 = 公开分发成分表衍生数据 */
function assertOutsideRepo(outDir: string): void {
  // 本文件在 app/tools/seed/，向上三层是仓库根
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  const target = resolve(outDir);
  const rel = relative(repoRoot, target);
  if (!rel.startsWith('..') && !isAbsolute(rel)) {
    throw new Error(`产物目录在仓库内（${target}），公开仓不放种子数据，请换到仓外目录`);
  }
}

const NUTRIENT_COLUMNS = [
  'kcal_100',
  'protein_100',
  'fat_100',
  'carb_100',
  'fiber_100',
  'sodium_100',
  'calcium_100',
  'iron_100',
  'added_sugar_100',
] as const;

function build(): void {
  const args = parseArgs(process.argv.slice(2));
  assertOutsideRepo(args.out);

  const sourceRows = parseCsv(readFileSync(args.source, 'utf8'));
  const overlayRaw = JSON.parse(readFileSync(args.overlay, 'utf8')) as CurateRecord[];
  const overlayIndex = new Map<string, CurateRecord>();
  for (const record of overlayRaw) {
    overlayIndex.set(`${record.source}:${record.source_ref}`, record);
  }

  const issues: QaIssue[] = [];
  const foods: SeedFood[] = [];
  const pending: string[] = [];
  const seen = new Set<string>();

  for (const row of sourceRows) {
    const source = (row.source ?? '') as CurateRecord['source'];
    const sourceRef = row.source_ref ?? '';
    const key = `${source}:${sourceRef}`;
    const curate = overlayIndex.get(key);

    if (!curate) {
      pending.push(key);
      continue;
    }

    const food: SeedFood = {
      id: key,
      name: row.name ?? '',
      name_norm: normName(row.name ?? ''),
      category: curate.category,
      source,
      source_ref: sourceRef,
      state: curate.state,
      basis: curate.edible_pct === null || curate.edible_pct === undefined ? 'per100g_as_sold' : 'per100g_edible',
      edible_pct: curate.edible_pct ?? null,
      kcal_100: num(row.kcal_100),
      protein_100: num(row.protein_100),
      fat_100: num(row.fat_100),
      carb_100: num(row.carb_100),
      fiber_100: num(row.fiber_100),
      sodium_100: num(row.sodium_100),
      calcium_100: num(row.calcium_100),
      iron_100: num(row.iron_100),
      added_sugar_100: num(row.added_sugar_100),
      quality_flags: [],
      license_note: curate.license_note ?? row.license_note ?? null,
      fetched_at: row.fetched_at ?? null,
      aliases: (curate.aliases ?? []).map((alias) => ({ alias, kind: 'synonym' as const })),
      portions: curate.portions ?? [],
      tier: curate.tier ?? 2,
    };

    const found = validate(food, seen);
    issues.push(...found);
    if (found.some((issue) => issue.level === 'error')) continue;

    seen.add(food.id);
    foods.push(food);
  }

  if (pending.length > 0) {
    issues.push({
      level: 'warning',
      source_ref: null,
      message: `${pending.length} 条源数据缺人工定性（state/类目/食部），已进打标队列、未写入 seed.json`,
    });
  }

  const ordered = stableSort(foods, (f) => f.id);
  const tier1 = ordered.filter((f) => f.tier === 1);

  const byCategory: Record<string, number> = {};
  const bySource: Record<string, number> = {};
  const byState: Record<string, number> = {};
  for (const food of ordered) {
    byCategory[food.category] = (byCategory[food.category] ?? 0) + 1;
    bySource[food.source] = (bySource[food.source] ?? 0) + 1;
    byState[food.state] = (byState[food.state] ?? 0) + 1;
  }

  const nullRate: Record<string, number> = {};
  for (const column of NUTRIENT_COLUMNS) {
    const missing = ordered.filter((f) => f[column] === null).length;
    nullRate[column] = ordered.length === 0 ? 0 : Math.round((missing / ordered.length) * 1000) / 1000;
  }

  const generatedAt = process.env.SOURCE_DATE_EPOCH
    ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString()
    : '1970-01-01T00:00:00.000Z';

  const dishes = ordered.filter((f) => f.source === 'recipe').length;
  const manifest: Manifest = {
    schema_version: SCHEMA_VERSION,
    generated_at: generatedAt,
    sources: [...new Set(ordered.map((f) => f.source))].sort(),
    counts: { total: ordered.length, tier1: tier1.length, dishes, by_category: byCategory, by_source: bySource, by_state: byState },
    null_rate: nullRate,
    qa: {
      errors: issues.filter((i) => i.level === 'error').length,
      warnings: issues.filter((i) => i.level === 'warning').length,
    },
  };

  const qaReport = { quota: quotaReport(ordered), pending, issues };

  mkdirSync(args.out, { recursive: true });
  writeFileSync(`${args.out}/seed.json`, `${JSON.stringify({ schema_version: SCHEMA_VERSION, foods: ordered }, null, 2)}\n`);
  writeFileSync(`${args.out}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(`${args.out}/qa-report.json`, `${JSON.stringify(qaReport, null, 2)}\n`);

  console.log(
    `seed: ${ordered.length} 条（精选 ${tier1.length} / 菜品 ${dishes}），待定性 ${pending.length}，` +
      `错误 ${manifest.qa.errors}，警告 ${manifest.qa.warnings} → ${resolve(args.out)}`,
  );
  if (manifest.qa.errors > 0) process.exitCode = 1;
}

build();
