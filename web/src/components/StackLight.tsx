import type { Machine } from '../api';
import { MACHINE } from '../labels';

/** 三色灯：和车间设备上的灯一样，红 = 停机，黄 = 有故障，绿 = 正常，全灭 = 失联。 */
export function StackLight({ machine, size = 56 }: { machine: Pick<Machine, 'status' | 'online'>; size?: number }) {
  const state = machine.online ? machine.status : 'offline';
  const lamp = (y: number, on: string) => (
    <rect x="9" y={y} width="22" height="15" className={`lamp ${on}${state === on ? ' lit' : ''}`} />
  );
  return (
    <svg className="stack-light" viewBox="0 0 40 64" height={size} role="img" aria-label={MACHINE[state]}>
      <rect x="13" y="1" width="14" height="4" rx="2" className="metal" />
      {lamp(6, 'down')}{lamp(22, 'warning')}{lamp(38, 'running')}
      <rect x="17" y="53" width="6" height="6" className="metal" /><rect x="8" y="59" width="24" height="4" className="metal" />
    </svg>
  );
}
