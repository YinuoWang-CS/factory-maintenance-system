import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, type Telemetry } from '../api';
import { StackLight } from '../components/StackLight';
import { MACHINE, time } from '../labels';

export default function MachinePage() {
  const id = Number(useParams().id);
  const machines = useQuery({ queryKey: ['machines'], queryFn: api.machines });
  const telemetry = useQuery({ queryKey: ['telemetry', id], queryFn: () => api.telemetry(id), refetchInterval: 5000 });
  const alarms = useQuery({ queryKey: ['alarms', id], queryFn: () => api.alarms(id), refetchInterval: 5000 });
  const machine = machines.data?.find((m) => m.id === id);
  if (!machine) return <p className="hint">{machines.isPending ? '正在加载' : '没有这台设备'}</p>;

  return (
    <article className="machine">
      <Link to="/" className="back">回到现场</Link>
      <header>
        <StackLight machine={machine} size={96} />
        <div>
          <h1><span className="plate">{machine.code}</span> {machine.name}</h1>
          <p>{machine.line}，{machine.online ? MACHINE[machine.status] : MACHINE.offline}，没修好的工单 {machine.openOrders} 张</p>
        </div>
      </header>
      {telemetry.data?.length === 0 && <p className="hint">最近 15 分钟没有数据。请检查设备端程序和网关是否在运行。</p>}
      {telemetry.data && telemetry.data.length > 0 && (
        <div className="charts">
          {/* 单位不同的两个数，分成两张图。画在一张图里用左右两个刻度，容易看错 */}
          <Chart title="温度（℃）" field="temperature" data={telemetry.data} warning={80} critical={92} ticks={[40, 60, 80, 100]} />
          <Chart title="振动（mm/s）" field="vibration" data={telemetry.data} warning={4.5} critical={7.1} ticks={[0, 3, 6, 9]} />
        </div>
      )}
      <h2>最近的报警</h2>
      {alarms.data?.length === 0 && <p className="hint">没有报警</p>}
      {alarms.data && alarms.data.length > 0 && (
        <table>
          <thead><tr><th>时间</th><th>内容</th><th>级别</th><th>数值</th><th>工单</th></tr></thead>
          <tbody>
            {alarms.data.map((a) => (
              <tr key={a.id}>
                <td>{time(a.occurredAt)}</td><td>{a.message}</td><td>{a.level === 'critical' ? '严重' : '警告'}</td>
                <td>{a.value.toFixed(1)}</td><td>{a.workOrderId && <Link to={`/orders/${a.workOrderId}`}>查看</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </article>
  );
}

const clock = (ts: string) => new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Chart({ title, field, data, warning, critical, ticks }: {
  title: string; field: 'temperature' | 'vibration'; data: Telemetry[]; warning: number; critical: number; ticks: number[];
}) {
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 8, right: 56, bottom: 0, left: -16 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <XAxis dataKey="ts" tickFormatter={clock} minTickGap={48} tickLine={false} />
          <YAxis domain={[ticks[0]!, (max: number) => Math.max(max, critical * 1.2)]} ticks={ticks} tickLine={false} axisLine={false} />
          <Tooltip labelFormatter={(ts) => clock(String(ts))} formatter={(v) => [v, title]} />
          <ReferenceLine y={warning} stroke="var(--amber)" strokeDasharray="5 4" label={{ value: `警告 ${warning}`, position: 'right', fontSize: 12 }} />
          <ReferenceLine y={critical} stroke="var(--red)" strokeDasharray="5 4" label={{ value: `严重 ${critical}`, position: 'right', fontSize: 12 }} />
          <Line dataKey={field} stroke="var(--blue)" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </figure>
  );
}
