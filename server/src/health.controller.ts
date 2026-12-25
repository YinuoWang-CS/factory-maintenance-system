import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from './auth/user.js';
import { Db } from './db/db.service.js';
import { RedisService } from './redis/redis.service.js';

@ApiExcludeController()
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly db: Db, private readonly redis: RedisService) {}

  /** 进程还活着吗？不活着就重启。这里不能查数据库：数据库坏了，重启服务器也没用。 */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** 能接待用户吗？不能就先别把请求分给它。 */
  @Get('ready')
  async ready() {
    const database = await this.db.rows('SELECT 1').then(() => true, () => false);
    const redis = await this.redis.client.ping().then(() => true, () => false);
    if (!database) throw new ServiceUnavailableException({ status: 'down', database, redis });
    return { status: redis ? 'ok' : 'degraded', database, redis };             // Redis 坏了还能用，只是慢一点
  }
}
