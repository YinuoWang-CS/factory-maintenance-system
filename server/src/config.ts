// 所有设置从环境变量读取。没有设置时，用本地开发的默认值
export const config = {
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://factory:factory@localhost:5434/factory',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6380',
  jwtSecret: process.env.JWT_SECRET ?? 'only-for-local-development-please-change',
  ingestKey: process.env.INGEST_API_KEY ?? 'dev-gateway-key',     // 网关上传数据时用的钥匙
  production: process.env.NODE_ENV === 'production',
  // 登录 cookie 只通过 HTTPS 发送。本机用 http 演示时要关掉，否则 Safari 会登录不了
  cookieSecure: (process.env.COOKIE_SECURE ?? String(process.env.NODE_ENV === 'production')) === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true',                 // 前面有 Nginx 时打开，才能拿到用户真正的 IP
};

// 上线时如果忘了换密钥，直接拒绝启动，比带着默认密钥运行安全得多
export function checkConfig(): void {
  if (config.production && (!process.env.JWT_SECRET || !process.env.INGEST_API_KEY)) {
    throw new Error('生产环境必须设置 JWT_SECRET 和 INGEST_API_KEY');
  }
}
