# 调研组A：GitHub 同类项目深挖

核实日期：2026-12-26。方法：browser.search / browser.open 核对仓库页、README、issue 列表与第三方聚合站（appsgit / AwesomeRepos / Shadowgraph 等，聚合站数字有数日延迟，冲突时并列标注）。查不到的写「未核实」，不编造。链接均为纯文本。

背景：zhixing 要从头做本地优先中式营养日记，旧方案见同目录 方案.md（Capacitor + Dexie、中国食物成分表种子库、AI 只认菜不报数）。本文件只回答：同类项目哪些设计/交互真正值得抄、哪些是坑。

---

## 一、总览表

| 项目 | 链接 | Star（核实口径） | 最近活跃 | License | 技术栈 |
|---|---|---|---|---|---|
| OpenNutriTracker | https://github.com/simonoppowa/OpenNutriTracker | 3,298（2026-12-25 核查） | push 2026-12-25；v2.7.0 于 2026-11-09 | GPL-3.0 | Flutter/Dart，clean architecture + flutter_bloc + get_it，加密 hive_ce 本地盒 |
| FoodYou | https://github.com/maksimowiczm/FoodYou | 644（2026-12-25，appsgit 引 GitHub API） | 稳定版 3.4.9 于 2026-06-27；4.0 alpha 已出；最近 push 聚合站说法冲突（2026-09-23 / 11-01），未核实到日 | GPL-3.0（README 注：暂不接受代码贡献，因 licensing 与收入） | Kotlin + Jetpack Compose，Room/SQLite，Koin；有 iosArm64 目标但主战场 Android |
| Waistline | https://github.com/davidhealey/waistline | 764–765（2026-12-23~25 聚合站） | 最近 push 2026-12-02；3.11.1 于 2026-08-15（Play 同日更新） | README 称 GPLv3；但有聚合站指出仓库无 LICENSE 文件、GitHub 识别不到——抄代码前须自行确认 | Cordova + Framework7 + JS，Android 5.0+ |
| Energize | https://codeberg.org/epinez/Energize | 未核实（Codeberg，非 GitHub） | v0.15.0 于 2026-10-17 前后；仓库文件最近提交 2026-10-26（l10n bot） | AGPL-3.0（2025-01-06 由 GPLv3 切换） | Flutter/Dart，F-Droid + Flatpak，flutter_secure_storage |
| Fud AI | https://github.com/apoorvdarshan/fud-ai | 616（2026-12-25 仓库快照） | 2026-02-04 建仓，README 已写到 9.3.0，极活跃 | MIT | iOS SwiftUI / Android Kotlin Compose / 电脑端 Rust，monorepo；BYOK 18 家 provider |
| OpenCalorieTracker | https://github.com/mastekator/OpenCalorieTracker | 5（2026-12-26 仓库页） | 2026-11-13 建仓，已 965 commits、18 releases | AGPL-3.0（另有 App Store 分发附加许可） | TypeScript PWA，React + Hono + SQLite，单 Docker 容器，passkeys |
| openplate（新发现） | https://github.com/LowCarbCheck/openplate | 78（2026-12-26 仓库页） | 2026-08-19 建仓，1,272 commits、89 releases | MIT | TypeScript PWA，React Router，IndexedDB 本地日记，服务端无数据库；可选 core（账号/加密同步）与 inference（自托管视觉模型） |
| openNutrition（新发现） | https://github.com/DuarteSantos8/openNutrition | 约 327–344（2026-12-21~22 聚合站，增长快，今日确切数未核实） | 2026-10-09 建仓，2026-12-05 公开 beta，v0.3.3 约 2026-12-13 | AGPL-3.0 | TypeScript，Next.js + Capacitor，PostgreSQL（自托管形态）；手机单机形态内置 13,600 食物 |
| SparkyFitness（新发现，反例） | https://github.com/CodeWithCJ/SparkyFitness | 7,556–7,588（2026-12-25 聚合站） | v1.14.1 于 2026-12-25 | **非商用 source-available，不是开源**（README 明说；部分聚合站误标 MIT/GPL，勿信聚合站） | TypeScript，自托管 Docker，营养+运动+睡眠+情绪全家桶 |
| wger（老牌参照） | https://github.com/wger-project/wger | 7,313（2026-11-24）~7,448（2026-12-25 聚合站） | v2.7 于 2026-09，2026-12 仍有提交 | AGPL-3.0-or-later | Python/Django + Docker，OFF 食物库，REST API，Flutter 移动端 |
| 小食谱 recipe-nook（中文，新发现） | https://github.com/wave2234/recipe-nook | 31（2026-12-26 仓库页） | 2026-10-16 建仓，仅 3 commits | PolyForm Noncommercial 1.0.0（2026-12-10 前版本为 MIT）；下厨房语料无许可声明 | Python FastAPI + 静态页，自托管网页 |
| free-fitness（中文） | https://github.com/Sanotsu/free-fitness | 约 122–137（聚合站冲突，未核实确切） | 最近 push 2026-08-31，0.2.3-beta.1 | 未核实 | Flutter，本地存储，内置中国食物成分表数据 |
| 中国食物成分表数据 | https://github.com/Sanotsu/china-food-composition-data | 未核实 | 2026-09-08 更新中英文对照增强版 | 未核实（原书版权归原作者，仓库自述「有必要请通知删除」类风险） | 《中国食物成分表》第6版截图 → 双视觉模型识别 + 人工复核，1677 条 / 61 类，含 GI、英文名（74.1% 条目有英文名） |
| FoodCalorie MCP（中文数据，新发现） | https://github.com/Jihaochang1/foodcalorie-mcp | 未核实 | 2026-10-23 建仓 | 代码 Apache-2.0；Pro 数据包付费（¥49 买断） | MCP server，免费 103 条通用 + Pro 116 条/14 连锁品牌菜单，每条带来源链接 |

