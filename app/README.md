# nutrition-app（代码仓）

营养记录 app，Android 优先，个人自用版。文档与设计稿在 `../docs/`，执行口径见 `../AGENTS.md`。

## 技术栈（锁定）

- Capacitor 8.7.2 + Android，minSdk 26 / compileSdk 36
- TypeScript strict + Vite 8 + Preact 11，手写 CSS 令牌，无 UI 组件库
- 数据层目标：`@capacitor-community/sqlite`（SQLCipher），M0 T0.2 spike 后落地
- 包名 `com.w1nterdec.nutriledger`（已定死；本轮 debug 签名 Pre-release，正式签名另议）

## 命令

```bash
pnpm install
pnpm dev            # 浏览器预览（sql.js，可真的记一餐；不承诺持久）
pnpm typecheck      # tsc --noEmit
pnpm test           # vitest run（领域、仓储闭环、分析、备份、AI 契约）
pnpm verify         # typecheck + test + build + 生产包断言（无调试句柄/密钥形态/源码映射/本机绝对路径）
pnpm build:release   # 发布构建：缺 SEED_JSON 直接失败
pnpm build          # 注入种子 + vite build → dist/（typecheck 在 verify 里）
pnpm cap:sync       # build 后同步到 android/
```

> 脚本里不要写 `pnpm <script>` 套 `pnpm`：本机嵌套调用会报「拒绝访问」，一律直接写底层命令（见 `package.json`）。

Android SDK 放在 `D:\Android\Sdk`，已写入 `android/local.properties`（本地文件，不入库）。版本号单一来源是 `package.json` 的 `version`，`app/build.gradle` 直接读它（versionCode = major*10000+minor*100+patch）。

### Android 构建（本机实测通过）

本机两个坑，构建时必须绕：

1. **JDK 21**：系统默认 `java` 是 17，Capacitor 8 的 Java 源级要求 21，会报「无效的源发行版: 21」。
2. **gradle wrapper 下载不了**：`services.gradle.org` 不可达，`./gradlew` 启动即失败；用本机已缓存的 8.14 发行版直接跑。

```bash
export JAVA_HOME="$HOME/.jdks/jbr-21.0.11"
cd android && "$HOME/.gradle/wrapper/dists/gradle-8.14-all/c2qonpi39x1mddn7hk5gh9iqj/gradle-8.14/bin/gradle" assembleDebug --no-daemon
# → android/app/build/outputs/apk/debug/app-debug.apk（约 13 MB，minSdk 26 / targetSdk 36）
```

### 数据地基（2026-12-26，第 1 步）

- schema v1 唯一 DDL 在 `src/db/schema.ts`（12 表：foods / food_portions / food_aliases / meal_entries / meal_templates / template_items / recipe_ingredients / goals / rule_events / settings / batches / daily_goal）；来源七枚举、生熟三值、12 类目 CHECK、`source_ref` 幂等键、条目 `source_snapshot`/`category_snapshot`/`snap_*` 快照全部就位。技术方案 §4.2 已废止。
- 数据层端口 `src/db/port.ts` + 真机适配器 `capDb.ts`（Capacitor SQLite，缺口令即按未加密打开并把状态标 `unavailable`）+ 测试替身 `memoryDb.ts`（node:sqlite）；迁移 `migrate.ts` 走 `PRAGMA user_version`，幂等。
- 领域纯函数：`domain/round.ts`（10 kcal / 1 g / 10 mg、明细一位小数）、`domain/nutrition.ts`（快照×克数、NULL 不算 0、覆盖率）、`domain/goals.ts`（DRIs 2023 基准 × 活动系数，默认档算出 2150/1940–2370/81/60/323，与 `targets.ts` 一致）、`domain/dates.ts`（本地日、日界偏移、未来日判定）。
- 测试 36 条：建库与迁移幂等、CHECK 约束、source_ref 唯一、目标行区间约束、快照不变性（改库不改历史）、删食物留快照、营养汇总与覆盖率、目标公式对账、舍入与日期。
- 种子流水线 `tools/seed/`（`pnpm seed --source <csv> --overlay <json> --out <仓外目录>`）：源 CSV + 人工定性 overlay → `seed.json`/`manifest.json`/`qa-report.json`。**写进仓库内部会直接报错**（分发形态已定：公开仓不放种子数据）；缺 overlay 的条目进打标队列，不猜生熟/类目。

