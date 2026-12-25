import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { alarm, type Ctx, ingest, start } from './helpers.js';

let ctx: Ctx;
beforeAll(async () => { ctx = await start(); });
afterAll(() => ctx.app.close());
beforeEach(() => ctx.db.pool.query(
  'TRUNCATE work_orders, work_order_events, alarms, telemetry, production_hourly, ingest_batches RESTART IDENTITY CASCADE'));

const orders = () => ctx.db.rows<{ id: number; status: string; priority: number; alarm_count: number; version: number }>(
  'SELECT id, status, priority, alarm_count, version FROM work_orders ORDER BY id');
const reading = (ts: string, over: object = {}) =>
  ({ machine: 'CNC-01', ts, temperature: 60.5, vibration: 1.2, parts: 2, defects: 1, ...over });

describe('接收网关的数据', () => {
  it('钥匙不对，返回 401', async () => {
    await ingest(ctx, { batchId: 'batch-0001' }, 'wrong-key').expect(401);
  });

  it('边界：一批 1000 条可以，1001 条返回 400', async () => {
    const many = (n: number) => Array(n).fill(reading('2026-01-01T00:00:00.000Z', { temperature: 60.123456 }));
    await ingest(ctx, { batchId: 'batch-1000', readings: many(1000) }).expect(202);
    await ingest(ctx, { batchId: 'batch-1001', readings: many(1001) }).expect(400);
  });

  it('同一批重复发送，只算一次（产量不会翻倍）', async () => {
    const batch = { batchId: 'batch-0002', readings: [reading('2026-01-01T08:10:00Z'), reading('2026-01-01T08:50:00Z')] };
    expect((await ingest(ctx, batch).expect(202)).body.duplicate).toBe(false);
    expect((await ingest(ctx, batch).expect(202)).body.duplicate).toBe(true);
    expect(await ctx.db.rows('SELECT parts, defects FROM production_hourly')).toEqual([{ parts: 4, defects: 2 }]);
    expect(await ctx.db.rows('SELECT count(*)::int AS n FROM telemetry')).toEqual([{ n: 2 }]);
  });

  it('同一批同时发两次，也只算一次', async () => {
    const batch = { batchId: 'batch-0003', readings: [reading('2026-01-01T08:10:00Z')] };
    const both = await Promise.all([ingest(ctx, batch), ingest(ctx, batch)]);
    expect(both.map((r) => r.body.duplicate).sort()).toEqual([false, true]);
    expect(await ctx.db.rows('SELECT parts FROM production_hourly')).toEqual([{ parts: 2 }]);
  });

  it('没登记的设备会被忽略，不影响同一批的其他数据', async () => {
    await ingest(ctx, { batchId: 'batch-0004', readings: [reading('2026-01-01T08:00:00Z', { machine: 'XXX-99' }), reading('2026-01-01T08:00:01Z')] })
      .expect(202);
    expect(await ctx.db.rows('SELECT count(*)::int AS n FROM telemetry')).toEqual([{ n: 1 }]);
  });
});

describe('报警自动开单', () => {
  it('同一个问题报 3 次警，只有一张单，次数是 3，版本号不变', async () => {
    const res = await ingest(ctx, { batchId: 'batch-0005', alarms: [alarm('e1'), alarm('e2'), alarm('e3', { level: 'critical' })] });
    expect(res.body.ordersCreated).toBe(1);
    expect(await orders()).toEqual([{ id: 1, status: 'OPEN', priority: 4, alarm_count: 3, version: 1 }]);
  });

  it('同一条报警（编号相同）重复收到，只算一次', async () => {
    await ingest(ctx, { batchId: 'batch-0006', alarms: [alarm('e1')] }).expect(202);
    await ingest(ctx, { batchId: 'batch-0007', alarms: [alarm('e1')] }).expect(202);          // 不能报错，否则网关会一直重发
    expect((await orders())[0].alarm_count).toBe(1);
  });

  it('10 批数据同时到，都是同一个问题，也只开一张单', async () => {
    await Promise.all(Array.from({ length: 10 }, (_, i) =>
      ingest(ctx, { batchId: `parallel-${i}`, alarms: [alarm(`p${i}`)] }).expect(202)));
    expect(await orders()).toMatchObject([{ alarm_count: 10 }]);
  });

  it('不同的问题分开开单', async () => {
    await ingest(ctx, { batchId: 'batch-0008', alarms: [alarm('e1'), alarm('e2', { code: 'VIB_HIGH' }), alarm('e3', { machine: 'CNC-02' })] });
    expect(await orders()).toHaveLength(3);
  });

  it('修好之后又报警，自动退回；修好之前的报警晚到，不退回', async () => {
    await ingest(ctx, { batchId: 'batch-0009', alarms: [alarm('e1')] });
    const tech = await ctx.as('technician');
    let order = { id: 1, version: 1 };
    for (const [action, cause] of [['claim'], ['start'], ['resolve', '冷却液不足']]) {
      order = (await tech.post('/api/work-orders/1/actions', { action, version: order.version, cause }).expect(200)).body;
    }
    const early = new Date(Date.now() - 3600_000).toISOString();
    await ingest(ctx, { batchId: 'batch-0010', alarms: [alarm('late', { occurredAt: early })] });
    expect((await orders())[0].status).toBe('RESOLVED');
    await ingest(ctx, { batchId: 'batch-0011', alarms: [alarm('e2', { occurredAt: new Date(Date.now() + 1000).toISOString() })] });
    expect((await orders())[0].status).toBe('IN_PROGRESS');
  });

  it('工单关闭之后再报警，开一张新的', async () => {
    await ingest(ctx, { batchId: 'batch-0012', alarms: [alarm('e1')] });
    await ctx.db.pool.query(`UPDATE work_orders SET status = 'CLOSED'`);
    await ingest(ctx, { batchId: 'batch-0013', alarms: [alarm('e2')] });
    expect((await orders()).map((o) => o.status)).toEqual(['CLOSED', 'OPEN']);
  });
});