另有三个只摸到皮毛、值得二轮看的：Spoons-and-Forks https://github.com/Horrid-12/Spoons-and-Forks （Tauri 2 + React/TS + Rust，Groq/Gemini 自然语言记餐、本地 SQLite 条码缓存；star 未核实）、pkirilin/food-diary（2018 年起的自托管 Web，AGPL-3.0，明说不做条码/共享库/目标，AI 拍照填营养值；star 未核实）、oisinmcgrath/n-of-1（Nutrilio 式食物+情绪+症状关联，Flutter，GPL-2.0，数据明文 JSON 未加密；star 未核实）。

---

## 二、逐个深挖：截图/功能形态、issue 痛点、值得抄与坑

### 1. OpenNutriTracker —— 同类里最成熟，但痛点全在「份量与搜索」

形态（README/Play 描述）：今日仪表盘（热量+宏量目标，按身高体重年龄活动量算）、微量营养素 DRI 条（IOM 口径）、条码扫 OFF、自定义食物/食谱、断食计时（带内容警告、无 streak 施压）、AES-256 本地加密、无账号无广告无分析 SDK。2026 年下半年加了实验性 AI meal assistance，README 明确标注 Experimental，并写清退出实验态的两个条件（用真实无食物照片语料筛模型、无 provider 被砍过一整个发布周期）——这种「把不稳定写在脸上」的诚实值得抄。

Issue/评价痛点（核实到的具体条目）：
- 份量编辑是头号摩擦：Play 评价（2026-11）说默认份量不合理且不记住上次用量（如 42g 一包的能量棒默认 100g），改条目要逐项改营养值而不是改份量；点已记录条目不能调克数，只能长按拖删。issue #1637（2026-11-12）：改已记录食物的量很难找、编辑框只收 g/ml。
- 食物数据错误/难找/搜索慢：Play 评价与 chrome-stats 汇总一致——库里数值常错、纠正时弹窗说数字不对、改了不保存；基础食物找不到。
- 中文相关 issue 直接命中我们的场景：#1711（2026-12-07）「后端中文食物名只能全名匹配」；#1712「按查询语言搜、而不是 app 语言」；另有 issue 指出 OpenRouter 路径在中国大陆/香港不可用，建议筛 Qwen/GLM。这三条等于替我们验证了：欧美库 + 英文搜索 + OpenRouter 单通道，在中文场景三处都会卡。
- 目标设置受限（热量/宏量目标改不动或保存失败）是评价区反复出现的抱怨；Health Connect 导入活动/体重缺口也反复被提。
- 搜索无结果是死胡同（issue 指出零结果页不给下一步动作，应提供扫码/自建食物入口并保留查询词）——小交互，大体感。
- OFF 数据脏的工程坑：#306 OFF 搜索因 nutriments 缺失整页崩溃；FDC 能量值要优先 Atwater Specific 而非 General。接外部库必须做空值与口径防御。

