import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type CurrentUser, Me, Roles } from '../auth/user.js';
import { ActionDto, CreateOrderDto, ListQuery } from './dto.js';
import { WorkOrdersService } from './work-orders.service.js';

@ApiTags('工单')
@Controller('api/work-orders')
export class WorkOrdersController {
  constructor(private readonly orders: WorkOrdersService) {}

  @Get()
  list(@Query() query: ListQuery, @Me() user: CurrentUser) {
    return this.orders.list(query, user);
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number, @Me() user: CurrentUser) {
    return this.orders.get(id, user);
  }

  @Post()
  @Roles('operator', 'manager')                               // 维修工不报修
  create(@Body() body: CreateOrderDto, @Me() user: CurrentUser) {
    return this.orders.create(body, user);
  }

  @Post(':id/actions')
  @HttpCode(200)
  act(@Param('id', ParseIntPipe) id: number, @Body() body: ActionDto, @Me() user: CurrentUser) {
    return this.orders.act(id, body, user);
  }
}
