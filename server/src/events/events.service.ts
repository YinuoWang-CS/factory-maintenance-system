import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Subject } from 'rxjs';
import { RedisService } from '../redis/redis.service.js';

const CHANNEL = 'factory:events';

export interface AppEvent {
  name: 'orders.changed' | 'machines.changed' | 'telemetry';
  data: unknown;
}

/**
 * 实时消息的中转站。
 * 有两台服务器时，用户 A 连在 1 号，用户 B 连在 2 号。1 号收到更新后，要让 B 也看到，
 * 所以消息先发到 Redis，再由每台服务器推给自己的用户。
 */
@Injectable()
export class EventsService implements OnModuleInit, OnModuleDestroy {
  readonly stream = new Subject<AppEvent>();
  private subscriber?: ReturnType<RedisService['client']['duplicate']>;

  constructor(private readonly redis: RedisService) {}

  async onModuleInit(): Promise<void> {
    this.subscriber = this.redis.client.duplicate();          // 订阅会占用整条连接，所以要单独一条
    this.subscriber.on('error', () => {});
    this.subscriber.on('message', (_channel, text) => this.stream.next(JSON.parse(text)));
    await this.subscriber.subscribe(CHANNEL).catch(() => {});
  }

  publish(name: AppEvent['name'], data: unknown): void {
    const event: AppEvent = { name, data };
    // Redis 坏了，就只推给本机的用户，不影响业务
    this.redis.client.publish(CHANNEL, JSON.stringify(event)).catch(() => this.stream.next(event));
  }

  onModuleDestroy(): void {
    this.subscriber?.disconnect();
  }
}
