import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import type { Machine } from './api';

interface Latest { machine: string; temperature: number; vibration: number }

/** 新读数直接写进缓存，不用再请求一次后端。 */
export function applyTelemetry(client: QueryClient, latest: Latest[]): void {
  client.setQueryData<Machine[]>(['machines'], (old) => old?.map((m) => {
    const reading = latest.find((r) => r.machine === m.code);
    return reading ? { ...m, online: true, temperature: reading.temperature, vibration: reading.vibration } : m;
  }));
}

/** 实时连接。返回现在是不是连着，断开时要告诉用户，否则他会以为画面是最新的。 */
export function useLive(): boolean {
  const client = useQueryClient();
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    const socket = io({ path: '/ws' });
    socket.on('connect', () => {
      setConnected(true);
      void client.invalidateQueries();                        // 断线期间的消息收不到，所以重新连上后，全部刷新一次
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', () => setConnected(false));
    socket.on('telemetry', (latest: Latest[]) => applyTelemetry(client, latest));
    socket.on('orders.changed', ({ id }: { id: number }) => {
      // 只发编号，不发内容。每个人能看到的按钮不一样，所以让每个人自己去取
      void client.invalidateQueries({ queryKey: ['orders'] });
      void client.invalidateQueries({ queryKey: ['order', id] });
      void client.invalidateQueries({ queryKey: ['machines'] });
    });
    return () => { socket.close(); };                         // 离开页面时关闭，不然连接会越来越多
  }, [client]);
  return connected;
}
