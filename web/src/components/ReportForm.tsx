import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, type Machine } from '../api';
import { PRIORITY } from '../labels';

/** 报修窗口。用浏览器自带的 dialog：按 Esc 能关闭，键盘焦点不会跑到窗口外面。 */
export function ReportForm({ machines, onClose }: { machines: Machine[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const navigate = useNavigate();
  const [machineId, setMachineId] = useState(machines[0]?.id ?? 0);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState(2);
  useEffect(() => { dialog.current?.showModal(); }, []);

  const create = useMutation({
    mutationFn: () => api.createOrder({ machineId, title, description, priority }),
    onSuccess: (order) => {
      void client.invalidateQueries({ queryKey: ['orders'] });
      void navigate(`/orders/${order.id}`);
    },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); create.mutate(); };

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="report-title">
      <form onSubmit={submit}>
        <h2 id="report-title">报修</h2>
        <label>哪台设备？
          <select value={machineId} onChange={(e) => setMachineId(Number(e.target.value))}>
            {machines.map((m) => <option key={m.id} value={m.id}>{m.code} {m.name}</option>)}
          </select>
        </label>
        <label>什么问题？
          <input value={title} onChange={(e) => setTitle(e.target.value)} minLength={2} maxLength={100} required placeholder="例如：主轴有异响" />
        </label>
        <fieldset>
          <legend>有多急？</legend>
          {[1, 2, 3, 4].map((p) => (
            <label key={p} className="choice">
              <input type="radio" name="priority" checked={priority === p} onChange={() => setPriority(p)} />{PRIORITY[p]}
            </label>
          ))}
          {priority === 4 && <p className="hint">选「紧急」会把设备标成停机</p>}
        </fieldset>
        <label>补充说明（可以不填）
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={3} />
        </label>
        {create.error && <p className="error" role="alert">{create.error.message}</p>}
        <div className="actions">
          <button className="primary" disabled={create.isPending}>提交报修</button>
          <button type="button" onClick={() => dialog.current?.close()}>返回</button>
        </div>
      </form>
    </dialog>
  );
}