值得抄：隐私定位话术与实现（本地加密、无账号）、DRI 条但只做少数关键项、目标计算给出处、AI 功能实验态标注法、断食无 streak 施压的克制（我们不做断食，但「不施压」原则通用）。
坑：功能膨胀（活动、断食、食谱、Health Connect 全要）导致 open issue 171 个（issue 列表页口径，2026-12 下旬抓取；另一聚合站曾报 293，口径不同）；Supabase 参考后端让「本地优先」打折——食物搜索依赖后端，debug 构建要塞占位 env 才能跳过。

### 2. FoodYou —— 质感标杆，但数据源与贡献模式是警告

形态：Material You 自适应主题，今日/日记/食物库/食谱，OFF + USDA + 瑞士食物成分库三源聚合，全营养素目标（维生素矿物质都可设目标），F-Droid 可复现构建并公布签名证书 SHA-256。

痛点（issue 核实）：
- 外部库「下载即冻结」：#241 指出下载到本地的食物永不更新，OFF/USDA 改了也吃不到，用户要删了重加；维护者方案是手动+自动更新且只更新未被用户改过的条目——这正是我们方案里「条目存营养快照」要解决的同类问题，FoodYou 的讨论可直接参考规则设计（来源类型只读、用户改过的不覆盖、比对修改时间）。
- OFF 搜索质量差到被移除过：2.1.0（2025-04）移除了 OFF 应用内搜索，理由是结果不准不相关、用户困惑，后在 3.0 以新 API 加回；之后仍有 OFF 需登录鉴权、超时拉到 60 秒、条码查不到（#441）、导出文件 0KB（#444）、导入失败等 issue。教训：在线食物搜索的延迟与相关性足以杀死记餐意愿，本地库先行是对的。
- 4.0 alpha 与 3.x 数据不兼容、alpha 间也不保证兼容、要清数据——重写代价的活教材。我们从头做更要把数据模型与迁移第一天定死（guimian 教训同款）。
- 不接受代码贡献（licensing+收入原因）：个人项目可以这样，但意味着生态与翻译全靠自己；我们若想开源吸中文食物数据贡献，license 与贡献政策要先想清。

值得抄：Material You 质感与动效标准、营养素目标的组织方式、食谱组合即时算营养、可复现构建/签名公布的信任做法。
坑：三源全欧美，中文菜覆盖薄；全营养素目标对普通用户是信息过载（我们只做钙/铁/钠/纤维四项的克制是对的）。

### 3. Waistline —— 克制的极致，也是老栈的极致

形态：就四件事——日记、本地食物列表、条码查 OFF/USDA、体重。长按 + 快速加热量（不用建食物条目），导入/导出备份，零遥测、无付费层，2018 年至今单人维护，Play 评分 3.9（202 条评价口径，未核实到日）。

值得抄：「快速加热量」逃生口——记不准时先记一个数，别让用户卡在建条目上；这对食堂/外卖场景极重要，应进 MVP。以及功能清单的克制本身：八年没膨胀，靠的是拒绝。
坑：Cordova + Framework7 老栈、UI 粗糙、单人节奏；license 文件缺失的合规含糊（见上表）——只学交互，不抄代码。

### 4. Energize —— 备份与预置库的参考实现

形态：Flutter，OFF/USDA/瑞士库多源可选（用户自选启用哪些库，wiki 有 Select Databases 页）、按最后记录给食物建议、目标按个人资料计算、加密备份（本地 + WebDAV）与恢复、预置瑞士库资产随包分发。截图在 F-Droid 页面（未逐张核实）。

值得抄：①加密备份文件格式与 WebDAV 恢复流程（我们 v2 的现成参照）；②「预置本地参考库随包分发」验证了种子库路线可行；③数据源可开关、来源标注。
坑：pre-1.0 多年（v0.15）、欧美数据；AGPL 传染性比 GPL 更强，抄代码等于全项目 AGPL。

### 5. Fud AI —— AI 记餐交互最值得抄，功能堆叠最不值得抄

形态（README 截图描述核实）：Home 热量仪表（维护量/缺口并列显示）、圆形 + 旁并排 Camera 与 Voice、语音助手在上方；Edit Food 页每条保留照片/份量/完整营养，改克数全量重算；AI Models 页 18 家 BYOK + 备用模型 + 本地 Ollama/端侧模型。核心话术：「You check the numbers, then they go in your diary」——先估后确认、确认前不入账，与我们红线一致。USDA 参考值机制：AI 命名通用食物且匹配到内置 USDA 库时，用 USDA 值替换 AI 估算并标注 USDA，可离线、默认关——这几乎就是我们「AI 认菜→本地库算数」的欧美版实现，证明路线成立；差别是它默认 AI 先报数、USDA 只是可选替换，我们是本地库为唯一数字来源，更严。

