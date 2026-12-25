import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { config } from '../config.js';

// PostgreSQL 的 BIGINT 默认以文字返回（怕超过 JS 的安全整数）。这里的编号不会那么大，转成数字更方便
pg.types.setTypeParser(20, Number);

export type Sql = Pick<pg.PoolClient, 'query'>;

@Injectable()
export class Db implements OnModuleDestroy {
  // 连接池：提前建好一批连接反复使用。每次请求都新建连接，要多花几十毫秒
  readonly pool = new pg.Pool({ connectionString: config.databaseUrl, max: 20 });

  async rows<T extends pg.QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pool.query<T>(sql, params)).rows;     // $1、$2 占位符：参数和 SQL 分开传，防止 SQL 注入
  }

  /** 在一个事务里执行：全部成功才提交，任何一步出错就全部撤销。 */
  async transaction<T>(work: (tx: Sql) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();                                       // 一定要还回连接池，否则连接会用光
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}

@Global()                                                     // 全局模块：其他模块不用重复导入
@Module({ providers: [Db], exports: [Db] })
export class DbModule {}
