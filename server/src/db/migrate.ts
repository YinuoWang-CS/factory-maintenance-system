import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';

/** 按文件名顺序执行 migrations 里没跑过的 SQL。作用和 Java 项目里的 Flyway 一样。 */
export async function migrate(pool: Pool, dir = path.resolve('migrations')): Promise<string[]> {
  const client = await pool.connect();
  const done: string[] = [];
  try {
    // 咨询锁：同时启动两台服务器时，只让一台执行迁移，另一台等着
    await client.query('SELECT pg_advisory_lock(727001)');
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    const applied = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      if (applied.has(file)) continue;
      await client.query('BEGIN');
      try {
        await client.query(await readFile(path.join(dir, file), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');                       // 这个文件只执行了一半时，全部撤销
        throw error;
      }
      done.push(file);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)');
    client.release();
  }
  return done;
}