痛点/坑：
- 功能堆叠失控：锻炼库 877 个动作、手表、秤、断食、饮水、AI Coach、周挑战、提前 14 天规划、自动记餐……2026-02 建仓到 9.3.0，版本号膨胀本身就是维护负担信号。个人项目抄这个节奏必死。
- 单位 bug 级事故：issue #112 Health Connect 导出把 kcal 写成 cal，数值小 1000 倍。接 Health Connect/单位换算必须有测试盯死。
- Hosted Plus/Pro 付费层 + 公司化注册（印度 Udyam 企业）——它已是生意不是个人工具，路线不可比。
- AI 估算准确性只能靠「用户确认」兜底，官网 FAQ 明说估算取决于照片/描述/模型；其纠正指南强调先改份量再改单项数值、包装食品以标签为准——可直接转成我们确认页的引导文案。

值得抄：确认页交互（改克数→全量重算、单项数值锁定/解锁编辑、保留原照片对照）、来源标注（USDA 标记）、多 provider + 备用模型 + 自定义 OpenAI 兼容端点、key 存系统钥匙串。
坑：见上；另 MIT 许可下抄交互无碍，抄代码也合法（保留版权声明），是本表里 license 最友好的。

### 6. OpenCalorieTracker —— 诚实标注与数据去向表的范本

形态：PWA，拍照→菜品+克数+kcal+宏量→改错→入账；离线日记/编辑/体重/食谱可用、联网同步，冲突时用户选版本；家庭多用户邀请、passkeys；REST API/webhook/MCP/CSV 导入导出；英俄双语。README 有一张「Where your data lives」表，逐项写清什么留在服务器、什么离开、EXIF 在手机上剥离、免费 Gemini 层数据可能被用于训练的提醒。明说照片估算误差常在 20–30%，不是医疗建议。

值得抄：①数据去向表（我们拍照上传前明示 provider 的现成文案结构）；②误差明示 20–30%；③离线冲突让用户选版本而非静默覆盖；④无 AI 时全功能手动可用；⑤用自己照片测模型再选 provider 的设置流。
坑：自托管 Docker 门槛（普通用户不会装）、太新（5 star）、功能同样在膨胀（冰箱、补剂、饮品、周期报告、目标助手聊天）。它的数字来自视觉模型直出，与我们红线相反，只学外壳不学数字来源。

### 7. openplate（新发现）—— 与我们架构最接近的 PWA，但低碳定位

形态：截图 alt 文本核实四页——Diary（净碳水/热量/蛋白/脂肪/纤维对目标）、Overview（今日概览+一键加食物）、Scan（拍盘子，自己的 AI provider 估碳水）、Goals（选饮食风格+每日碳水上限）。无账号、日记在 IndexedDB、服务端无数据库、JSON 导出备份；可选加密同步（设备端加密后上传）、可选自托管推理（开源权重模型，照片不出局域网）；OpenRouter/Mistral/Anthropic/任意 OpenAI 兼容端点 BYOK；六种语言（无中文）。

值得抄：①「服务端无数据库」的极致本地优先叙事与实现分层（app 必需、core/inference 可选，三件独立发布）；②托管版与自托管版同一代码、托管方持有备份钥匙能读日记这件事写在明处——诚实标注信任边界；③MIT，可合法参考实现。
坑：低碳/净碳水定位不适合中式均衡饮食；AI 直出宏量（同上）；PWA 在 iOS 的存储驱逐风险未见其文档提及（未核实）——我们 Capacitor 原生壳正好避开。

### 8. openNutrition（新发现）—— Capacitor 路线的直接验证 + 中文搜索的教训

形态：Next.js + Capacitor，手机单机无账号内置 13,600 食物离线可用，也可 Docker 自托管；一个 Track 按钮统摄搜索/扫码/拍照/手输；43 种营养素对年龄性别参考值，并推荐「你常吃的食物里哪些能补低项」；蛋白/脂肪按 g/kg 设目标、周复盘按趋势体重重算克数；可从 MyFitnessPal/Cronometer/Lose It! 导入；六种语言含繁体中文修复记录。AI 匹配优先认用户自己的食物（含日常叫法），再认标准库——这个顺序对中式场景极对：先认「我常吃的那家牛肉面」，再认成分表条目。

