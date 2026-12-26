import { defineConfig } from 'vitest/config';

export default defineConfig(({ command }) => ({
  base: './',
  // public/ 只放 Web 预览用的 sql.js wasm：构建（含 APK）时不拷进去，避免白占体积
  publicDir: command === 'serve' ? 'public' : false,
  build: {
    outDir: 'dist',
    target: 'es2022',
    // 生产包不带 sourcemap：release APK 里不该出现源码映射
    sourcemap: false,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
  server: {
    port: 5173,
  },
}));
