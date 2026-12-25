import { Link } from 'react-router';
import type { Order } from '../api';
import { duration, PRIORITY } from '../labels';

/** 看板上的一张工单。 */
export function OrderCard({ order, now }: { order: Order; now: number }) {
  const waited = (now - new Date(order.createdAt).getTime()) / 1000;
  return (
    <Link to={`/orders/${order.id}`} className={`ticket p${order.priority}`}>
      <span className="ticket-top">
        <b className="plate">{order.machineCode}</b>
        <span className="priority">{order.priority === 4 ? '紧急' : `优先级 ${PRIORITY[order.priority]}`}</span>
      </span>
      <span className="ticket-title">{order.title}</span>
      <span className="ticket-meta">
        <span>{order.code}</span>
        {order.alarmCount > 1 && <span>报警 {order.alarmCount} 次</span>}
        {order.assigneeName && <span>{order.assigneeName}</span>}
        <span>{waited < 60 ? '刚刚报修' : `已过 ${duration(waited)}`}</span>
      </span>
    </Link>
  );
}
