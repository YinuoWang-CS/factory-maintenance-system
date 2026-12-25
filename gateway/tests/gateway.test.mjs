// 黑盒测试：启动真的网关，一边假装是设备（TCP），一边假装是服务器（HTTP），检查中间的行为对不对。
//   dotnet build -c Release && node --test tests/
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, afterEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const DLL = path.resolve(process.env.GATEWAY_DLL ?? 'bin/Release/net10.0/Gateway.dll');
const reading = (n, extra = {}) => JSON.stringify({
  type: 'reading', machine: 'CNC-01', ts: '2026-01-01T00:00:00.000Z', temperature: n, vibration: 1.5, parts: 1, defects: 0, ...extra });
const alarm = JSON.stringify({
  type: 'alarm', eventId: 'a1', machine: 'CNC-01', code: 'TEMP_HIGH', level: 'warning', message: '温度过高', value: 85.5, occurredAt: '2026-01-01T00:00:00.000Z' });

const cleanup = [];
afterEach(async () => { for (const f of cleanup.splice(0).reverse()) await f(); });
after(() => setImmediate(() => process.exit()));

/** 假服务器。reply 决定第几次请求返回什么状态码。 */
async function fakeServer(reply = () => 202, port = 0) {
  const batches = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const status = reply(batches.length);
      batches.push({ status, key: req.headers['x-api-key'], ...JSON.parse(body) });
      res.writeHead(status).end('{}');
    });
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const close = () => new Promise((r) => { server.closeAllConnections(); server.close(r); });
  cleanup.push(close);
  return { batches, close, port: server.address().port, accepted: () => batches.filter((b) => b.status === 202) };
}

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function startGateway(serverPort, spool = mkdtempSync(path.join(tmpdir(), 'spool-'))) {
  const [tcp, web] = [await freePort(), await freePort()];
  const child = spawn('dotnet', [DLL], {
    env: { ...process.env, ASPNETCORE_URLS: `http://127.0.0.1:${web}`, Gateway__TcpPort: tcp, Gateway__ServerUrl: `http://127.0.0.1:${serverPort}`,
      Gateway__SpoolFolder: spool, Gateway__BatchMilliseconds: 200, Gateway__MaxRetrySeconds: 1 },
    stdio: 'ignore',
  });
  const exited = new Promise((r) => child.on('exit', r));
  const kill = async (signal = 'SIGKILL') => { child.kill(signal); await exited; };
  cleanup.push(() => kill());
  await until(() => fetch(`http://127.0.0.1:${web}/health`).then((r) => r.ok, () => false));
  const metrics = async () => (await fetch(`http://127.0.0.1:${web}/metrics`)).text();
  return { tcp, spool, kill, metrics, files: () => readdirSync(spool).filter((f) => f.endsWith('.json')) };
}

const connect = (port) => new Promise((resolve) => { const s = net.connect(port, '127.0.0.1', () => resolve(s)); s.on('error', () => {}); });

async function until(check, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return;
  assert.fail(`等了 ${ms} 毫秒还没有满足条件：${check}`);
}
const temperatures = (batches) => batches.flatMap((b) => b.readings.map((r) => r.temperature));

test('粘包和拆包：一次发好几行，或者半行半行地发，都能正确拆开', async () => {
  const server = await fakeServer();
  const gateway = await startGateway(server.port);
  const socket = await connect(gateway.tcp);
  const bytes = Buffer.from([1, 2, 3, 4, 5].map((n) => reading(n)).join('\n') + '\n' + alarm + '\n');
  for (let i = 0; i < bytes.length; i += 37) { socket.write(bytes.subarray(i, i + 37)); await sleep(3); }      // 会切断中文字符
  await until(() => server.batches.some((b) => b.alarms.length === 1));
  assert.deepEqual(temperatures(server.batches), [1, 2, 3, 4, 5]);
  assert.equal(server.batches.flatMap((b) => b.alarms)[0].message, '温度过高');
  assert.equal(server.batches[0].key, 'dev-gateway-key');
});

test('坏数据只跳过那一行，后面的照常处理', async () => {
  const server = await fakeServer();
  const gateway = await startGateway(server.port);
  const socket = await connect(gateway.tcp);
  socket.write(['不是 JSON', '{}', '{"type":"未知"}', '{"type":"reading","machine":"CNC-01"}', '[1,2]', '', reading(9)].join('\n') + '\n');
  await until(() => temperatures(server.batches).includes(9));
  assert.match(await gateway.metrics(), /messages_invalid_total 6\n/);
  assert.match(await gateway.metrics(), /messages_received_total 1\n/);
});

test('一直不换行的连接会被断开，不会撑爆内存', async () => {
  const gateway = await startGateway((await fakeServer()).port);
  const socket = await connect(gateway.tcp);
  const closed = new Promise((r) => socket.on('close', r));
  socket.write('x'.repeat(10_000));
  await closed;
});

test('服务器出错两次，第三次成功：三次用同一个批次编号，顺序不乱', async () => {
  const server = await fakeServer((n) => (n < 2 ? 503 : 202));
  const gateway = await startGateway(server.port);
  const socket = await connect(gateway.tcp);
  socket.write(reading(1) + '\n');
  await sleep(400);
  socket.write(reading(2) + '\n');                               // 重试期间，又来了新数据
  await until(() => server.accepted().length === 2);
  assert.equal(new Set(server.batches.slice(0, 3).map((b) => b.batchId)).size, 1);
  assert.deepEqual(temperatures(server.accepted()), [1, 2]);
  await until(() => gateway.files().length === 0);
});

test('网关断电重启后，没发出去的数据还在', async () => {
  const port = await freePort();                                 // 服务器还没启动
  const first = await startGateway(port);
  const socket = await connect(first.tcp);
  socket.write(reading(7) + '\n');
  await until(() => first.files().length === 1);
  await first.kill('SIGKILL');                                   // SIGKILL：程序没有机会做任何收尾工作，相当于断电
  writeFileSync(path.join(first.spool, 'half.json.tmp'), '{"batchId":"写到一半');

  const server = await fakeServer(() => 202, port);
  await startGateway(port, first.spool);
  await until(() => server.accepted().length === 1);
  assert.deepEqual(temperatures(server.accepted()), [7]);
});

test('正常停止时，会先把手里的数据存好', async () => {
  const gateway = await startGateway(await freePort());
  const socket = await connect(gateway.tcp);
  socket.write(reading(8) + '\n');
  await until(async () => /received_total 1\n/.test(await gateway.metrics()));
  await gateway.kill('SIGTERM');
  assert.equal(gateway.files().length, 1);
});

test('服务器说内容有错（400），移到 rejected，不挡住后面的数据', async () => {
  const server = await fakeServer((n) => (n === 0 ? 400 : 202));
  const gateway = await startGateway(server.port);
  const socket = await connect(gateway.tcp);
  socket.write(reading(1) + '\n');
  await until(() => server.batches.length === 1);
  socket.write(reading(2) + '\n');
  await until(() => server.accepted().length === 1);
  assert.equal(readdirSync(path.join(gateway.spool, 'rejected')).length, 1);
});
