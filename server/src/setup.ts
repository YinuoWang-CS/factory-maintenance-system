import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { observe } from './metrics/metrics.js';

/** 正式运行和测试共用同一套设置，保证测到的就是上线的。 */
export function setup(app: NestExpressApplication): void {
  app.use(observe);
  app.useBodyParser('json', { limit: '1mb' });                // 默认只有 100 KB，网关一批 1000 条数据会被拒绝（413）
  app.use(cookieParser());
  if (config.trustProxy) app.set('trust proxy', 1);           // 不经过 Nginx 时不能打开，否则别人可以伪造 IP，绕过登录次数限制
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true,              // 出现没定义的字段就报错，防止有人偷偷传 role、status
    transform: true,                                          // 把网址里的文字转成 DTO 里写的类型
  }));
  app.enableShutdownHooks();                                  // 收到停止信号时，先关好数据库连接再退出
}
