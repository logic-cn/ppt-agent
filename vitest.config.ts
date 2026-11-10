import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // scripts/local-e2e 是手动实跑工具（真实加载端侧模型，分钟级），不进 CI
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/cypress/**",
      "**/.{idea,git,cache,output,temp}/**",
      "**/{karma,rollup,webpack,vite,vitest,jest,ava,babel,nyc,cypress,tsup,build,eslint,prettier}.config.*",
      "scripts/**",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "text-summary"],
      // 必须显式 include：vitest 4 默认只统计「被测试 import 过的文件」，
      // 不配置时从未被 import 的源文件会整体从分母里消失（实测曾有 36 个
      // 源文件完全不计入），阈值便成为永远绿灯的假闸门。
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        // 测试自身与测试基础设施
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        "src/__fixtures__/**",
        "src/__tests__/**",
        // 纯类型声明（无运行时代码）
        "src/**/*.d.ts",
      ],
      // 防退化地板线，不是目标值。
      // 取「补齐 include 后的真实覆盖率」向下取整，用于阻止继续下滑；
      // 抬高这些数字属于补测任务，不应靠改配置达成。
      // 参考实测（2026-11-10）：stmt 72.9 / branch 63.1 / func 71.8 / lines 74.9
      thresholds: {
        statements: 72,
        branches: 62,
        functions: 71,
        lines: 74,
      },
    },
  },
});
