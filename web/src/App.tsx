import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes } from 'react-router';
import { api, ApiError, type User } from './api';
import { ROLE } from './labels';
import { useLive } from './live';
import { FloorPage } from './pages/FloorPage';
import { LoginPage } from './pages/LoginPage';
import { OrderPage } from './pages/OrderPage';

// 懒加载：打开这两页时才下载图表库，首页打开更快
const MachinePage = lazy(() => import('./pages/MachinePage'));
const KpiPage = lazy(() => import('./pages/KpiPage'));

function Layout({ user }: { user: User }) {
  const client = useQueryClient();
  const connected = useLive();
  const logout = async () => {
    await api.logout();
    await client.resetQueries();                              // 清掉上一个人的数据（公用电脑上很重要），再重新问一次「我是谁」
  };
  return (
    <>
      <header className="topbar">
        <NavLink to="/" className="brand">工厂报修</NavLink>
        <nav>
          <NavLink to="/" end>现场</NavLink>
          {user.role === 'manager' && <NavLink to="/kpi">指标</NavLink>}
        </nav>
        <span className="who">{user.displayName}（{ROLE[user.role]}）</span>
        <button className="plain" onClick={logout}>退出</button>
      </header>
      {!connected && <p className="offline" role="status">实时连接断开了，画面可能不是最新的。正在重新连接。</p>}
      <main>
        <Suspense fallback={<p className="hint">正在加载</p>}><Outlet context={user} /></Suspense>
      </main>
    </>
  );
}

export function App() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: Infinity });
  if (me.isPending) return <p className="hint">正在加载</p>;
  if (me.error) {
    if (me.error instanceof ApiError && me.error.status === 401) return <LoginPage />;
    return <p className="hint">{me.error.message}。<button onClick={() => me.refetch()}>再试一次</button></p>;
  }
  return (
    <Routes>
      <Route element={<Layout user={me.data} />}>
        <Route index element={<FloorPage />} />
        <Route path="orders/:id" element={<OrderPage />} />
        <Route path="machines/:id" element={<MachinePage />} />
        <Route path="kpi" element={me.data.role === 'manager' ? <KpiPage /> : <Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
