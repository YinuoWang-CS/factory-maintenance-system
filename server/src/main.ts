import { ConsoleLogger, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { checkConfig, config } from './config.js';
import { Db } from './db/db.service.js';
import { migrate } from './db/migrate.js';
import { setup } from './setup.js';

checkConfig();
const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  logger: new ConsoleLogger({ json: config.production }),     // 上线后输出 JSON 日志，方便机器搜索
});
setup(app);

const done = await migrate(app.get(Db).pool);
if (done.length > 0) Logger.log(`已更新数据库：${done.join(', ')}`, 'Migrate');

const doc = new DocumentBuilder().setTitle('工厂设备报修系统').setVersion('1.0').addCookieAuth('token').build();
SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, doc));       // 打开 /api/docs 就能看和试接口

await app.listen(config.port);
Logger.log(`服务器已启动：http://localhost:${config.port}`, 'Main');
