import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { Roles } from '../auth/user.js';
import { Db } from '../db/db.service.js';
import { RedisService } from '../redis/redis.service.js';

class KpiQuery {
  /** 统计最近几天 */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) days?: number;
}

export interface MachineKpi {
  code: string; name: string;
  failures: number;                                           // 故障次数（紧急工单）
  downHours: number;
  mtbfHours: number | null;                                   // 平均多久坏一次
  mttrMinutes: number | null;                                 // 平均修多久
  availability: number; performance: number; quality: number; oee: number;
}

@Injectable()
export class KpiService {
  constructor(private readonly db: Db, private readonly redis: RedisService) {}

  /** 结果缓存 30 秒：主管每次打开页面，不用每次都重新计算。 */
  overview(days: number) {
    return this.redis.cached(`kpi:${days}`, 30, () => this.compute(days));
  }

  async compute(days: number) {
    const machines = await this.db.rows<MachineKpi>(
      `WITH span AS (
         -- 每台设备的统计时间段：最近 N 天，但不早于设备投入使用的时间
         SELECT id, code, name, ideal_per_hour, tstzrange(GREATEST(created_at, now() - $1 * interval '1 day'), now()) AS period
         FROM machines
       ), down AS (
         -- 停机时间 = 紧急工单从报修到修好。两张单的时间会重叠，先用 range_agg 合并，否则会重复计算
         SELECT s.id, r AS piece
         FROM span s
         CROSS JOIN LATERAL (SELECT range_agg(tstzrange(w.created_at, COALESCE(w.resolved_at, now())) * s.period) AS merged
                             FROM work_orders w
                             WHERE w.machine_id = s.id AND w.priority = 4 AND w.status <> 'CANCELLED'
                               AND tstzrange(w.created_at, COALESCE(w.resolved_at, now())) && s.period) m
         CROSS JOIN LATERAL unnest(m.merged) AS r
       ), per_machine AS (
         SELECT s.*, extract(epoch FROM upper(s.period) - lower(s.period)) / 3600 AS hours,
                COALESCE((SELECT sum(extract(epoch FROM upper(piece) - lower(piece))) / 3600 FROM down d WHERE d.id = s.id), 0) AS down_hours,
                (SELECT count(*) FROM work_orders w WHERE w.machine_id = s.id AND w.priority = 4
                 AND w.status <> 'CANCELLED' AND s.period @> w.created_at) AS failures,
                (SELECT avg(extract(epoch FROM resolved_at - created_at)) / 60 FROM work_orders w
                 WHERE w.machine_id = s.id AND w.priority = 4 AND s.period @> w.created_at) AS mttr,
                (SELECT COALESCE(sum(parts), 0) FROM production_hourly p WHERE p.machine_id = s.id AND s.period @> p.hour) AS parts,
                (SELECT COALESCE(sum(defects), 0) FROM production_hourly p WHERE p.machine_id = s.id AND s.period @> p.hour) AS defects
         FROM span s
       )
       SELECT code, name, failures::int,
              round(down_hours, 1)::float AS "downHours",
              round((hours - down_hours) / NULLIF(failures, 0), 1)::float AS "mtbfHours",
              round(mttr, 0)::float AS "mttrMinutes",
              round((hours - down_hours) / hours, 4)::float AS availability,
              round(parts / NULLIF((hours - down_hours) * ideal_per_hour, 0), 4)::float AS performance,
              round((parts - defects)::numeric / NULLIF(parts, 0), 4)::float AS quality,
              round((parts - defects) / (hours * ideal_per_hour), 4)::float AS oee
       FROM per_machine ORDER BY oee`, [days]);

    const [response] = await this.db.rows<{ orders: number; responseMinutes: number | null; reopened: number }>(
      `SELECT count(*)::int AS orders,
              round(avg(extract(epoch FROM claimed_at - created_at)) / 60, 1)::float AS "responseMinutes",
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM work_order_events e
                                             WHERE e.work_order_id = w.id AND e.action = 'reopen'))::int AS reopened
       FROM work_orders w WHERE created_at > now() - $1 * interval '1 day' AND status <> 'CANCELLED'`, [days]);

    // 帕累托图用：哪几种原因造成了大部分停机
    const causes = await this.db.rows<{ cause: string; count: number; hours: number }>(
      `SELECT root_cause AS cause, count(*)::int AS count,
              round(sum(extract(epoch FROM resolved_at - created_at)) / 3600, 1)::float AS hours
       FROM work_orders
       WHERE root_cause IS NOT NULL AND resolved_at IS NOT NULL AND created_at > now() - $1 * interval '1 day'
       GROUP BY root_cause ORDER BY hours DESC LIMIT 8`, [days]);
    return { days, ...response, machines, causes };
  }
}

@ApiTags('指标')
@Controller('api/kpi')
class KpiController {
  constructor(private readonly kpi: KpiService) {}

  @Get()
  @Roles('manager')
  overview(@Query() query: KpiQuery) {
    return this.kpi.overview(query.days ?? 30);
  }
}

@Module({ controllers: [KpiController], providers: [KpiService] })
export class KpiModule {}
