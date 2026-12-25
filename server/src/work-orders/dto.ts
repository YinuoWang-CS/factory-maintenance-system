import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';
import { ACTIONS, type Action, CAUSES, type Cause, STATUSES, type Status } from './state-machine.js';

// DTO：规定请求里每个字段的格式。不合格的请求在进入业务代码之前就被挡住，返回 400
export class CreateOrderDto {
  @IsInt() @Min(1) machineId: number;
  @IsString() @Length(2, 100, { message: '标题要 2 到 100 个字' }) title: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  /** 1 低 2 中 3 高 4 紧急 */
  @IsInt() @Min(1) @Max(4) priority: number;
}

export class ActionDto {
  @IsIn(ACTIONS) action: Action;
  /** 你看到这张工单时的版本号，用来发现「别人已经改过了」 */
  @IsInt() @Min(1) version: number;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** 完工（resolve）时必填 */
  @IsOptional() @IsIn(CAUSES) cause?: Cause;
}

export class ListQuery {
  @IsOptional() @IsIn(STATUSES) status?: Status;
  @IsOptional() @Type(() => Number) @IsInt() machineId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}
