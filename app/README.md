# nutrition-app（代码仓）

营养记录 app，Android 优先，个人自用版。文档与设计稿在 `../nutrition-app-hermes/nutrition-app/`，执行口径见 `../AGENTS.md`。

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
pnpm build          # typecheck + vite build → dist/
pnpm cap:sync       # build 后同步到 android/
cd android && ./gradlew assembleDebug   # 产物 app/build/outputs/apk/debug/app-debug.apk
```

Android SDK 放在 `D:\Android\Sdk`，已写入 `android/local.properties`（本地文件，不入库）。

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

- 已完成：M0 T0.1 骨架 —— 五页 + 岛式 dock + 设计令牌（九档字号 / 四档字距 / 色彩语义）+ hash 路由 + 热量环组件；`tsc` strict 通过、`vite build` 通过（JS 20 KB / gzip 8 KB）、debug APK 构建成功。
- 未验证：真机安装与返回键行为（本机 adb 无设备）；设计稿截图为浏览器 390×844 模拟，非真机量测。
- 未做：T0.2 SQLite spike、T0.3 相机 EXIF、T0.4 安全存储、T0.5 种子流水线、T0.6 数据层、T0.7 领域层；M1 起全部功能页仍是占位。
- 页面里带 `M1 T1.2` 之类标记的条目都是未实现占位，不是已完成功能。

## 纪律

- 数字口径来自 `src/domain/targets.ts` 单一事实源（2150 kcal / 蛋白 81 g / 脂肪 60 g / 碳水 323 g / 钠 2000 mg）。
- 未知值显示 `—`，不按 0 算。
- AI 永不出营养数字；未确认不入账。
