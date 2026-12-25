import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page, test } from '@playwright/test';

const KEY = process.env.INGEST_API_KEY ?? 'dev-gateway-key';
const unique = (text: string) => `${text} ${Date.now().toString(36)}`;

/** 每个人用自己的浏览器窗口（cookie 互相独立），才能模拟多人同时使用。 */
async function open(browser: Browser, who: string, prepare?: (page: Page) => Promise<unknown>): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await prepare?.(page);
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`^${who}`) }).click();
  await expect(page.getByRole('heading', { name: '工单', exact: true })).toBeVisible();
  return page;
}

async function report(page: Page, title: string, priority = '中'): Promise<void> {
  await page.getByRole('button', { name: '报修' }).click();
  await page.getByLabel('哪台设备？').selectOption({ label: 'CNC-02 数控机床 2 号' });
  await page.getByLabel('什么问题？').fill(title);
  await page.getByLabel(priority, { exact: true }).check();
  await page.getByRole('button', { name: '提交报修' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

test('完整流程：报修 → 接单 → 维修 → 完工 → 确认，两个人的画面自动同步', async ({ browser }) => {
  const operator = await open(browser, '李操作');
  const technician = await open(browser, '王维修');
  const title = unique('主轴有异响');

  await report(operator, title);
  // 维修工没有刷新页面，工单自己出现在「待接单」
  await technician.getByTestId('column-待接单').getByText(title).click();
  await technician.getByRole('button', { name: '接单' }).click();
  await technician.getByRole('button', { name: '开始维修' }).click();
  await expect(operator.getByText('维修中')).toBeVisible();     // 操作员这边也自动更新

  await technician.getByRole('button', { name: '修好了' }).click();
  await technician.getByLabel('故障原因').selectOption('轴承磨损');
  await technician.getByRole('button', { name: '修好了' }).click();
  await operator.getByRole('button', { name: '确认修好' }).click();
  await expect(operator.getByText('已关闭')).toBeVisible();
  await expect(operator.getByRole('listitem')).toHaveText([/李操作 报修/, /王维修 接单/, /王维修 开始维修/, /王维修 修好了/, /李操作 确认修好/]);
});

test('抢单：慢一步的人看到提示，页面自动换成最新内容', async ({ browser }) => {
  const operator = await open(browser, '李操作');
  await report(operator, unique('抢单测试'));
  const url = operator.url();
  const fast = await open(browser, '王维修');
  // 陈维修的实时连接断了，所以他不知道别人已经接单
  const slow = await open(browser, '陈维修', (page) => page.route('**/ws/**', (route) => route.abort()));
  await expect(slow.getByRole('status')).toContainText('实时连接断开');
  await Promise.all([fast.goto(url), slow.goto(url)]);
  await expect(slow.getByRole('button', { name: '接单' })).toBeVisible();

  await fast.getByRole('button', { name: '接单' }).click();
  await expect(fast.getByText('已接单')).toBeVisible();
  await slow.getByRole('button', { name: '接单' }).click();
  await expect(slow.getByRole('alert')).toContainText('刚刚被别人更新');
  await expect(slow.getByRole('button', { name: '接单' })).toBeHidden();
  await expect(slow.getByText('王维修', { exact: true }).first()).toBeVisible();
});

test('设备报警：看板上自动出现工单，灯变红，重复报警只有一张单', async ({ browser, request }) => {
  const manager = await open(browser, '张主管');
  const code = `E2E_${Date.now()}`;
  const message = unique('测试报警');
  const send = (n: number) => request.post('/api/ingest/batches', {
    headers: { 'x-api-key': KEY },
    data: {
      batchId: `${code}-${n}`,
      readings: [{ machine: 'INJ-01', ts: new Date().toISOString(), temperature: 97.5, vibration: 0.8, parts: 0, defects: 0 }],
      alarms: [{ eventId: `${code}-${n}`, machine: 'INJ-01', code, level: 'critical', message, value: 97.5, occurredAt: new Date().toISOString() }],
    },
  });
  expect((await send(1)).status()).toBe(202);
  const card = manager.getByTestId('column-待接单').getByRole('link').filter({ hasText: message });
  await expect(card).toBeVisible();
  await expect(manager.getByTestId('machine-INJ-01').getByRole('img')).toHaveAccessibleName('已停机');
  await send(2);
  await send(3);
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('报警 3 次');

  await card.click();                                           // 用完就取消，不影响其他测试
  await manager.getByRole('button', { name: '取消工单' }).click();
  await manager.getByLabel('为什么取消？').fill('自动化测试');
  await manager.getByRole('button', { name: '取消工单' }).click();
  await expect(manager.getByText('已取消')).toBeVisible();
});

test('权限：维修工看不到报修和指标，直接输入网址也进不去', async ({ browser }) => {
  const technician = await open(browser, '王维修');
  await expect(technician.getByRole('button', { name: '报修' })).toHaveCount(0);
  await expect(technician.getByRole('link', { name: '指标' })).toHaveCount(0);
  await technician.goto('/kpi');
  await expect(technician.getByRole('heading', { name: '工单', exact: true })).toBeVisible();
});

test('密码错误时有提示；退出后要重新登录', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('用户名').fill('manager');
  await page.getByLabel('密码').fill('wrong');
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('用户名或密码不对');
  await page.getByRole('button', { name: /^张主管/ }).click();
  await page.getByRole('button', { name: '退出' }).click();
  await expect(page.getByRole('heading', { name: '用演示账号登录' })).toBeVisible();
});

test('登录过期后，回到登录页', async ({ browser }) => {
  const page = await open(browser, '李操作');
  await page.context().clearCookies();
  await page.getByTestId('machine-CNC-01').click();
  await expect(page.getByRole('heading', { name: '用演示账号登录' })).toBeVisible();
});

test('手机：一次只显示一列，可以切换', async ({ browser }) => {
  const page = await open(browser, '李操作');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('column-待接单')).toBeVisible();
  await page.getByRole('tab', { name: /待确认/ }).click();
  await expect(page.getByTestId('column-待确认')).toBeVisible();
  await expect(page.getByTestId('column-待接单')).toBeHidden();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow, '页面不应该能左右滑动').toBe(false);
});

test('无障碍：主要页面没有严重问题（颜色对比度、按钮名称等）', async ({ browser }) => {
  const page = await open(browser, '张主管');
  for (const path of ['/', '/kpi', '/machines/1']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${path} ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
  }
});
