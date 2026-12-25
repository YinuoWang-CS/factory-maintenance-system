import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { type Action, api, ApiError, type OrderDetail } from '../api';
import { ACTION } from '../labels';

/** 工单的操作按钮。能做什么由后端返回的 order.actions 决定，前端不重复写规则。 */
export function ActionBar({ order }: { order: OrderDetail }) {
  const client = useQueryClient();
  const [asking, setAsking] = useState<Action | null>(null);
  const [note, setNote] = useState('');
  const [cause, setCause] = useState('');

  const act = useMutation({
    mutationFn: (v: { action: Action; note?: string; cause?: string }) => api.act(order, v.action, { note: v.note, cause: v.cause }),
    onSuccess: (updated) => {
      client.setQueryData(['order', order.id], updated);      // 后端已经返回最新的工单，直接用
      void client.invalidateQueries({ queryKey: ['orders'] });
      setAsking(null);
      setNote('');
    },
    onError: (error) => {
      // 409：别人先改了。自动取最新的，用户不用自己刷新
      if (error instanceof ApiError && error.status === 409) void client.invalidateQueries({ queryKey: ['order', order.id] });
    },
  });

  const needsCause = asking === 'resolve';
  const ready = needsCause ? cause !== '' && (cause !== '其他' || note.trim() !== '') : note.trim() !== '';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (asking && ready) act.mutate({ action: asking, note, cause: needsCause ? cause : undefined });
  };

  if (order.actions.length === 0 && !act.error) return null;
  return (
    <div className="actions">
      {asking ? (
        <form onSubmit={submit}>
          {needsCause && (
            <label>故障原因
              <select autoFocus value={cause} onChange={(e) => setCause(e.target.value)}>
                <option value="" disabled>请选择</option>
                {order.causes.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          )}
          <label>{ACTION[asking].ask}
            <input autoFocus={!needsCause} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="primary" disabled={!ready || act.isPending}>{ACTION[asking].label}</button>
          <button type="button" onClick={() => setAsking(null)}>返回</button>
        </form>
      ) : order.actions.map((action, i) => (
        <button key={action} className={i === 0 && action !== 'cancel' ? 'primary' : ''} disabled={act.isPending}
          onClick={() => (ACTION[action].ask ? setAsking(action) : act.mutate({ action }))}>
          {ACTION[action].label}
        </button>
      ))}
      {act.error && <p className="error" role="alert">{act.error.message}</p>}
    </div>
  );
}
