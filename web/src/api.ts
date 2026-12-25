// 所有和后端说话的代码都在这里。页面只管显示，不直接写 fetch
export type Role = 'operator' | 'technician' | 'manager';
export type Status = 'OPEN' | 'CLAIMED' | 'IN_PROGRESS' | 'WAITING_PARTS' | 'RESOLVED' | 'CLOSED' | 'CANCELLED';
export type Action = 'claim' | 'start' | 'wait' | 'resume' | 'resolve' | 'reopen' | 'close' | 'cancel';

export interface User { id: number; username: string; displayName: string; role: Role }

export interface Machine {
  id: number; code: string; name: string; line: string; status: 'running' | 'warning' | 'down';
  online: boolean; temperature: number | null; vibration: number | null; openOrders: number;
}

export interface Order {
  id: number; code: string; title: string; description: string; priority: number; status: Status; source: 'manual' | 'alarm';
  alarmCount: number; rootCause: string | null; version: number; machineId: number; machineCode: string; machineName: string;
  assigneeName: string | null; reporterName: string | null; createdAt: string; resolvedAt: string | null;
  actions: Action[];                                          // 当前用户现在能做什么。由后端决定，前端照着显示按钮
}

export interface OrderDetail extends Order {
  causes: string[];                                           // 故障原因的选项
  history: { action: string; note: string; actor: string; createdAt: string }[];
}

export interface Telemetry { ts: string; temperature: number; vibration: number }
export interface AlarmRow { id: number; code: string; level: 'warning' | 'critical'; message: string; value: number; occurredAt: string; workOrderId: number | null }

export interface Kpi {
  days: number; orders: number; responseMinutes: number | null; reopened: number;
  machines: {
    code: string; name: string; failures: number; downHours: number; mtbfHours: number | null; mttrMinutes: number | null;
    availability: number; performance: number; quality: number; oee: number;
  }[];
  causes: { cause: string; count: number; hours: number }[];
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, body
      ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      : undefined);
  } catch {
    throw new ApiError(0, '连不上服务器，请检查网络');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = Array.isArray(data?.message) ? data.message.join('；') : data?.message;       // 字段检查会一次返回多条
    throw new ApiError(res.status, message ?? `服务器出错了（${res.status}）`);
  }
  return data as T;
}

export const api = {
  me: () => call<User>('/auth/me'),
  login: (username: string, password: string) => call<User>('/auth/login', { username, password }),
  logout: () => call<void>('/auth/logout', {}),
  machines: () => call<Machine[]>('/machines'),
  telemetry: (id: number) => call<Telemetry[]>(`/machines/${id}/telemetry`),
  alarms: (id: number) => call<AlarmRow[]>(`/machines/${id}/alarms`),
  orders: () => call<Order[]>('/work-orders'),
  order: (id: number) => call<OrderDetail>(`/work-orders/${id}`),
  createOrder: (o: { machineId: number; title: string; description: string; priority: number }) => call<OrderDetail>('/work-orders', o),
  act: (order: Order, action: Action, extra: { note?: string; cause?: string } = {}) =>
    call<OrderDetail>(`/work-orders/${order.id}/actions`, { action, version: order.version, ...extra }),
  kpi: (days: number) => call<Kpi>(`/kpi?days=${days}`),
};