痛点（issue 核实）：条码缓存永不刷新（OFF 修正了也永远给旧值，无 TTL/手动刷新，issue 含中文商品实例）；0.3.x beta 期 issue 快速增长（聚合站口径 76 个 open issue+PR，未核实确切）。
值得抄：①Capacitor + 本地内置库 + 可选自托管，与我们技术选型同构，证明链路可行；②AI 先匹配个人食物库；③「补低项从常吃食物里找」的搭配提示思路（规则层可做，不用 AI）；④g/kg 目标与周复盘重算。
坑：43 营养素全表、补剂追踪、与 openGym 联动——又是膨胀；beta 期数据格式风险；AGPL。

### 9. SparkyFitness / wger —— 自托管全家桶的反面教材

两者 star 都在 7,400+ 量级，证明「自托管+全功能」有真实需求，但：SparkyFitness 非商用许可、README 自称 source-available not open source，聚合站却乱标 MIT——引用/借鉴前必须读 LICENSE 原文。wger 十三年 Django 老项目，营养只是健身管理的一环，OFF 数据质量随地区波动。共同教训：服务器形态把「记一餐」变成「维护一台服务器」，与 30 秒记餐目标相悖；我们只借鉴其导入格式（CSV/REST）兼容性，不借鉴形态。

### 10. 中文项目群 —— 空位确认，但数据与许可都是雷区

- 小食谱 recipe-nook：最懂中式一餐的交互——先选餐次（按时间猜：10:30 前早餐、14:30 前午餐、17:00 前加餐、21:30 前晚餐、再晚夜宵）再往里加菜，「再加一道」保留餐次接着记；热量先查成分表（标「表」）查不到才让模型估并按菜名+份量缓存；目标是区间不是上限，超两成内显示「差不多到了」不标红；打分看均衡多样、没吃够要提醒多吃。踩坑记录极有价值：提示词写「外卖油盐偏多往上算」导致系统性高估两三成，给成分表锚点+明说给最可能值后恢复正常。这些几乎可直接进我们的交互与提示词规范。坑：自托管网页非手机 app；下厨房 28 万语料无许可、PolyForm 非商用+禁止搬运到墙内，数据与代码都不能直接拿。
- free-fitness：Flutter 本地、内置成分表、四餐+照片+报告+PDF 导出，证明中文用户确有此需求；但 beta 多年（0.2.3-beta.1）、功能摊大（训练+饮食+手记+AI 角色），活跃度低。
- 成分表数据仓：1677 条双模型交叉校验+人工复核，是种子库最佳起点；但原书版权、识别仍可能双模型同错、原书本身有 kcal/kJ 标反的条目——抽检校对不可省，公开发布前许可问题必须单独处理（个人自用与公开发布是两回事）。
- FoodCalorie MCP：连锁品牌菜单数据（瑞幸/蜜雪/海底捞等）带来源链接、缺字段明说不编造、条码是占位符非真实 EAN 的诚实警告——「品牌菜单库」是成分表之外的第二层数据，值得列入 v2；其付费数据包模式也提示这类数据的采集成本真实存在。

### 11. Nutrilio 替代方向

未发现成熟的开源 Nutrilio 克隆。最接近的是 n-of-1（食物+情绪+能量+症状，按效应量排序找关联，Flutter 离线，GPL-2.0），但数据明文 JSON 未加密、2026-07 新仓、成熟度未核实。结论：情绪/症状关联是真空位，但与营养日记是两个产品；我们 MVP 不做，最多在日记留一个自由备注字段（方案已有 DayLog.note），别被带偏。

---

## 三、跨项目共识：真正值得抄的十条

