import { Controller, Get, Header, Logger, Module } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { collectDefaultMetrics, Counter, Gauge, Histogram, register } from '@prometheus-io/client';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { Public } from '../auth/user.js';

collectDefaultMetrics();                                      // CPU、内存、事件循环延迟等

export const httpDuration = new Histogram({
  name: 'http_request_duration_seconds', help: '每个接口花了多少秒',
  labelNames: ['method', 'route', 'status'], buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
});
export const ordersCreated = new Counter({ name: 'work_orders_created_total', help: '新工单数量', labelNames: ['source'] });
export const alarmsReceived = new Counter({ name: 'alarms_received_total', help: '收到的报警数量', labelNames: ['code'] });
export const telemetryReceived = new Counter({ name: 'telemetry_received_total', help: '收到的传感器读数数量' });
export const wsClients = new Gauge({ name: 'ws_clients', help: '当前打开的实时连接数' });

const log = new Logger('HTTP');

/** 每个请求都经过这里：记录耗时，写一行日志。requestId 用来把同一个请求的日志串起来。 */
export function observe(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();
  const requestId = (req.headers['x-request-id'] as string) || randomUUID();
  res.setHeader('x-request-id', requestId);
  res.on('finish', () => {
    const seconds = Number(process.hrtime.bigint() - start) / 1e9;
    // 用路由模板（/work-orders/:id），不用真实网址（/work-orders/123），否则每张工单都会变成一条新曲线，撑爆 Prometheus
    const route = req.route?.path ?? 'unmatched';
    httpDuration.observe({ method: req.method, route, status: res.statusCode }, seconds);
    if (route !== '/metrics' && !req.path.startsWith('/health')) {
      log.log({ requestId, method: req.method, path: req.path, status: res.statusCode, ms: Math.round(seconds * 1000) });
    }
  });
  next();
}

@ApiExcludeController()
@Controller()
class MetricsController {
  @Public()
  @Get('metrics')
  @Header('content-type', register.contentType)
  metrics(): Promise<string> {
    return register.metrics();                                // Prometheus 每隔几秒来读一次
  }
}

@Module({ controllers: [MetricsController] })
export class MetricsModule {}
