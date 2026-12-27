
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CURATED_USDA, type CuratedUsda } from './curated/usda-foods';
import { RECIPES } from './dishes';
import { loadFoods, loadNutrients, toSeedFood, type FoodDescription } from './usda';
import { normName } from './normalize';
import type { SeedFood } from './types';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

const US_NUTRIENT_LABELS = ['kcal_100', 'protein_100', 'fat_100', 'carb_100', 'fiber_100', 'sodium_100', 'calcium_100', 'iron_100'] as const;

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function scoreCandidate(candidate: FoodDescription, curated: CuratedUsda): number {
  const text = candidate.description.toLowerCase();
  const hits = curated.terms.filter((term) => text.includes(term.toLowerCase())).length;
  if (hits !== curated.terms.length) return curated.terms.length === 0 ? 0 : -1;
  for (const bad of curated.exclude ?? []) {
    if (text.includes(bad.toLowerCase())) return -1;
  }
  const junk = ['babyfood', 'infant', 'fast food', 'restaurant', 'usda commodity'];
  if (junk.some((word) => text.includes(word))) return -1;

  return 100 - candidate.description.length / 10 - hits;
}

function pick(curated: CuratedUsda, foods: FoodDescription[]): FoodDescription | null {
  if (curated.fdcId) return foods.find((f) => f.fdcId === curated.fdcId) ?? null;
  if (curated.terms.length === 0) return null;
  let best: FoodDescription | null = null;
  let bestScore = -1;
  for (const candidate of foods) {
    const score = scoreCandidate(candidate, curated);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
}

function main(): void {
  const dir = arg('--dir');
  const out = arg('--out');
  if (!dir || !out) {
    console.error('用法：pnpm seed:usda --dir <SR Legacy 目录> --out <仓外目录>');
    process.exit(1);
  }
  const outDir = resolve(out);
  const rel = relative(REPO_ROOT, outDir);
  const inside = rel !== '' && !rel.startsWith('..') && !rel.startsWith(`..${sep}`) && rel.toLowerCase() !== outDir.toLowerCase();
  if (inside || outDir === REPO_ROOT) {
    console.error(`产物目录在仓库内（${outDir}），公开仓不放种子数据，请换到仓外目录`);
    process.exit(1);
  }
  if (!existsSync(join(dir, 'food.csv'))) {
    console.error(`找不到 ${join(dir, 'food.csv')}`);
    process.exit(1);
  }

  const foods = loadFoods(dir);
  const nutrients = loadNutrients(dir);
  const fetchedAt = '2018-04';

  const curatedRows = CURATED_USDA.filter((x): x is CuratedUsda => Boolean(x));

  const seed: SeedFood[] = [];
  const descOf = new Map<string, string>();
  const unmatched: string[] = [];
  const rejected: string[] = [];

  for (const curated of curatedRows) {
    const candidate = pick(curated, foods);
    if (!candidate) {
      unmatched.push(curated.zh);
      continue;
    }
    const built = toSeedFood(
      {
        fdcId: candidate.fdcId,
        name: curated.zh,
        nameNorm: normName(curated.zh),
        category: curated.category,
        state: curated.state ?? 'raw',
        note: candidate.description,
      },
      foods,
      nutrients,
      fetchedAt,
    );
    if (!built) {
      rejected.push(`${curated.zh}（缺数值）`);
      continue;
    }

    const bad =
      (built.kcal_100 !== null && (built.kcal_100 < 0 || built.kcal_100 > 900)) ||
      [built.protein_100, built.fat_100, built.carb_100].some((v) => v !== null && (v < 0 || v > 100)) ||
      (built.sodium_100 !== null && (built.sodium_100 < 0 || built.sodium_100 > 40000));
    if (bad) {
      rejected.push(`${curated.zh}（数值越界）`);
      continue;
    }
    if (built.kcal_100 === null) {
      rejected.push(`${curated.zh}（无热量）`);
      continue;
    }
    seed.push(built);
    descOf.set(built.name, candidate.description);
  }


  const byName = new Map(seed.map((row) => [row.name, row]));
  const NUTRIENTS = ['kcal_100', 'protein_100', 'fat_100', 'carb_100', 'fiber_100', 'sodium_100', 'calcium_100', 'iron_100'] as const;
  const missingIngredient: string[] = [];
  for (const recipe of RECIPES) {
    const items = recipe.items.map((item) => ({ item, food: byName.get(item.name) }));
    const lacking = items.filter((x) => !x.food);
    if (lacking.length > 0) {
      missingIngredient.push(`${recipe.name}：缺 ${lacking.map((x) => x.item.name).join('、')}`);
      continue;
    }
    const productGrams = recipe.productGrams ?? recipe.items.reduce((sum, i) => sum + i.grams, 0);
    const dish: SeedFood = {
      id: `recipe:${recipe.name}`,
      name: recipe.name,
      name_norm: normName(recipe.name),
      category: 'composite_dish',
      source: 'recipe',
      source_ref: `recipe:${recipe.name}`,
      state: 'cooked',
      basis: 'per100g_as_sold',
      edible_pct: null,
      kcal_100: null,
      protein_100: null,
      fat_100: null,
      carb_100: null,
      fiber_100: null,
      sodium_100: null,
      calcium_100: null,
      iron_100: null,
      added_sugar_100: null,
      quality_flags: ['recipe_derived'],
      license_note: '配方推导（配料均来自公开数据源，逐条见 source_ref）',
      fetched_at: fetchedAt,
      aliases: [],
      portions: [{ label: '一份', grams: productGrams }],
      tier: 1,
    };
    for (const key of NUTRIENTS) {
      const known = items.filter((x) => x.food![key] !== null);
      if (known.length !== items.length) continue;
      const total = items.reduce((sum, x) => sum + ((x.food![key] as number) * x.item.grams) / 100, 0);
      (dish as unknown as Record<string, number>)[key] = Number(((total / productGrams) * 100).toFixed(1));
    }
    if (dish.kcal_100 === null) {
      missingIngredient.push(`${recipe.name}：热量未知`);
      continue;
    }
    seed.push(dish);
  }

  // 同一 fdc_id 被两条中文菜复用会撞 source_ref，构建期直接失败
  const seenRef = new Map<string, string>();
  for (const row of seed) {
    const prev = seenRef.get(row.source_ref ?? '');
    if (prev && prev !== row.name) {
      console.error(`策展表把同一来源给了两道菜：${prev} / ${row.name}（${row.source_ref}）`);
      process.exit(1);
    }
    seenRef.set(row.source_ref ?? '', row.name);
  }

  const nullRate: Record<string, number> = {};
  for (const label of US_NUTRIENT_LABELS) {
    const column = label as keyof SeedFood;
    const nul = seed.filter((row) => row[column] === null).length;
    nullRate[label] = seed.length === 0 ? 0 : Number((nul / seed.length).toFixed(3));
  }

  mkdirSync(outDir, { recursive: true });
  const seedJson = JSON.stringify(seed, null, 1);
  writeFileSync(join(outDir, 'seed.json'), seedJson, 'utf8');
  const manifest = {
    schema_version: 1,
    generated_at: process.env.SOURCE_DATE_EPOCH
      ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString()
      : '1970-01-01T00:00:00.000Z',
    sources: [
      {
        id: 'usda',
        name: 'USDA FoodData Central · SR Legacy (2018-04)',
        license: 'public domain',
        note: '台湾食药署食品营养成分资料集本次不可达（data.fda.gov.tw 连接失败），按提示不换镜像、不替代主体源。',
      },
    ],
    counts: {
      total: seed.length,
      curated: curatedRows.length,
      unmatched: unmatched.length,
      rejected: rejected.length,
      dishes: seed.filter((row) => row.source === 'recipe').length,
    },
    null_rate: nullRate,
    qa: {
      errors: [...rejected, ...missingIngredient],
      warnings: unmatched.map((zh) => `${zh}：SR Legacy 无匹配`),
    },
    seed_sha256: createHash('sha256').update(seedJson).digest('hex'),
  };
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`写入 ${outDir}`);
  console.log(`总数 ${seed.length} / 策展 ${CURATED_USDA.length}；未匹配 ${unmatched.length}；丢弃 ${rejected.length}`);
  console.log('映射抽样：');
  for (const row of seed.slice(0, 12)) console.log(`  ${row.name} ← ${descOf.get(row.name) ?? ''}`);
  if (unmatched.length > 0) console.log('未匹配：', unmatched.join('、'));
  if (rejected.length > 0) console.log('丢弃：', rejected.join('、'));
}

main();
