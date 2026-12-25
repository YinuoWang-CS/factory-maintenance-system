import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const server = process.env.SERVER_URL ?? 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // 开发时，网页的 /api 和 /ws 转发给后端。浏览器觉得是同一个网站，cookie 能正常使用，也不用配置 CORS
    proxy: { '/api': server, '/ws': { target: server, ws: true } },
  },
  build: {
    rolldownOptions: {                                        // 图表库比较大，单独打包。不看指标的人不用下载
      output: { codeSplitting: { groups: [{ name: 'charts', test: /recharts|d3-|victory/ }] } },
    },
  },
  test: { environment: 'jsdom', globals: true, setupFiles: './src/test-setup.ts' },
});
