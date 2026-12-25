import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { type Client, type Ctx, start } from './helpers.js';

let ctx: Ctx; let operator: Client; let tech: Client; let tech2: Client; let manager: Client;
beforeAll(async () => {
  ctx = await start();
  [operator, tech, tech2, manager] = await Promise.all(
    (['operator', 'technician', 'technician2', 'manager'] as const).map((w) => ctx.as(w)));
});
afterAll(() => ctx.app.close());

const newOrder = async (over: object = {}) =>
  (await operator.post('/api/work-orders', { machineId: 1, title: '主轴有异响', priority: 3, ...over }).expect(201)).body;
const act = (who: Client, order: { id: number; version: number }, action: string, note?: string, cause?: string) =>
  who.post(`/api/work-orders/${order.id}/actions`, { action, version: order.version, note, cause });

describe('登录和权限', () => {
  it('没登录不能看工单', async () => {
    await request(ctx.url).get('/api/work-orders').expect(401);
  });

  it('密码错和用户名错，提示一样', async () => {
    const a = await request(ctx.url).post('/api/auth/login').send({ username: 'manager', password: 'wrong' }).expect(401);
    const b = await request(ctx.url).post('/api/auth/login').send({ username: 'nobody', password: 'wrong' }).expect(401);
    expect(a.body.message).toBe(b.body.message);
  });

  it('1 分钟内输错 5 次后，第 6 次被限制', async () => {
    const login = () => request(ctx.url).post('/api/auth/login').send({ username: 'victim', password: 'guess' });
    for (let i = 0; i < 5; i++) await login().expect(401);
    await login().expect(429);
  });

  it('登录 cookie 带 HttpOnly 和 SameSite，页面里的 JS 读不到', async () => {
    const res = await request(ctx.url).post('/api/auth/login').send({ username: 'manager', password: 'demo1234' });
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly.*SameSite=Lax/);
    expect(JSON.stringify(res.body)).not.toContain('eyJ');    // 返回内容里没有 token
  });

  it('改过的 token 无效', async () => {
    const cookie = await ctx.cookie('operator');
    await request(ctx.url).get('/api/auth/me').set('cookie', `${cookie.slice(0, -3)}abc`).expect(401);
  });

  it('维修工不能报修，操作员不能看指标', async () => {
    await tech.post('/api/work-orders', { machineId: 1, title: '测试', priority: 1 }).expect(403);
    await operator.get('/api/kpi').expect(403);
  });
});

describe('报修', () => {
  it.each([
    ['标题太短', { title: '坏' }], ['优先级超出范围', { priority: 5 }], ['优先级是小数', { priority: 2.5 }],
    ['想偷偷指定状态', { status: 'CLOSED' }],
  ])('%s，返回 400', async (_name, over) => {
    await operator.post('/api/work-orders', { machineId: 1, title: '主轴有异响', priority: 3, ...over }).expect(400);
  });

  it('设备不存在，返回 404', async () => {
    await operator.post('/api/work-orders', { machineId: 999, title: '主轴有异响', priority: 3 }).expect(404);
  });

  it('标题里写 SQL，只会被当成普通文字', async () => {
    const title = "'; DROP TABLE work_orders; --";
    const order = await newOrder({ title });
    expect((await operator.get(`/api/work-orders/${order.id}`).expect(200)).body.title).toBe(title);
  });

  it('紧急工单让设备变成停机，修好后恢复', async () => {
    let order = await newOrder({ machineId: 2, priority: 4 });
    const status = async () => (await tech.get('/api/machines')).body.find((m: { id: number }) => m.id === 2).status;
    expect(await status()).toBe('down');
    order = (await act(tech, order, 'claim')).body;
    order = (await act(tech, order, 'start')).body;
    await act(tech, order, 'resolve', undefined, '螺丝松动').expect(200);
    expect(await status()).toBe('running');
  });
});

describe('处理流程', () => {
  it('完整走一遍：报修 → 接单 → 开始 → 等配件 → 继续 → 完工 → 退回 → 再完工 → 关闭', async () => {
    let order = await newOrder();
    expect(order).toMatchObject({ status: 'OPEN', version: 1, machineCode: 'CNC-01' });
    const steps: [Client, string, string, string?, string?][] = [
      [tech, 'claim', 'CLAIMED'], [tech, 'start', 'IN_PROGRESS'], [tech, 'wait', 'WAITING_PARTS', '缺 6204 轴承'],
      [tech, 'resume', 'IN_PROGRESS'], [tech, 'resolve', 'RESOLVED', undefined, '螺丝松动'], [operator, 'reopen', 'IN_PROGRESS', '还是有响声'],
      [tech, 'resolve', 'RESOLVED', '换了 6204 轴承', '轴承磨损'], [operator, 'close', 'CLOSED'],
    ];
    for (const [who, action, expected, note, cause] of steps) {
      order = (await act(who, order, action, note, cause).expect(200)).body;
      expect(order.status, action).toBe(expected);
      if (action === 'reopen') expect(order.resolvedAt).toBeNull();              // 退回了就不算修好，停机时间要继续算
    }
    expect(order).toMatchObject({ version: 9, assigneeName: '王维修', rootCause: '轴承磨损', actions: [] });
    expect(order.history.map((h: { action: string }) => h.action)).toEqual(
      ['create', 'claim', 'start', 'wait', 'resume', 'resolve', 'reopen', 'resolve', 'close']);
    expect(order.history[3]).toMatchObject({ actor: '王维修', note: '缺 6204 轴承' });
    expect(order.history[7].note).toBe('轴承磨损：换了 6204 轴承');
  });

  it('不按顺序操作，返回 422 和原因', async () => {
    const order = await newOrder();
    const res = await act(manager, order, 'close').expect(422);
    expect(res.body.message).toContain('当前状态（OPEN）');
  });

  it('故障原因只能从选项里选', async () => {
    await act(tech, await newOrder(), 'resolve', undefined, '随便写的').expect(400);
  });

  it('角色不对，返回 403', async () => {
    await act(operator, await newOrder(), 'claim').expect(403);
  });

  it('列表里的 actions 随角色变化', async () => {
    const order = await newOrder();
    const actionsFor = async (who: Client) =>
      (await who.get('/api/work-orders?status=OPEN')).body.find((o: { id: number }) => o.id === order.id).actions;
    expect(await actionsFor(tech)).toEqual(['claim']);
    expect(await actionsFor(manager)).toEqual(['cancel']);
    expect(await actionsFor(operator)).toEqual([]);
  });
});

describe('并发', () => {
  it('两个维修工同时抢一张单 20 次：每次刚好一个成功，一个收到 409', async () => {
    for (let i = 0; i < 20; i++) {
      const order = await newOrder({ title: `抢单测试 ${i}` });
      const results = await Promise.all([act(tech, order, 'claim'), act(tech2, order, 'claim')]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      const { body } = await tech.get(`/api/work-orders/${order.id}`);
      const winner = results[0].status === 200 ? '王维修' : '陈维修';
      expect(body.assigneeName).toBe(winner);
      expect(body.history.filter((h: { action: string }) => h.action === 'claim')).toHaveLength(1);
    }
  });

  it('用旧版本号操作，提示刷新，不会覆盖别人的修改', async () => {
    const order = await newOrder();
    await act(tech, order, 'claim').expect(200);
    const res = await act(manager, order, 'cancel', '重复报修').expect(409);
    expect(res.body.message).toContain('刷新');
  });
});
