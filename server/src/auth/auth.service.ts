import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createSecretKey } from 'node:crypto';
import { config } from '../config.js';
import { Db } from '../db/db.service.js';
import { RedisService } from '../redis/redis.service.js';
import type { CurrentUser } from './user.js';

const JWT_KEY = createSecretKey(Buffer.from(config.jwtSecret));       // 只转换一次。每次传文字的话，每个请求都要重新转换
const MAX_TRIES = 5;                                          // 1 分钟内最多输错 5 次
// 用户不存在时，也拿这个假哈希比一次，让两种情况花的时间差不多，避免别人用时间差猜出哪些用户名存在
const FAKE_HASH = bcrypt.hashSync('no-such-user', 10);

@Injectable()
export class AuthService {
  constructor(private readonly db: Db, private readonly redis: RedisService) {}

  async login(username: string, password: string, ip: string): Promise<{ user: CurrentUser; token: string }> {
    const key = `login:${ip}:${username}`;
    if ((await this.redis.hit(key, 60)) > MAX_TRIES) {
      throw new HttpException('尝试次数太多，请 1 分钟后再试', HttpStatus.TOO_MANY_REQUESTS);
    }
    const [row] = await this.db.rows<{ id: number; username: string; display_name: string; role: CurrentUser['role']; password_hash: string }>(
      'SELECT id, username, display_name, role, password_hash FROM users WHERE username = $1', [username]);
    const ok = await bcrypt.compare(password, row?.password_hash ?? FAKE_HASH);
    // 不说明是用户名错还是密码错，避免被人试出哪些用户名存在
    if (!row || !ok) throw new UnauthorizedException('用户名或密码不对');

    await this.redis.client.del(key).catch(() => {});         // 登录成功，清零
    const user: CurrentUser = { id: row.id, username: row.username, displayName: row.display_name, role: row.role };
    return { user, token: jwt.sign(user, JWT_KEY, { expiresIn: '8h' }) };       // 8 小时 = 一个班次
  }

  verify(token: string | undefined): CurrentUser | null {
    if (!token) return null;
    try {
      const { id, username, displayName, role } = jwt.verify(token, JWT_KEY) as CurrentUser;
      return { id, username, displayName, role };
    } catch {
      return null;                                            // 过期或被改过
    }
  }
}
