# nutriledger

Android 优先的营养记录 app：快记一餐、看趋势，不追求实验室精度。数据只存本机，无账号、无遥测——拍照认菜、本地库算数，营养数字永不由 AI 编造。

Capacitor + TypeScript + Vite + Preact，纯白 + 液态玻璃界面（dock / 展开菜单）。包名 `com.w1nterdec.nutriledger`，当前为 debug 签名 Pre-release 自用包，最新版见 [Releases](https://github.com/w1nterdec/nutriledger/releases)。

## 目录

### 应用

- **[app/](app/)** — 应用代码：今日 / 日记 / 记一餐 / 分析 / 我的五页，常吃组合、复制同餐、搜索篮子、快照入账、改克数、删除撤销。本地 SQLite 数据层（schema v2、事务、目标按日快照），加密备份导出与整库恢复。
- **[app/README.md](app/README.md)** — Android 构建说明（JDK 21 与 gradle wrapper 绕法）。

### 文档

- **[docs/方案-v2.md](docs/方案-v2.md)** — 唯一执行口径：红线、MVP 冻结清单、克数口径、AI 多通道、工时与砍单顺序。
- **[docs/方案-v3增补.md](docs/方案-v3增补.md)** — 只裁决冲突项，含 OpenNutriTracker 单向迁移导入（后置 v1.1）。
- **[docs/产品定义.md](docs/产品定义.md)** — 目标用户、记餐流程、目标计算。
- **[docs/技术方案.md](docs/技术方案.md)** — 技术栈、数据模型、AI 契约、性能预算、里程碑。
- **[docs/功能优化清单-v3.md](docs/功能优化清单-v3.md)** — 功能 P0/P1/P2、状态矩阵、美学令牌。
- **[docs/数据来源与种子.md](docs/数据来源与种子.md)** — 种子食物库来源与校验：150 条（135 基础食材 + 15 道配方菜，USDA SR Legacy 逐条带出处，仓外构建期注入，不随仓分发）。
- **[docs/archive/](docs/archive/)** — 已废方案与旧设计稿，仅作背景。

### 协作

- **[AGENTS.md](AGENTS.md)** — 给 AI 协作者的项目上下文与硬约束。

## 当前状态

- 已完成：数据层与记餐闭环、常吃沉淀、7 天分析与加密备份、种子库 150 条灌库、拍照识别接线（自填 Key 存 KeyStore，上传前剥离 EXIF，无 Key 走手动）。
- 未验证：真机安装、返回键、状态栏 / 启动图、WebView 玻璃模糊与滚动帧率（浏览器模拟不代表真机）。

## 快速开始

```bash
cd app
pnpm install
pnpm dev          # 浏览器预览
pnpm build        # typecheck + vite build
```

Android 构建见 [app/README.md](app/README.md)。

## 红线

- AI 只认菜名与克数区间，永不输出营养数字；营养只由本地库计算，本地没有就标估算或显示「—」，不编数值。
- 确认后才入账；估算逐条标注。
- 照片上传前明示去向、剥离 EXIF；无 key / 断网时手动路径必须完整。
- dock 五页固定：今日 / 日记 / 记一餐 / 分析 / 我的；食物库不是一级 tab。

## License

[MIT](LICENSE)。食物数据不随仓分发，来源与许可见 [docs/数据来源与种子.md](docs/数据来源与种子.md)；OpenNutriTracker 只借鉴格式、不搬代码。
