import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { api, type Machine, type Order, type Status, type User } from '../api';
import { OrderCard } from '../components/OrderCard';
import { ReportForm } from '../components/ReportForm';
import { StackLight } from '../components/StackLight';
import { MACHINE } from '../labels';

const COLUMNS: { title: string; statuses: Status[]; empty: string }[] = [
  { title: '待接单', statuses: ['OPEN'], empty: '没有等待接单的工单' },
  { title: '处理中', statuses: ['CLAIMED', 'IN_PROGRESS'], empty: '没有正在处理的工单' },
  { title: '等配件', statuses: ['WAITING_PARTS'], empty: '没有等配件的工单' },
  { title: '待确认', statuses: ['RESOLVED'], empty: '没有等待确认的工单' },
];

/** 现场：上面是设备，下面是工单看板。 */
export function FloorPage() {
  const user = useOutletContext<User>();
  const machines = useQuery({ queryKey: ['machines'], queryFn: api.machines, refetchInterval: 15_000 });       // 定时刷新，才能发现失联
  const orders = useQuery({ queryKey: ['orders'], queryFn: api.orders });
  const [reporting, setReporting] = useState(false);
  const [column, setColumn] = useState(0);                    // 手机上一次只显示一列
  const [now, setNow] = useState(Date.now);
  useEffect(() => {                                           // 每 30 秒更新一次「已过几分钟」
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  if (machines.error || orders.error) return <p className="hint">{(machines.error ?? orders.error)!.message}</p>;
  if (!machines.data || !orders.data) return <p className="hint">正在加载</p>;

  const lines = Map.groupBy(machines.data, (m) => m.line);
  const inColumn = (statuses: Status[]): Order[] => orders.data.filter((o) => statuses.includes(o.status));

  return (
    <>
      <section className="floor" aria-label="设备">
        {[...lines].map(([line, list]) => (
          <div className="line" key={line}>
            <h2>{line}</h2>
            {list.map((m) => <Station key={m.id} machine={m} />)}
          </div>
        ))}
      </section>

      <div className="board-head">
        <h1>工单</h1>
        {user.role !== 'technician' && <button className="primary" onClick={() => setReporting(true)}>报修</button>}
      </div>
      <div className="tabs" role="tablist" aria-label="工单状态">
        {COLUMNS.map((c, i) => (
          <button key={c.title} role="tab" aria-selected={column === i} onClick={() => setColumn(i)}>
            {c.title} {inColumn(c.statuses).length}
          </button>
        ))}
      </div>
      <section className="board">
        {COLUMNS.map((c, i) => {
          const list = inColumn(c.statuses);
          return (
            <div key={c.title} className={`column${column === i ? ' current' : ''}`} data-testid={`column-${c.title}`}>
              <h2>{c.title}<span>{list.length}</span></h2>
              {list.length === 0 && <p className="hint">{c.empty}</p>}
              {list.map((o) => <OrderCard key={o.id} order={o} now={now} />)}
            </div>
          );
        })}
      </section>
      {reporting && <ReportForm machines={machines.data} onClose={() => setReporting(false)} />}
    </>
  );
}

function Station({ machine: m }: { machine: Machine }) {
  return (
    <Link to={`/machines/${m.id}`} className="station" data-testid={`machine-${m.code}`}>
      <StackLight machine={m} size={72} />
      <span>
        <b className="plate">{m.code}</b>
        <span className="station-name">{m.name}</span>
        {m.online
          ? <span className="readings"><span>{m.temperature?.toFixed(1)} ℃</span><span>{m.vibration?.toFixed(1)} mm/s</span></span>
          : <span className="readings">{MACHINE.offline}</span>}
      </span>
    </Link>
  );
}
