import type { Action, Role, Status } from './api';

// 界面上的文字都放在一起，用词才能前后一致
export const ROLE: Record<Role, string> = { operator: '操作员', technician: '维修工', manager: '主管' };
export const STATUS: Record<Status, string> = {
  OPEN: '待接单', CLAIMED: '已接单', IN_PROGRESS: '维修中', WAITING_PARTS: '等配件', RESOLVED: '待确认', CLOSED: '已关闭', CANCELLED: '已取消',
};
export const PRIORITY: Record<number, string> = { 1: '低', 2: '中', 3: '高', 4: '紧急' };
export const MACHINE = { running: '运行中', warning: '有故障', down: '已停机', offline: '失联' };

// ask：点这个按钮时，需要先填写什么
export const ACTION: Record<Action, { label: string; ask?: string }> = {
  claim: { label: '接单' }, start: { label: '开始维修' }, wait: { label: '等配件', ask: '缺什么配件？' }, resume: { label: '继续维修' },
  resolve: { label: '修好了', ask: '补充说明（选「其他」时必填）' }, reopen: { label: '没修好，退回', ask: '哪里还有问题？' },
  close: { label: '确认修好' }, cancel: { label: '取消工单', ask: '为什么取消？' },
};
export const HISTORY: Record<string, string> = {
  create: '报修', claim: '接单', start: '开始维修', wait: '等配件', resume: '继续维修', resolve: '修好了', reopen: '退回重修', close: '确认修好', cancel: '取消工单',
};

/** 45 秒 → 刚刚；125 秒 → 2 分钟；7500 秒 → 2 小时 5 分钟 */
export function duration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} 小时 ${minutes % 60} 分钟` : `${hours} 小时`;
  return `${Math.floor(hours / 24)} 天`;
}

export const time = (iso: string) =>
  new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
