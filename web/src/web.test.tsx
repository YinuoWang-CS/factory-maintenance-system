import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Machine, OrderDetail } from './api';
import { ActionBar } from './components/ActionBar';
import { duration } from './labels';
import { applyTelemetry } from './live';
import { pareto } from './pages/KpiPage';

afterEach(() => vi.unstubAllGlobals());

const order = (over: Partial<OrderDetail>): OrderDetail => ({
  id: 5, code: 'WO-00005', title: '异响', description: '', priority: 2, status: 'IN_PROGRESS', source: 'manual', alarmCount: 0,
  rootCause: null, version: 3, machineId: 1, machineCode: 'CNC-01', machineName: '数控机床 1 号', assigneeName: null, reporterName: null,
  createdAt: '2026-01-01T00:00:00Z', resolvedAt: null, actions: [], causes: ['轴承磨损', '其他'], history: [], ...over,
});

/** 假的后端：记下收到的请求，返回指定的结果。 */
function fakeFetch(status: number, body: object) {
  const fetch = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fetch);
  return () => JSON.parse((fetch.mock.calls as unknown as [string, RequestInit][])[0]![1].body as string);
}
const show = (o: OrderDetail) => render(<QueryClientProvider client={new QueryClient()}><ActionBar order={o} /></QueryClientProvider>);

describe('操作按钮', () => {
  it('后端说能做什么，就显示什么按钮', () => {
    show(order({ actions: ['resolve', 'wait'] }));
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['修好了', '等配件']);
  });

  it('不需要说明的操作，点一下就提交，并带上版本号', async () => {
    const sent = fakeFetch(200, order({ status: 'CLAIMED' }));
    show(order({ status: 'OPEN', actions: ['claim'] }));
    await userEvent.click(screen.getByRole('button', { name: '接单' }));
    expect(sent()).toEqual({ action: 'claim', version: 3 });
  });

  it('修好了：要先选原因；选「其他」时，还要写说明', async () => {
    const sent = fakeFetch(200, order({ status: 'RESOLVED' }));
    show(order({ actions: ['resolve', 'wait'] }));
    await userEvent.click(screen.getByRole('button', { name: '修好了' }));
    const submit = screen.getByRole('button', { name: '修好了' });
    expect(submit).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('故障原因'), '其他');
    expect(submit).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/补充说明/), '电线老化');
    await userEvent.click(submit);
    expect(sent()).toMatchObject({ action: 'resolve', cause: '其他', note: '电线老化' });
  });

  it('别人先改了（409），显示后端的提示', async () => {
    fakeFetch(409, { message: '工单刚刚被别人更新了，请刷新后再试' });
    show(order({ status: 'OPEN', actions: ['claim'] }));
    await userEvent.click(screen.getByRole('button', { name: '接单' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('刚刚被别人更新了');
  });
});

it.each([[0, '刚刚'], [59, '刚刚'], [60, '1 分钟'], [3599, '59 分钟'], [3600, '1 小时'], [7500, '2 小时 5 分钟'], [90000, '1 天']])(
  '%i 秒显示成「%s」', (seconds, text) => expect(duration(seconds)).toBe(text));

it('实时读数只更新对应的设备', () => {
  const client = new QueryClient();
  const machines = [{ code: 'A', online: false, temperature: null }, { code: 'B', online: true, temperature: 50 }] as Machine[];
  client.setQueryData(['machines'], machines);
  applyTelemetry(client, [{ machine: 'A', temperature: 60, vibration: 1 }]);
  expect(client.getQueryData(['machines'])).toEqual([{ code: 'A', online: true, temperature: 60, vibration: 1 }, machines[1]]);
});

it('帕累托：累计百分比从大到小加到 100%', () => {
  expect(pareto([{ cause: 'a', hours: 6 }, { cause: 'b', hours: 3 }, { cause: 'c', hours: 1 }]).map((c) => c.label))
    .toEqual(['6 小时，累计 60%', '3 小时，累计 90%', '1 小时，累计 100%']);
  expect(pareto([])).toEqual([]);
});
