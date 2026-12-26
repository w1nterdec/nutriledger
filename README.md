# NutriLedger · 营养记录 app

Android 优先的营养记录 app：快记一餐、看趋势，不追求实验室精度。数据只存本机，无账号、无遥测。

仓库名 `nutriledger` 暂定，中文名待定（候选：食衡 / 一碗）。

## 当前状态

文档与设计稿已定版，代码处于 M0（骨架与去风险）阶段。

- 已完成：M0 T0.1 —— Capacitor + Preact 骨架、五页与岛式 dock、设计令牌、hash 路由、热量环；debug APK 构建通过（约 13 MB）。
- 未完成：SQLite 数据层、种子食物库、记餐闭环、拍照识别、分析、备份——五个页面里带 `M1 T1.2` 之类标记的都是占位。
- 未验证：真机安装与返回键行为、热区与对比度量测（均为浏览器模拟结果为限）。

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

尚未定许可证。公开发布前需确定分发形态与许可（第三方数据源与 OpenNutriTracker 只借鉴格式、不搬代码，理由见 `docs/方案-v3增补.md` §四）。
