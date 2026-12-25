import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../api';
import { StackLight } from '../components/StackLight';

const DEMO = [['operator', '李操作', '操作员：报修，确认修好'], ['technician', '王维修', '维修工：接单，维修'],
  ['technician2', '陈维修', '维修工：和王维修抢单'], ['manager', '张主管', '主管：看指标，取消工单']] as const;

export function LoginPage() {
  const client = useQueryClient();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const login = useMutation({
    mutationFn: (v: { username: string; password: string }) => api.login(v.username, v.password),
    onSuccess: (user) => client.setQueryData(['me'], user),
  });
  const submit = (e: FormEvent) => { e.preventDefault(); login.mutate({ username, password }); };

  return (
    <div className="login">
      <div className="login-lights" aria-hidden="true">
        {(['running', 'running', 'warning', 'running', 'down'] as const).map((status, i) => (
          <StackLight key={i} machine={{ status, online: true }} size={112} />
        ))}
      </div>
      <form onSubmit={submit}>
        <h1>工厂报修</h1>
        <label>用户名<input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required /></label>
        <label>密码<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></label>
        {login.error && <p className="error" role="alert">{login.error.message}</p>}
        <button className="primary" disabled={login.isPending}>登录</button>
      </form>
      <section aria-label="演示账号">
        <h2>用演示账号登录</h2>
        <ul>
          {DEMO.map(([name, display, what]) => (
            <li key={name}>
              <button onClick={() => login.mutate({ username: name, password: 'demo1234' })}><b>{display}</b><span>{what}</span></button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
