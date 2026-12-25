import { afterAll, beforeAll, expect, it } from 'vitest';
import { type Ctx, start } from './helpers.js';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await start();
  // 手工准备的数据：CNC-01 在 10 小时里停了两次，两张单的时间有重叠
  await ctx.db.pool.query(`
    DELETE FROM machines WHERE code <> 'CNC-01';
    UPDATE machines SET created_at = now() - interval '10 hours', ideal_per_hour = 100;
    INSERT INTO work_orders (machine_id, title, priority, status, root_cause, created_at, claimed_at, resolved_at)
    SELECT id, '停机', 4, 'CLOSED', '轴承磨损', now() - interval '8 hours', now() - interval '7 hours 50 minutes', now() - interval '6 hours' FROM machines
    UNION ALL
    SELECT id, '停机', 4, 'CLOSED', '螺丝松动', now() - interval '7 hours', now() - interval '6 hours 40 minutes', now() - interval '5 hours' FROM machines;
    INSERT INTO production_hourly (machine_id, hour, parts, defects)
    SELECT id, date_trunc('hour', now()) - interval '2 hours', 560, 56 FROM machines;`);
});
afterAll(() => ctx.app.close());

it('指标和手算的一样', async () => {
  const result = (await (await ctx.as('manager')).get('/api/kpi?days=30').expect(200)).body;
  // 停机：8 点到 6 点、7 点到 5 点，合并后是 3 小时（不是 4 小时）
  // 可用率 = 7/10；性能 = 560/(7×100) = 0.8；良率 = 504/560 = 0.9；OEE = 0.7×0.8×0.9 = 0.504
  expect(result.machines).toEqual([{
    code: 'CNC-01', name: '数控机床 1 号', failures: 2, downHours: 3, mtbfHours: 3.5, mttrMinutes: 120,
    availability: 0.7, performance: 0.8, quality: 0.9, oee: 0.504,
  }]);
  expect(result).toMatchObject({ orders: 2, responseMinutes: 15 });
  expect(result.causes).toHaveLength(2);
});
