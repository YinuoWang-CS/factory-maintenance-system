import { defineConfig, devices } from '@playwright/test';

// 端到端测试：打开真的浏览器，像用户一样点击。运行之前要先启动整个系统
export default defineConfig({
  testDir: 'tests',
  retries: process.env.CI ? 1 : 0,
  workers: 1,                                                  // 共用一个数据库，所以一个一个跑
  reporter: process.env.CI ? [['html', { open: 'never' }], ['github']] : 'list',
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:8080',
    channel: process.env.PW_CHANNEL,                           // 想用电脑上已有的 Chrome，就设置 PW_CHANNEL=chrome
    locale: 'zh-CN',
    trace: 'retain-on-failure',                                // 失败时保存每一步的画面，方便找原因
  },
  projects: [{ name: '桌面', use: devices['Desktop Chrome'] }],
});
