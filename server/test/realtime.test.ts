import { io } from 'socket.io-client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type Ctx, start } from './helpers.js';

let ctx: Ctx;
beforeAll(async () => { ctx = await start(); });
afterAll(() => ctx.app.close());

it('没登录，实时连接被拒绝', async () => {
  const socket = io(ctx.url, { path: '/ws', reconnection: false });
  const message = await new Promise((resolve) => socket.on('connect_error', (e) => resolve(e.message)));
  expect(message).toBe('请先登录');
});

it('有人报修，其他人立刻收到通知', async () => {
  const socket = io(ctx.url, { path: '/ws', extraHeaders: { cookie: await ctx.cookie('technician') } });
  await new Promise<void>((resolve) => socket.on('connect', () => resolve()));
  const received = new Promise((resolve) => socket.on('orders.changed', resolve));
  const { body } = await (await ctx.as('operator')).post('/api/work-orders', { machineId: 1, title: '漏油', priority: 2 });
  expect(await received).toEqual({ id: body.id });
  socket.close();
});
