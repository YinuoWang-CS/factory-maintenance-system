import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';

const percent = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`);

/** 每个原因占多少，加上累计百分比。累计到 80% 就是最该先解决的几个（帕累托）。 */
export function pareto(causes: { cause: string; hours: number }[]) {
  const total = causes.reduce((sum, c) => sum + c.hours, 0);
  let running = 0;
  return causes.map((c) => {
    running += c.hours;
    return { ...c, label: `${c.hours} 小时，累计 ${total ? Math.round((running / total) * 100) : 0}%` };
  });
}

export default function KpiPage() {
  const [days, setDays] = useState(30);
  const { data: kpi, error } = useQuery({ queryKey: ['kpi', days], queryFn: () => api.kpi(days) });
  if (error) return <p className="hint">{error.message}</p>;
  if (!kpi) return <p className="hint">正在加载</p>;
  const causes = pareto(kpi.causes);

  return (
    <article className="kpi">
      <div className="board-head">
        <h1>设备指标</h1>
        <label className="inline">统计范围
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>最近 7 天</option><option value={30}>最近 30 天</option><option value={90}>最近 90 天</option>
          </select>
        </label>
      </div>
      <p className="summary">
        共 {kpi.orders} 张工单，平均 {kpi.responseMinutes ?? '—'} 分钟有人接单，{kpi.reopened} 张修好后又被退回。
      </p>

      <h2>综合效率 OEE</h2>
      <p className="hint">OEE = 可用率 × 性能 × 良品率。从低到高排列，最上面的最需要关注。</p>
      <div className="scroll">
        <table>
          <thead>
            <tr><th>设备</th><th className="wide">OEE</th><th>可用率</th><th>性能</th><th>良品率</th><th>停机次数</th><th>停机小时</th>
              <th>平均故障间隔 MTBF</th><th>平均修复时间 MTTR</th></tr>
          </thead>
          <tbody>
            {kpi.machines.map((m) => (
              <tr key={m.code}>
                <th scope="row"><span className="plate">{m.code}</span></th>
                <td><span className="meter"><span style={{ width: `${m.oee * 100}%` }} /></span>{percent(m.oee)}</td>
                <td>{percent(m.availability)}</td><td>{percent(m.performance)}</td><td>{percent(m.quality)}</td>
                <td>{m.failures}</td><td>{m.downHours}</td>
                <td>{m.mtbfHours === null ? '—' : `${m.mtbfHours} 小时`}</td><td>{m.mttrMinutes === null ? '—' : `${m.mttrMinutes} 分钟`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>哪些原因花的维修时间最多</h2>
      {causes.length === 0 ? <p className="hint">这段时间没有修好的工单</p> : (
        <ResponsiveContainer width="100%" height={causes.length * 40 + 8}>
          <BarChart data={causes} layout="vertical" margin={{ top: 0, right: 170, bottom: 0, left: 24 }}>
            <XAxis type="number" hide /><YAxis type="category" dataKey="cause" width={84} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: 'var(--wall)' }} formatter={(v) => [`${v} 小时`, '维修时间']} />
            <Bar dataKey="hours" fill="var(--blue)" barSize={22} radius={[0, 3, 3, 0]} isAnimationActive={false}>
              <LabelList dataKey="label" position="right" fill="var(--ink)" />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </article>
  );
}
