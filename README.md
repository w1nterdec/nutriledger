# NutriLedger · 营养记录 app

Android 优先的营养记录 app：快记一餐、看趋势，不追求实验室精度。数据只存本机，无账号、无遥测。

包名 `com.w1nterdec.nutriledger`，显示名 `nutriledger`（本轮 debug 签名 Pre-release 自用包；覆盖安装旧占位包需先卸载）。代码 MIT；食物数据不随仓分发（见下）。

## 当前状态

文档与设计稿已定版；代码已完成 M0 骨架 + 数据层、M1 手动记餐闭环、M3 分析与加密备份，M2 拍照只到契约与适配器。界面为纯白 + 液态玻璃（dock / 展开菜单）。

- 已完成：M0 骨架与数据层（schema v1 / SQLite / 种子流水线）、M1 记餐闭环（搜索 / 自建 / 篮子 / 快照入账 / 改克数 / 删除撤销 / 复制昨天 / 常吃沉淀 / 日记补记）、M3 分析（7 天 + 3 条规则 + 覆盖率门槛）与加密备份（导出 + 整库替换恢复）。
- 未完成：M2 拍照识别（契约与适配器已写并加固，界面未接：缺 Keystore 与相机 EXIF）；种子食物库真实数据 **0 条**（仓外无 seed 文件，公开源本次不可达——见 `app/README.md` 的灌库说明，先靠自建食物）。
- 未验证：真机安装、返回键、状态栏 / 启动图、WebView 玻璃模糊与滚动帧率（浏览器模拟不代表真机）。

## 目录

```
docs/            方案、设计、审计文档（效力顺序见下）
docs/archive/    已废方案与旧设计稿，仅作背景
app/             应用代码（Capacitor + TypeScript + Vite + Preact）
AGENTS.md        给 AI 协作者的项目上下文与硬约束
```

## 快速开始

```bash
cd app
pnpm install
pnpm dev          # 浏览器预览
pnpm build        # typecheck + vite build
```

Android 构建需要 JDK 21 且本机 gradle wrapper 不可用时的绕法，见 `app/README.md`。

## 文档效力顺序

1. `docs/方案-v2.md` — 唯一执行口径：红线、MVP 冻结清单、克数口径、AI 多通道、工时与砍单顺序
2. `docs/方案-v3增补.md` — 只裁决冲突项（含 OpenNutriTracker 单向迁移导入）
3. `docs/产品定义.md` — 目标用户、JTBD、记餐流程、目标计算
4. `docs/技术方案.md` — 技术栈、数据模型、AI 契约、性能预算、里程碑
5. `docs/功能优化清单-v3.md` — 功能 P0/P1/P2、状态矩阵、美学令牌
6. `docs/设计稿-v3-奶油宋体.html` — 设计定版（方向一）

`docs/监督核查.md`、`docs/红队审计.md`、`docs/调研-*.md` 为核查与背景材料。

## 不可违背的红线

- AI 只认菜名与克数区间，永不输出营养数字；营养只由本地库计算。
- 确认后才入账；估算逐条标注，未知显示「—」。
- 照片上传前明示去向、剥离 EXIF；无 key / 断网时手动路径必须完整。
- dock 五页固定：今日 / 日记 / 记一餐 / 分析 / 我的；食物库不是一级 tab。
- 目标口径单一事实源：2150 kcal（区间 1940–2370）、蛋白 ~81 g、脂肪 ~60 g、碳水 ~323 g、钠 ≤2000 mg。

## 许可

代码 MIT（见 `LICENSE`）。公开发布前需确定分发形态与许可（第三方数据源与 OpenNutriTracker 只借鉴格式、不搬代码，理由见 `docs/方案-v3增补.md` §四）。
