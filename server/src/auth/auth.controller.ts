import { Body, Controller, Get, HttpCode, Ip, Post, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';
import type { Response } from 'express';
import { config } from '../config.js';
import { AuthService } from './auth.service.js';
import { type CurrentUser, Me, Public } from './user.js';

class LoginDto {
  /** @example manager */
  @IsString() @Length(1, 50) username: string;
  /** @example demo1234 */
  @IsString() @Length(1, 100) password: string;
}

@ApiTags('登录')
@Controller('api/auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() body: LoginDto, @Ip() ip: string, @Res({ passthrough: true }) res: Response): Promise<CurrentUser> {
    const { user, token } = await this.auth.login(body.username, body.password, ip);
    res.cookie('token', token, {
      httpOnly: true,                                         // 页面里的 JS 读不到，能防 XSS 偷走登录状态
      sameSite: 'lax',                                        // 别的网站发来的 POST 不会带上它，能防 CSRF
      secure: config.cookieSecure,
      maxAge: 8 * 3600 * 1000,
    });
    return user;
  }

  @Get('me')
  me(@Me() user: CurrentUser): CurrentUser {
    return user;
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    res.clearCookie('token');
  }
}