## 进度

- 已完成：M0 T0.1 骨架 —— 五页 + 岛式 dock + 设计令牌 + hash 路由 + 热量环组件。
- 已完成（设计还原）：今日页按设计稿 F1 纸面开放排版，热量环设计几何（112px、区间细弧、满环=2370），dock 深色玻璃岛 + 滑动胶囊 + 三路菜单。
- **已完成（M1 记餐闭环，2026-12-26）**：搜索（名称/别名 norm 命中，最近吃过按频次）→ 篮子（克数可改、localStorage 持久化，杀进程恢复）→ 选餐次 → 确认入账（快照落库）；自建食物（每 100 g，未知留空不填 0）；今日真实汇总（环/宏量/餐数/估算占比/覆盖率口径）；条目改克数、删除 + 撤销；复制昨天（沿用快照、标估算）；常吃 7 天 ≥2 次自动沉淀 + 一键记入；日记周视图点日期回看补记。
- **已完成（M3 分析 + 备份）**：7 天热量条形 + 3 条规则（钠频次 / 蛋白偏少 / 早餐缺席）+ 覆盖率 <70% 只说数据不足 + 每日 1 正向 + 1 建议；加密备份（AES-GCM + PBKDF2 210k 迭代、头部进 AAD、迭代被调低即拒绝、错口令干净失败）+ 整库替换恢复。
- **M2 拍照：契约与适配器已完成、未接线**：`ai/contract.ts` 只认菜名与克数区间、夹带营养字段一律丢弃（条目保留、流程继续）、置信只出高/中/低；`ai/openaiCompat.ts` 12 秒超时、强制 https、拒绝内嵌凭据、端点主机绑定、失败逐项降级到手动。缺的是 Key 安全存储（Keystore，T0.4）与相机取图/EXIF 剥离（T0.3）——没这两块不接 UI，避免把 Key 明文落盘。
- 未验证：真机安装与返回键；SQLite 真机两项（加密库打不开、清缓存数据在）——自检页已内置，装上就能跑。本机无 adb 设备，模拟器也起不来（缺 hypervisor 驱动）。
- 已在浏览器 sql.js 上端到端跑过 M1：自建「番茄炒蛋」→ 入篮子 → 确认入账 → 今日环 120 → 改克数 200 g → 240 kcal → 删除 → 撤销 → 日记读到 1 项 / 240 → 分析按覆盖率判「数据不足」。Web 预览库落 localStorage，**不承诺持久**；wasm 只在 `pnpm dev` 提供，不进 APK。
- 种子：150 条真实数据（135 食材 + 15 菜，USDA SR Legacy 逐条带出处；台湾食药署源不可达）。见 docs/数据来源与种子.md。
- 测试：63 条（建库/迁移/CHECK、快照不变性与改库不回头、搜索、篮子入账、改克数、删除撤销、复制昨天、常吃沉淀、目标默认、分析规则、备份回环与降级拒绝、AI 契约与失败码）。

### 复核修复（2026-12-26，对应 `工作台/复核-nutriledger-MVP.md`）

- 已修：`allowBackup=false`、FileProvider 只暴露私有 `images/`、`.gitignore` 路径前缀与密钥/备份/种子产物规则、生产包去 sourcemap、版本单一来源、`pnpm verify` 三关（typecheck+test+build）、Vitest 接入与 11 条用例、ErrorBoundary 顶层兜底、路由支持二级参数且 dock 用 replace 不压栈、去 `key={route}` 整页重挂、热量环改区间口径（满环=2370、>2370 才标偏多、未记录显示「今天还没记」）、宏量三列、钠移出今日页、占位文案对 v2/v3 校正、金色只留给「估算」。
- 未做（需决策或设备）：分发形态与种子隔离、schema 定稿合并、AI 契约文档合并、三个 M0 spike（需真机）、SQLite 插件是否先摘除、状态矩阵 S1–S26、完整设计还原（今日页纸面排版、dock 深色岛+滑动胶囊）。

## 纪律

- 数字口径来自 `src/domain/targets.ts` 单一事实源（2150 kcal / 蛋白 81 g / 脂肪 60 g / 碳水 323 g / 钠 2000 mg）。
- 未知值显示 `—`，不按 0 算。
- AI 永不出营养数字；未确认不入账。
