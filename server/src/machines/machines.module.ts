import { Controller, Get, Injectable, Module, Param, ParseIntPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Db } from '../db/db.service.js';

@Injectable()
export class MachinesService {
  constructor(private readonly db: Db) {}

  list() {
    return this.db.rows(
      `SELECT m.id, m.code, m.name, m.line,
              -- 设备状态由没修好的工单决定：有紧急单 = 停机，有其他单 = 有故障，没有 = 正常
              CASE WHEN o.worst = 4 THEN 'down' WHEN o.count > 0 THEN 'warning' ELSE 'running' END AS status, o.count AS "openOrders",
              -- 15 秒没有数据，就算失联
              COALESCE(t.ts > now() - interval '15 seconds', false) AS online,
              t.temperature, t.vibration
       FROM machines m
       CROSS JOIN LATERAL (SELECT count(*)::int AS count, max(priority) AS worst FROM work_orders
                           WHERE machine_id = m.id AND status NOT IN ('RESOLVED', 'CLOSED', 'CANCELLED')) o
       LEFT JOIN LATERAL (SELECT ts, temperature, vibration FROM telemetry
                          WHERE machine_id = m.id ORDER BY ts DESC LIMIT 1) t ON true
       ORDER BY m.line, m.code`);
  }

  /** 最近 15 分钟的曲线，每 5 秒取一个平均值。直接返回每秒的原始数据，网页会很卡。 */
  telemetry(id: number) {
    return this.db.rows(
      `SELECT to_timestamp(floor(extract(epoch FROM ts) / 5) * 5) AS ts,
              round(avg(temperature)::numeric, 1)::float AS temperature, round(avg(vibration)::numeric, 2)::float AS vibration
       FROM telemetry WHERE machine_id = $1 AND ts > now() - interval '15 minutes'
       GROUP BY 1 ORDER BY 1`, [id]);
  }

  alarms(id: number) {
    return this.db.rows(
      `SELECT id, code, level, message, value, occurred_at AS "occurredAt", work_order_id AS "workOrderId"
       FROM alarms WHERE machine_id = $1 ORDER BY occurred_at DESC LIMIT 20`, [id]);
  }
}

@ApiTags('设备')
@Controller('api/machines')
export class MachinesController {
  constructor(private readonly machines: MachinesService) {}

  @Get() list() { return this.machines.list(); }
  @Get(':id/telemetry') telemetry(@Param('id', ParseIntPipe) id: number) { return this.machines.telemetry(id); }
  @Get(':id/alarms') alarms(@Param('id', ParseIntPipe) id: number) { return this.machines.alarms(id); }
}

@Module({ controllers: [MachinesController], providers: [MachinesService] })
export class MachinesModule {}
