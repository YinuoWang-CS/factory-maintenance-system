import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { CurrentUser } from '../auth/user.js';
import { Db, type Sql } from '../db/db.service.js';
import { EventsService } from '../events/events.service.js';
import { ordersCreated } from '../metrics/metrics.js';
import type { ActionDto, CreateOrderDto, ListQuery } from './dto.js';
import { availableActions, CAUSES, RULES, type Status, whyNot } from './state-machine.js';

const SELECT = `
  SELECT w.id, 'WO-' || lpad(w.id::text, 5, '0') AS code, w.title, w.description, w.priority, w.status, w.source,
         w.alarm_code AS "alarmCode", w.alarm_count AS "alarmCount", w.root_cause AS "rootCause", w.version,
         w.machine_id AS "machineId", m.code AS "machineCode", m.name AS "machineName",
         w.assignee_id AS "assigneeId", a.display_name AS "assigneeName", r.display_name AS "reporterName",
         w.created_at AS "createdAt", w.claimed_at AS "claimedAt", w.started_at AS "startedAt",
         w.resolved_at AS "resolvedAt", w.closed_at AS "closedAt"
  FROM work_orders w
  JOIN machines m ON m.id = w.machine_id
  LEFT JOIN users a ON a.id = w.assignee_id
  LEFT JOIN users r ON r.id = w.reporter_id`;

export interface Order {
  id: number; code: string; title: string; description: string; priority: number; status: Status;
  source: 'manual' | 'alarm'; alarmCode: string | null; alarmCount: number; rootCause: string | null; version: number;
  machineId: number; machineCode: string; machineName: string;
  assigneeId: number | null; assigneeName: string | null; reporterName: string | null;
  createdAt: Date; claimedAt: Date | null; startedAt: Date | null; resolvedAt: Date | null; closedAt: Date | null;
}

// 每个动作要顺便记录哪个时间
const TIME_COLUMN: Partial<Record<Status, string>> = {
  CLAIMED: 'claimed_at', IN_PROGRESS: 'started_at', RESOLVED: 'resolved_at', CLOSED: 'closed_at',
};

@Injectable()
export class WorkOrdersService {
  constructor(private readonly db: Db, private readonly events: EventsService) {}

  async list(q: ListQuery, user: CurrentUser) {
    const rows = await this.db.rows<Order>(
      `${SELECT}
       WHERE ($1::text IS NULL OR w.status = $1) AND ($2::bigint IS NULL OR w.machine_id = $2)
         -- 看板不显示很久以前关闭的单
         AND (w.status NOT IN ('CLOSED', 'CANCELLED') OR w.created_at > now() - interval '7 days')
       ORDER BY w.priority DESC, w.created_at
       LIMIT $3`, [q.status ?? null, q.machineId ?? null, q.limit ?? 200]);
    return rows.map((o) => ({ ...o, actions: availableActions(o, user) }));
  }

  async get(id: number, user: CurrentUser) {
    const [order] = await this.db.rows<Order>(`${SELECT} WHERE w.id = $1`, [id]);
    if (!order) throw new NotFoundException('没有这张工单');
    const history = await this.db.rows(
      `SELECT e.action, e.from_status AS "fromStatus", e.to_status AS "toStatus", e.note, e.created_at AS "createdAt",
              COALESCE(u.display_name, '系统') AS actor
       FROM work_order_events e LEFT JOIN users u ON u.id = e.actor_id
       WHERE e.work_order_id = $1 ORDER BY e.id`, [id]);
    return { ...order, actions: availableActions(order, user), causes: CAUSES, history };
  }

  async create(dto: CreateOrderDto, user: CurrentUser) {
    const id = await this.db.transaction(async (tx) => {
      const machine = await tx.query('SELECT id FROM machines WHERE id = $1', [dto.machineId]);
      if (machine.rowCount === 0) throw new NotFoundException('没有这台设备');
      const { rows } = await tx.query<{ id: number }>(
        `INSERT INTO work_orders (machine_id, title, description, priority, reporter_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [dto.machineId, dto.title.trim(), dto.description?.trim() ?? '', dto.priority, user.id]);
      await this.addEvent(tx, rows[0].id, user.id, 'create', null, 'OPEN');
      return rows[0].id;
    });
    ordersCreated.inc({ source: 'manual' });
    this.events.publish('orders.changed', { id });             // 事务提交之后再通知，否则别人可能查不到
    return this.get(id, user);
  }

  /** 对工单做一个动作。用乐观锁处理「两个人同时操作」。 */
  async act(id: number, dto: ActionDto, user: CurrentUser) {
    const note = dto.note?.trim() ?? '';
    await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ status: Status; assignee_id: number | null; version: number }>(
        'SELECT status, assignee_id, version FROM work_orders WHERE id = $1', [id]);
      const order = rows[0];
      if (!order) throw new NotFoundException('没有这张工单');

      const rule = RULES[dto.action];
      if (!rule.roles.includes(user.role)) throw new ForbiddenException('你的角色不能做这个操作');
      // 先看版本号：别人改过了，就提示刷新，而不是报一个看不懂的状态错误
      if (order.version !== dto.version) throw new ConflictException('工单刚刚被别人更新了，请刷新后再试');
      const reason = whyNot(dto.action, { status: order.status, assigneeId: order.assignee_id }, user, note, dto.cause);
      if (reason) throw new UnprocessableEntityException(reason);

      const timeColumn = TIME_COLUMN[rule.to];
      const updated = await tx.query(
        `UPDATE work_orders
         SET status = $1, version = version + 1,
             assignee_id = CASE WHEN $4 = 'claim' THEN $5::bigint ELSE assignee_id END,
             root_cause  = CASE WHEN $4 = 'resolve' THEN $6 ELSE root_cause END
             ${timeColumn ? `, ${timeColumn} = COALESCE(${timeColumn}, now())` : ''}
         WHERE id = $2 AND version = $3`,                      // 关键：版本号没变才更新
        [rule.to, id, dto.version, dto.action, user.id, dto.cause ?? null]);
      // 影响 0 行，说明从查询到更新的这一瞬间，别人先改了
      if (updated.rowCount === 0) throw new ConflictException('工单刚刚被别人更新了，请刷新后再试');

      if (dto.action === 'reopen') await tx.query('UPDATE work_orders SET resolved_at = NULL WHERE id = $1', [id]);
      await this.addEvent(tx, id, user.id, dto.action, order.status, rule.to, [dto.cause, note].filter(Boolean).join('：'));
    });
    this.events.publish('orders.changed', { id });
    return this.get(id, user);
  }

  async addEvent(tx: Sql, orderId: number, actorId: number | null, action: string, from: Status | null, to: Status, note = '') {
    await tx.query(
      `INSERT INTO work_order_events (work_order_id, actor_id, action, from_status, to_status, note)
       VALUES ($1, $2, $3, $4, $5, $6)`, [orderId, actorId, action, from, to, note]);
  }
}
