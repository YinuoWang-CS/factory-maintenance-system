import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module.js';
import { DbModule } from './db/db.service.js';
import { EventsModule } from './events/events.gateway.js';
import { HealthController } from './health.controller.js';
import { IngestModule } from './ingest/ingest.module.js';
import { KpiModule } from './kpi/kpi.module.js';
import { MachinesModule } from './machines/machines.module.js';
import { MetricsModule } from './metrics/metrics.js';
import { RedisModule } from './redis/redis.service.js';
import { WorkOrdersModule } from './work-orders/work-orders.module.js';

@Module({
  imports: [DbModule, RedisModule, AuthModule, EventsModule, MachinesModule, WorkOrdersModule, IngestModule, KpiModule, MetricsModule],
  controllers: [HealthController],
})
export class AppModule {}
