import 'reflect-metadata';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import request from 'supertest';

// 必须在加载 app 之前设置：测试用单独的数据库，绝对不碰开发的数据
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://factory:factory@localhost:5434/factory_test';
const { AppModule } = await import('../src/app.module.js');
const { Db } = await import('../src/db/db.service.js');
const { migrate } = await import('../src/db/migrate.js');
const { RedisService } = await import('../src/redis/redis.service.js');
const { setup } = await import('../src/setup.js');

export type Who = 'operator' | 'technician' | 'technician2' | 'manager';

export interface Ctx {
  app: NestExpressApplication;
  url: string;
  db: InstanceType<typeof Db>;
  cookie: (who: Who) => Promise<string>;
  as: (who: Who) => Promise<Client>;
}

export interface Client {
  get: (path: string) => request.Test;
  post: (path: string, body?: object) => request.Test;
}

/** 启动一个真的服务器，连真的 PostgreSQL。每个测试文件从空数据库开始。 */
export async function start(): Promise<Ctx> {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = module.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  setup(app);
  const db = app.get(Db);
  await db.pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(db.pool);
  await db.pool.query('TRUNCATE work_orders, work_order_events, alarms, production_hourly RESTART IDENTITY CASCADE'); // 不要演示历史
  await app.get(RedisService).client.flushdb();
  await app.listen(0);                                        // 0 = 随便找一个空闲端口
  const url = `http://localhost:${(app.getHttpServer().address() as AddressInfo).port}`;

  const cookies = new Map<Who, string>();
  const cookie = async (who: Who): Promise<string> => {
    if (!cookies.has(who)) {
      const res = await request(url).post('/api/auth/login').send({ username: who, password: 'demo1234' }).expect(200);
      cookies.set(who, res.headers['set-cookie'][0].split(';')[0]);
    }
    return cookies.get(who)!;
  };
  const as = async (who: Who): Promise<Client> => {
    const c = await cookie(who);
    return {
      get: (path) => request(url).get(path).set('cookie', c),
      post: (path, body = {}) => request(url).post(path).set('cookie', c).send(body),
    };
  };
  return { app, url, db, cookie, as };
}

/** 模拟网关发数据。 */
export function ingest(ctx: Ctx, batch: { batchId: string; readings?: object[]; alarms?: object[] }, key = 'dev-gateway-key') {
  return request(ctx.url).post('/api/ingest/batches').set('x-api-key', key).send({ readings: [], alarms: [], ...batch });
}

export const alarm = (eventId: string, over: object = {}) => ({
  eventId, machine: 'CNC-01', code: 'TEMP_HIGH', level: 'warning', message: '温度过高', value: 91.2,
  occurredAt: new Date().toISOString(), ...over,
});