1. 先估后确认、确认前不入账（Fud AI 话术与交互）；确认页改克数全量重算、保留原照片对照、单项数值可锁定。
2. 数字来源逐条标注（表/USDA/估算/自建），估算明示误差量级（OpenCalorieTracker 的 20–30%）。
3. 本地库先行、在线搜索后置（FoodYou 移除 OFF 搜索、ONT 搜索慢与中文全名匹配的教训）；零结果页给下一步动作并保留查询词。
4. 快速逃生口：长按加纯热量（Waistline）、无 AI 全功能手动（OpenCalorieTracker/openplate）。
5. 按餐记不按样记，餐次按时间猜、「再加一道」连续添加（recipe-nook）；目标是区间、超一点不标红、没吃够要提醒（同上）。
6. 个人食物优先于标准库：AI 先认常吃/自建，再认成分表（openNutrition）；常吃/复制昨天进 MVP 的理由在此。
7. 条目存营养快照 + 库条目更新规则（未被用户改过的才可更新、比对时间、来源只读）——FoodYou #241 与 openNutrition 条码缓存永不刷新是同一坑的两面。
8. 数据去向表与信任边界明示（OpenCalorieTracker 表格、openplate 备份钥匙声明、EXIF 剥离、免费模型层训练提醒）。
9. 加密备份文件 + 可选 WebDAV（Energize）；导出/导入 JSON 第一版就有（Waistline/FoodYou 导出 bug 说明这功能必须真机测）。
10. 搭配提示用规则层 + 从常吃食物里找补低项（openNutrition），AI 只解释不改数（与方案红线一致）。

## 四、坑清单（按杀伤力排序）

1. 功能膨胀：Fud AI（锻炼/手表/挑战）、SparkyFitness（全家桶）、ONT（活动/断食）无一例外；膨胀直接变成 issue 积压与数据迁移风险。MVP 砍到只剩记餐+趋势，是所有项目的共同反证。
2. 在线食物库依赖：延迟、相关性、鉴权、脏数据（null nutriments 崩页）、中文覆盖与全名匹配——五重坑，本地种子库是对的。
3. 份量交互做不好：默认 100g、记不住上次用量、改条目要逐项改营养——ONT 评价区头号差评来源。常见份量（一碗/一个/一份）+ 记住上次克数必须进 MVP。
4. 数据格式重写不兼容：FoodYou 4.0 alpha 清数据、free-fitness 长期 beta。第一天定模型、迁移不丢、导入校验防篡改（guimian 导入洞同类）。
5. 单位与口径事故：kcal/cal 差 1000 倍（Fud AI #112）、Atwater 口径、成分表 kcal/kJ 标反——营养计算层要单元测试盯死。
6. License 误读：SparkyFitness 聚合站乱标 MIT、Waistline 无 LICENSE 文件、recipe-nook 非商用+语料无许可、成分表原书版权。抄交互不限，抄代码/数据逐个读原文；GPL/AGPL 代码进项目即传染。
7. AI 直出营养数字：Fud AI/openplate/OpenCalorieTracker 都是模型报数，我们红线（只认菜、本地库算数）比它们都严，不要被「别人都这么做」带偏；recipe-nook 的系统性高估坑证明提示词口径决定偏差方向。
8. 自托管门槛：Docker 形态 star 再高也不是手机日记；PWA 存储驱逐风险（未核实各项目对策）是 Capacitor 壳的理由之一。
9. Provider 单通道：OpenRouter 在大陆/香港不可用的 issue 已出现；BYOK 必须支持自定义 OpenAI 兼容端点 + 备用模型，默认给国内可达选项（如 Qwen/GLM 类，ONT issue 亦在筛）。
10. 目标设置保存失败/改不动（ONT 评价）——看似小功能，实为信任杀手；目标页要给公式出处且可手改。

## 五、对方案.md 的校验结论

- 定位与空位判断成立：没人做好中国食物+中式一餐；中文项目要么是数据仓、要么 beta 摊大、要么自托管网页。openNutrition 做繁体与中文搜索键、ONT 出现中文匹配 issue，说明中文需求正在被欧美项目感知但远未解决。
- Capacitor 选型得到同构验证（openNutrition）；Dexie/IndexedDB 路线有 openplate 先例。Flutter 质感上限（ONT/FoodYou）真实存在，但换栈成本判断不变。
- 建议给 MVP 补三件小事（都来自上文核实痛点）：快速加纯热量逃生口；记住每种食物上次克数；零结果搜索页给自建入口。建议把「AI 先匹配常吃/自建库」写进识别流程顺序。
- 种子库 500–800 精选 vs 1677 全量：FoodYou/openNutrition 的教训是库大不等于好用，搜索相关性与份量才是体感；倾向精选+常见份量先行，全量作可搜索的第二层。最终拍板归 zhixing。
- 未核实项汇总：Energize star、FoodYou 最近 push 确切日、free-fitness 确切 star 与 license、成分表数据仓 star 与 license、Spoons-and-Forks/pkirilin/n-of-1 的 star 与成熟度、各项目截图细节（仅核 README alt 文本与描述，未逐张看图）、Waistline Play 评分口径。需要时二轮深挖。
