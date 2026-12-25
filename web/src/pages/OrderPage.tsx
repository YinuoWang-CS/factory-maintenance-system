import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api } from '../api';
import { ActionBar } from '../components/ActionBar';
import { duration, HISTORY, PRIORITY, STATUS, time } from '../labels';

export function OrderPage() {
  const id = Number(useParams().id);
  const { data: order, error } = useQuery({ queryKey: ['order', id], queryFn: () => api.order(id) });
  if (error) return <p className="hint">{error.message}。<Link to="/">回到现场</Link></p>;
  if (!order) return <p className="hint">正在加载</p>;
  const end = order.resolvedAt ? new Date(order.resolvedAt).getTime() : Date.now();

  return (
    <article className="order">
      <Link to="/" className="back">回到现场</Link>
      <header>
        <h1>{order.title}</h1>
        <p className="status" data-status={order.status}>{STATUS[order.status]}</p>
      </header>
      <ActionBar order={order} />
      <dl>
        <div><dt>设备</dt><dd><Link to={`/machines/${order.machineId}`}>{order.machineCode} {order.machineName}</Link></dd></div>
        <div><dt>编号</dt><dd>{order.code}</dd></div>
        <div><dt>优先级</dt><dd>{PRIORITY[order.priority]}</dd></div>
        <div><dt>来源</dt><dd>{order.source === 'alarm' ? `设备报警，共 ${order.alarmCount} 次` : `${order.reporterName} 报修`}</dd></div>
        <div><dt>维修工</dt><dd>{order.assigneeName ?? '还没有人接单'}</dd></div>
        <div><dt>{order.resolvedAt ? '修好用时' : '已经过去'}</dt><dd>{duration((end - new Date(order.createdAt).getTime()) / 1000)}</dd></div>
        {order.rootCause && <div><dt>故障原因</dt><dd>{order.rootCause}</dd></div>}
        {order.description && <div className="wide"><dt>说明</dt><dd>{order.description}</dd></div>}
      </dl>
      <h2>处理记录</h2>
      <ol className="history">
        {order.history.map((h, i) => (
          <li key={i}><time>{time(h.createdAt)}</time><span><b>{h.actor}</b> {HISTORY[h.action]}{h.note && <q>{h.note}</q>}</span></li>
        ))}
      </ol>
    </article>
  );
}
