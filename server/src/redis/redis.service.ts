import { Global, Injectable, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { config } from '../config.js';

/** Redis 做三件事：缓存指标、限制登录次数、在多台服务器之间转发实时消息。 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly log = new Logger('Redis');
  readonly client = new Redis(config.redisUrl, { maxRetriesPerRequest: 1 });

  constructor() {
    this.client.on('error', (e) => this.log.warn(`连接出错：${e.message}`));
  }

  /** 先查缓存，没有再计算。Redis 坏了也不影响业务，只是慢一点。 */
  async cached<T>(key: string, seconds: number, compute: () => Promise<T>): Promise<T> {
    try {
      const hit = await this.client.get(key);
      if (hit) return JSON.parse(hit) as T;
    } catch { /* 缓存读不到就当没有 */ }
    const value = await compute();
    this.client.set(key, JSON.stringify(value), 'EX', seconds).catch(() => {});
    return value;
  }

  /** 限流：窗口期内第几次。第一次出现时设置过期时间，到期后自动清零。 */
  async hit(key: string, windowSeconds: number): Promise<number> {
    try {
      const count = await this.client.incr(key);
      if (count === 1) await this.client.expire(key, windowSeconds);
      return count;
    } catch {
      return 0;                                               // Redis 不可用时放行，不能让所有人都登录不了
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.client.disconnect();
  }
}

@Global()
@Module({ providers: [RedisService], exports: [RedisService] })
export class RedisModule {}
