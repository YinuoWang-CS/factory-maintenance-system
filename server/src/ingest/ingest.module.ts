import {
  Body, CanActivate, Controller, ExecutionContext, HttpCode, Injectable, Module, Post, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, Length, Min, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../auth/user.js';
import { config } from '../config.js';
import { Db, type Sql } from '../db/db.service.js';
import { EventsService } from '../events/events.service.js';
import { alarmsReceived, ordersCreated, telemetryReceived } from '../metrics/metrics.js';
import { WorkOrdersModule } from '../work-orders/work-orders.module.js';
import { WorkOrdersService } from '../work-orders/work-orders.service.js';

class ReadingDto {
  @IsString() @Length(1, 30) machine: string;
  @IsISO8601() ts: string;
  @IsNumber() temperature: number;
  @IsNumber() vibration: number;
  @IsInt() @Min(0) parts: number;
  @IsInt() @Min(0) defects: number;
}

class AlarmDto {
  @IsString() @Length(1, 100) eventId: string;
  @IsString() @Length(1, 30) machine: string;
  @IsString() @Length(1, 30) code: string;
  @IsIn(['warning', 'critical']) level: 'warning' | 'critical';
  @IsString() @Length(1, 200) message: string;
  @IsOptional() @IsNumber() value?: number;
  @IsISO8601() occurredAt: string;
}

export class BatchDto {
  /** 网关生成的批次编号。重试时编号不变 */
  @IsString() @Length(8, 100) batchId: string;
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => ReadingDto) readings: ReadingDto[];
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => AlarmDto) alarms: AlarmDto[];
}

/** 网关是机器，不是人，所以不用账号登录，用一把 API 钥匙。 */
@Injectable()
class ApiKeyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const given = Buffer.from(String(ctx.switchToHttp().getRequest<Request>().headers['x-api-key'] ?? ''));
    const expected = Buffer.from(config.ingestKey);
    // 固定时间比较：普通的 === 遇到第一个不同的字符就停，攻击者能靠时间差一位一位猜出钥匙
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new UnauthorizedException('API 钥匙不对');
    return true;
  }
}

@Injectable()
export class IngestService {
  constructor(private readonly db: Db, private readonly orders: WorkOrdersService, private readonly events: EventsService) {}

  async ingest(batch: BatchDto): Promise<{ duplicate: boolean; ordersCreated: number }> {
    const changed = new Set<number>();                        // 有变化的工单
    let created = 0;
    const duplicate = await this.db.transaction(async (tx) => {
      // 幂等：这个批次处理过就直接跳过。编号和数据在同一个事务里保存，所以不会「记了编号却没存数据」
      const first = await tx.query('INSERT INTO ingest_batches (batch_id) VALUES ($1) ON CONFLICT DO NOTHING', [batch.batchId]);
      if (first.rowCount === 0) return true;

      const { rows } = await tx.query<{ id: number; code: string; name: string }>('SELECT id, code, name FROM machines');
      const machines = new Map(rows.map((m) => [m.code, m]));
      const readings = batch.readings.filter((r) => machines.has(r.machine));            // 没登记的设备忽略
      if (readings.length > 0) await this.saveReadings(tx, readings, machines);

      for (const alarm of batch.alarms) {
        const machine = machines.get(alarm.machine);
        if (!machine) continue;
        const result = await this.saveAlarm(tx, alarm, machine);
        if (result) { changed.add(result.orderId); if (result.isNew) created += 1; }
      }
      return false;
    });
    if (duplicate) return { duplicate: true, ordersCreated: 0 };

    telemetryReceived.inc(batch.readings.length);
    for (const a of batch.alarms) alarmsReceived.inc({ code: a.code });
    ordersCreated.inc({ source: 'alarm' }, created);
    if (batch.readings.length > 0) this.events.publish('telemetry', latestPerMachine(batch.readings));
    for (const id of changed) this.events.publish('orders.changed', { id });
    return { duplicate: false, ordersCreated: created };
  }

