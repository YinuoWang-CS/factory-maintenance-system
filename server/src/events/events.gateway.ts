import { Global, Module } from '@nestjs/common';
import { OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { wsClients } from '../metrics/metrics.js';
import { EventsService } from './events.service.js';

/** WebSocket：服务器主动把变化推给网页，网页不用一直刷新。 */
@WebSocketGateway({ path: '/ws' })
export class EventsGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  constructor(private readonly auth: AuthService, private readonly events: EventsService) {}

  afterInit(server: Server): void {
    // 建立连接之前先检查登录。没有登录的人，连接直接被拒绝
    server.use((socket, next) => {
      const token = /(?:^|;\s*)token=([^;]+)/.exec(socket.handshake.headers.cookie ?? '')?.[1];
      next(this.auth.verify(token) ? undefined : new Error('请先登录'));
    });
    this.events.stream.subscribe((e) => server.emit(e.name, e.data));
  }

  handleConnection(_client: Socket): void { wsClients.inc(); }
  handleDisconnect(_client: Socket): void { wsClients.dec(); }
}

@Global()
@Module({ imports: [AuthModule], providers: [EventsService, EventsGateway], exports: [EventsService] })
export class EventsModule {}
