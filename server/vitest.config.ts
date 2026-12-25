import { defineConfig } from 'vitest/config';

// 测试设置：两类测试分开写，但一条命令全部运行
export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.test.ts'],
    fileParallelism: false,          // 集成测试共用一个数据库，所以一个文件一个文件地跑
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