  /** 批量写入：把每一列做成数组，一条 SQL 写完几百行，比一行一条 INSERT 快很多。 */
  private async saveReadings(tx: Sql, readings: ReadingDto[], machines: Map<string, { id: number }>): Promise<void> {
    const columns = [
      readings.map((r) => machines.get(r.machine)!.id), readings.map((r) => r.ts),
      readings.map((r) => r.temperature), readings.map((r) => r.vibration),
      readings.map((r) => r.parts), readings.map((r) => r.defects),
    ];
    await tx.query(
      `INSERT INTO telemetry (machine_id, ts, temperature, vibration)
       SELECT id, ts, temp, vib FROM unnest($1::bigint[], $2::timestamptz[], $3::real[], $4::real[]) AS t (id, ts, temp, vib)`,
      columns.slice(0, 4));
    await tx.query(
      `INSERT INTO production_hourly (machine_id, hour, parts, defects)
       SELECT id, date_trunc('hour', ts), sum(parts), sum(defects)
       FROM unnest($1::bigint[], $2::timestamptz[], $3::int[], $4::int[]) AS t (id, ts, parts, defects)
       GROUP BY 1, 2 ORDER BY 1, 2                            -- 固定顺序加锁，避免两批数据互相等待（死锁）
       ON CONFLICT (machine_id, hour) DO UPDATE
       SET parts = production_hourly.parts + EXCLUDED.parts, defects = production_hourly.defects + EXCLUDED.defects`,
      [columns[0], columns[1], columns[4], columns[5]]);
  }

  /** 保存报警，并自动开单。同一个问题反复报警，只会有一张单。 */
  private async saveAlarm(tx: Sql, alarm: AlarmDto, machine: { id: number; name: string }) {
    const saved = await tx.query<{ id: number }>(
      `INSERT INTO alarms (event_id, machine_id, code, level, message, value, occurred_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (event_id) DO NOTHING RETURNING id`,
      [alarm.eventId, machine.id, alarm.code, alarm.level, alarm.message, alarm.value ?? null, alarm.occurredAt]);
    if (saved.rowCount === 0) return null;                    // 这条报警收过了

    // 有没关闭的单，就把报警次数加 1；没有，就新开一张。交给数据库的唯一索引判断，两批数据同时到也不会开两张
    const { rows: [order] } = await tx.query<{ id: number; isNew: boolean; reopen: boolean }>(
      `INSERT INTO work_orders (machine_id, title, description, priority, source, alarm_code, alarm_count, created_at)
       VALUES ($1, $2, $3, $4, 'alarm', $5, 1, $6)
       ON CONFLICT (machine_id, alarm_code) WHERE alarm_code IS NOT NULL AND status NOT IN ('CLOSED', 'CANCELLED')
       DO UPDATE SET alarm_count = work_orders.alarm_count + 1,                         -- 不改 version：否则维修工点按钮时总是冲突
                     priority = GREATEST(work_orders.priority, EXCLUDED.priority)
       RETURNING id, (xmax = 0) AS "isNew",                                             -- xmax = 0 表示这是新插入的行
                 (status = 'RESOLVED' AND resolved_at < $6) AS reopen`,
      [machine.id, alarm.message.slice(0, 100), `${machine.name}：${alarm.message}`, alarm.level === 'critical' ? 4 : 3,
        alarm.code, alarm.occurredAt]);

    if (order.isNew) await this.orders.addEvent(tx, order.id, null, 'create', null, 'OPEN', '设备报警，自动开单');
    if (order.reopen) {                                       // 修完又报警，说明没修好，自动退回
      await tx.query(`UPDATE work_orders SET status = 'IN_PROGRESS', resolved_at = NULL, version = version + 1 WHERE id = $1`, [order.id]);
      await this.orders.addEvent(tx, order.id, null, 'reopen', 'RESOLVED', 'IN_PROGRESS', '修好之后又报警，自动退回');
    }
    await tx.query('UPDATE alarms SET work_order_id = $1 WHERE id = $2', [order.id, saved.rows[0].id]);
    return { orderId: order.id, isNew: order.isNew };
  }
}

/** 每台设备只推最新的一条，网页不需要全部。 */
function latestPerMachine(readings: ReadingDto[]): ReadingDto[] {
  const latest = new Map<string, ReadingDto>();
  for (const r of readings) {
    const old = latest.get(r.machine);
    if (!old || old.ts <= r.ts) latest.set(r.machine, r);
  }
  return [...latest.values()];
}

@ApiTags('设备数据')
@ApiHeader({ name: 'x-api-key', required: true })
@Controller('api/ingest')
class IngestController {
  constructor(private readonly ingest: IngestService) {}

  @Public()
  @UseGuards(ApiKeyGuard)
  @Post('batches')
  @HttpCode(202)                                              // 202 = 已接收
  receive(@Body() batch: BatchDto) {
    return this.ingest.ingest(batch);
  }
}

@Module({ imports: [WorkOrdersModule], controllers: [IngestController], providers: [IngestService] })
export class IngestModule {}
