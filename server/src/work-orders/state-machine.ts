import type { CurrentUser, Role } from '../auth/user.js';

// 工单状态机：把「什么状态下、谁、能做什么」写成一张表，而不是散落在各处的 if
export const STATUSES = ['OPEN', 'CLAIMED', 'IN_PROGRESS', 'WAITING_PARTS', 'RESOLVED', 'CLOSED', 'CANCELLED'] as const;
export type Status = (typeof STATUSES)[number];

// 顺序就是按钮的顺序，最常用的放前面
export const ACTIONS = ['claim', 'start', 'resolve', 'wait', 'resume', 'close', 'reopen', 'cancel'] as const;
export type Action = (typeof ACTIONS)[number];

// 故障原因用固定选项。如果让人随便填，「轴承坏了」「轴承磨损」会变成两种原因，没办法统计
export const CAUSES = ['轴承磨损', '螺丝松动', '润滑不足', '冷却液不足', '风扇堵塞', '传感器故障', '电气故障', '其他'] as const;
export type Cause = (typeof CAUSES)[number];

interface Rule {
  from: Status[];                                             // 从哪些状态可以做
  to: Status;                                                 // 做完变成什么状态
  roles: Role[];                                              // 谁能做
  assigneeOnly?: boolean;                                     // 只有接单的维修工本人能做
  note?: string;                                              // 必须填写说明时，提示文字
  cause?: boolean;                                            // 必须选故障原因
}

export const RULES: Record<Action, Rule> = {
  claim:   { from: ['OPEN'],                to: 'CLAIMED',       roles: ['technician'] },
  start:   { from: ['CLAIMED'],             to: 'IN_PROGRESS',   roles: ['technician'], assigneeOnly: true },
  wait:    { from: ['IN_PROGRESS'],         to: 'WAITING_PARTS', roles: ['technician'], assigneeOnly: true, note: '请填写缺什么配件' },
  resume:  { from: ['WAITING_PARTS'],       to: 'IN_PROGRESS',   roles: ['technician'], assigneeOnly: true },
  resolve: { from: ['IN_PROGRESS'],         to: 'RESOLVED',      roles: ['technician'], assigneeOnly: true, cause: true },
  reopen:  { from: ['RESOLVED'],            to: 'IN_PROGRESS',   roles: ['operator', 'manager'], note: '请填写为什么退回' },
  close:   { from: ['RESOLVED'],            to: 'CLOSED',        roles: ['operator', 'manager'] },
  cancel:  { from: ['OPEN', 'CLAIMED'],     to: 'CANCELLED',     roles: ['manager'], note: '请填写取消原因' },
};

export interface OrderState {
  status: Status;
  assigneeId: number | null;
}

/** 能不能做。返回 null 表示可以，否则返回原因。 */
export function whyNot(action: Action, order: OrderState, user: Pick<CurrentUser, 'id' | 'role'>, note = '', cause?: Cause): string | null {
  const rule = RULES[action];
  if (!rule.roles.includes(user.role)) return '你的角色不能做这个操作';
  if (!rule.from.includes(order.status)) return `当前状态（${order.status}）不能做这个操作`;
  if (rule.assigneeOnly && order.assigneeId !== user.id) return '只有接单的人能操作';
  if (rule.note && !note.trim()) return rule.note;
  if (rule.cause && !cause) return '请选择故障原因';
  if (cause === '其他' && !note.trim()) return '选「其他」时，请说明具体原因';
  return null;
}

/** 当前用户现在能点哪些按钮。前端直接用这个结果，规则只写一份，不会前后端不一致。 */
export function availableActions(order: OrderState, user: Pick<CurrentUser, 'id' | 'role'>): Action[] {
  return ACTIONS.filter((a) => whyNot(a, order, user, '占位', '其他') === null);
}
