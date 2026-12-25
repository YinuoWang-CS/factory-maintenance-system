import { describe, expect, it } from 'vitest';
import { ACTIONS, availableActions, RULES, STATUSES, whyNot } from '../src/work-orders/state-machine.js';

const me = { id: 7, role: 'technician' as const };
const mine = (status: (typeof STATUSES)[number]) => ({ status, assigneeId: 7 });

describe('工单状态机（单元测试，不需要数据库）', () => {
  // 这两张表是手写的，不从 RULES 里算。否则规则改错了，测试会跟着一起错，永远发现不了
  const ALLOWED = [
    'OPEN+claim', 'OPEN+cancel', 'CLAIMED+start', 'CLAIMED+cancel', 'IN_PROGRESS+wait', 'IN_PROGRESS+resolve',
    'WAITING_PARTS+resume', 'RESOLVED+close', 'RESOLVED+reopen',
  ];
  const WHO = {
    claim: 'technician', start: 'technician', wait: 'technician', resume: 'technician', resolve: 'technician',
    close: 'operator,manager', reopen: 'operator,manager', cancel: 'manager',
  };

  it('56 种「状态 + 动作」里，只允许 9 种', () => {
    const allowed = STATUSES.flatMap((status) => ACTIONS
      .filter((action) => whyNot(action, mine(status), { id: 7, role: RULES[action].roles[0] }, '说明', '轴承磨损') === null)
      .map((action) => `${status}+${action}`));
    expect(allowed.sort()).toEqual([...ALLOWED].sort());
  });

  it('每个动作只有规定的角色能做', () => {
    const roles = ['operator', 'technician', 'manager'] as const;
    for (const action of ACTIONS) {
      const from = RULES[action].from[0];
      const can = roles.filter((role) => whyNot(action, mine(from), { id: 7, role }, '说明', '轴承磨损') === null);
      expect(can.join(','), action).toBe(WHO[action]);
    }
  });

  it('已关闭和已取消是终点，什么都不能做', () => {
    for (const role of ['operator', 'technician', 'manager'] as const) {
      expect(availableActions(mine('CLOSED'), { id: 7, role })).toEqual([]);
      expect(availableActions(mine('CANCELLED'), { id: 7, role })).toEqual([]);
    }
  });

  it('别人接的单，我不能动', () => {
    expect(whyNot('start', { status: 'CLAIMED', assigneeId: 8 }, me)).toBe('只有接单的人能操作');
    expect(availableActions({ status: 'IN_PROGRESS', assigneeId: 8 }, me)).toEqual([]);
  });

  it('等配件必须写说明，只写空格也不行', () => {
    expect(whyNot('wait', mine('IN_PROGRESS'), me, '   ')).toBe('请填写缺什么配件');
    expect(whyNot('wait', mine('IN_PROGRESS'), me, '6204 轴承')).toBeNull();
  });

  it('完工必须选故障原因。选「其他」时，还要写说明', () => {
    expect(whyNot('resolve', mine('IN_PROGRESS'), me)).toBe('请选择故障原因');
    expect(whyNot('resolve', mine('IN_PROGRESS'), me, '', '轴承磨损')).toBeNull();
    expect(whyNot('resolve', mine('IN_PROGRESS'), me, '', '其他')).toContain('具体原因');
    expect(whyNot('resolve', mine('IN_PROGRESS'), me, '电线老化', '其他')).toBeNull();
  });
});
