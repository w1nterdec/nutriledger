# nutrition-app（代码仓）

营养记录 app，Android 优先，个人自用版。文档与设计稿在 `../docs/`，执行口径见 `../AGENTS.md`。

## 技术栈（锁定）

- Capacitor 8.7.2 + Android，minSdk 26 / compileSdk 36
- TypeScript strict + Vite 8 + Preact 11，手写 CSS 令牌，无 UI 组件库
- 数据层目标：`@capacitor-community/sqlite`（SQLCipher），M0 T0.2 spike 后落地
- 包名 `com.local.nutrition`（占位，Release 前一次定死）

## 命令

```bash
pnpm install
pnpm dev            # 浏览器开发预览 http://localhost:5173
pnpm typecheck      # tsc --noEmit
pnpm test           # vitest run（领域口径、路由、环几何）
pnpm verify         # typecheck + test + build —— 提交前跑这个
pnpm build          # typecheck + vite build → dist/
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

## 进度

- 已完成：M0 T0.1 骨架 —— 五页 + 岛式 dock + 设计令牌 + hash 路由 + 热量环组件。
- 已完成（设计还原，2026-12-26）：今日页按设计稿 F1 重排为纸面开放排版（眉题带星期 + 细线分割 + 标题右侧小注），热量环改设计几何（112px、区间细弧、满环=2370）、环侧三行指标、宏量三列、常吃区与四餐行（早餐/午餐/晚餐/加餐）＋「记这一餐」；dock 改深色玻璃岛（五列等宽、纸色滑动胶囊、20px 图标、中央深绿圆形 ＋、点击展开常吃/拍照/搜索三路菜单）。
- 未验证：真机安装与返回键行为（本机 adb 无设备）；设计稿截图为浏览器 390×844 模拟，非真机量测。
- 未做：T0.2 SQLite spike、T0.3 相机 EXIF、T0.4 安全存储、T0.5 种子流水线、T0.6 数据层、T0.7 领域层；M1 起全部功能页仍是占位。
- 页面里带「待 M1 / 待 M2 / 待 M3」标记的条目都是未实现占位，不是已完成功能。

### 复核修复（2026-12-26，对应 `工作台/复核-nutriledger-MVP.md`）

- 已修：`allowBackup=false`、FileProvider 只暴露私有 `images/`、`.gitignore` 路径前缀与密钥/备份/种子产物规则、生产包去 sourcemap、版本单一来源、`pnpm verify` 三关（typecheck+test+build）、Vitest 接入与 11 条用例、ErrorBoundary 顶层兜底、路由支持二级参数且 dock 用 replace 不压栈、去 `key={route}` 整页重挂、热量环改区间口径（满环=2370、>2370 才标偏多、未记录显示「今天还没记」）、宏量三列、钠移出今日页、占位文案对 v2/v3 校正、金色只留给「估算」。
- 未做（需决策或设备）：分发形态与种子隔离、schema 定稿合并、AI 契约文档合并、三个 M0 spike（需真机）、SQLite 插件是否先摘除、状态矩阵 S1–S26、完整设计还原（今日页纸面排版、dock 深色岛+滑动胶囊）。

## 纪律

- 数字口径来自 `src/domain/targets.ts` 单一事实源（2150 kcal / 蛋白 81 g / 脂肪 60 g / 碳水 323 g / 钠 2000 mg）。
- 未知值显示 `—`，不按 0 算。
- AI 永不出营养数字；未确认不入账。
