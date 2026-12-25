import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export type Role = 'operator' | 'technician' | 'manager';

export interface CurrentUser {
  id: number;
  username: string;
  displayName: string;
  role: Role;
}

export type AuthedRequest = Request & { user?: CurrentUser };

/** 用法：@Roles('manager')，表示只有主管能访问。 */
export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** 用法：@Public()，表示不用登录就能访问。 */
export const PUBLIC_KEY = 'public';
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** 用法：在参数前写 @Me()，直接拿到当前登录的用户。 */
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext): CurrentUser =>
  ctx.switchToHttp().getRequest<AuthedRequest>().user!);
