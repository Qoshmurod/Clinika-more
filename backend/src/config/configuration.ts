import { join } from 'path';

export interface AppConfig {
  env: 'development' | 'production' | 'test';
  isProduction: boolean;
  timezone: string;
  port: number;
  url: string;
  /** Browser-facing frontend URL; QR codes on contract PDFs point to `${publicAppUrl}/verify-contract/<token>`. */
  publicAppUrl: string;
  corsOrigins: string[];
  bodyLimit: string;
  throttle: { ttlSeconds: number; limit: number; loginLimit: number };
  database: {
    host: string;
    port: number;
    name: string;
    user: string;
    password: string;
    ssl: boolean;
    /** PEM CA file for a private CA (empty: the system trust store). */
    sslCa: string;
    /** false only by explicit opt-out: an unverified TLS connection can be intercepted. */
    sslRejectUnauthorized: boolean;
    logging: boolean;
  };
  jwt: { secret: string; expiresIn: string; refreshSecret: string; refreshExpiresIn: string };
  bcryptRounds: number;
  redis: { host: string; port: number; password: string };
  /** Folder shared with `deploy/auto-update.sh` (status.env, commits.txt, last.env; read-only for the app, the `request` file lives in updateRequestDir). */
  updateStateDir: string;
  /** Folder the app writes the "update now" `request` file to (agent reads it; kept apart from the root-owned state dir). */
  updateRequestDir: string;
  /** Login protection messages (super admin login code, lockout alerts). Off while the token or chat id is empty. */
  securityTelegram: { botToken: string; chatId: string; twoFactor: boolean };
  /** Lab results bot (@BotFather token); empty = the bot is off. Never logged or sent to the browser. */
  telegram: { botToken: string };
}

const bool = (v: string | undefined, fallback: boolean): boolean =>
  v === undefined || v === '' ? fallback : ['1', 'true', 'yes'].includes(v.toLowerCase());

export const buildConfig = (env: NodeJS.ProcessEnv = process.env): AppConfig => {
  const nodeEnv = (env.NODE_ENV ?? 'development') as AppConfig['env'];
  return {
    env: nodeEnv,
    isProduction: nodeEnv === 'production',
    timezone: env.TIMEZONE ?? 'Asia/Tashkent',
    port: Number(env.APP_PORT ?? 4000),
    url: env.APP_URL ?? 'http://localhost:4000',
    publicAppUrl: env.PUBLIC_APP_URL ?? 'http://localhost:3000',
    corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    bodyLimit: env.BODY_LIMIT ?? '5mb',
    throttle: {
      ttlSeconds: Number(env.THROTTLE_TTL_SECONDS ?? 60),
      limit: Number(env.THROTTLE_LIMIT ?? 300),
      loginLimit: Number(env.LOGIN_THROTTLE_LIMIT ?? 10),
    },
    database: {
      host: env.DATABASE_HOST ?? 'localhost',
      port: Number(env.DATABASE_PORT ?? 5432),
      name: env.DATABASE_NAME ?? 'shifoxona',
      user: env.DATABASE_USER ?? 'shifoxona',
      password: env.DATABASE_PASSWORD ?? '',
      ssl: bool(env.DATABASE_SSL, false),
      sslCa: env.DATABASE_SSL_CA ?? '',
      sslRejectUnauthorized: bool(env.DATABASE_SSL_REJECT_UNAUTHORIZED, true),
      logging: bool(env.DATABASE_LOGGING, false),
    },
    jwt: {
      secret: env.JWT_SECRET ?? '',
      expiresIn: env.JWT_EXPIRES_IN ?? '15m',
      refreshSecret: env.JWT_REFRESH_SECRET ?? '',
      refreshExpiresIn: env.JWT_REFRESH_EXPIRES_IN ?? '7d',
    },
    bcryptRounds: Number(env.BCRYPT_ROUNDS ?? 12),
    redis: {
      host: env.REDIS_HOST ?? '',
      port: Number(env.REDIS_PORT ?? 6379),
      password: env.REDIS_PASSWORD ?? '',
    },
    updateStateDir: env.UPDATE_STATE_DIR || join(process.cwd(), '..', 'deploy', 'state'),
    updateRequestDir: env.UPDATE_REQUEST_DIR || join(process.cwd(), '..', 'deploy', 'update-request'),
    securityTelegram: {
      botToken: (env.SECURITY_TELEGRAM_BOT_TOKEN ?? '').trim(),
      chatId: (env.SECURITY_TELEGRAM_CHAT_ID ?? '').trim(),
      twoFactor: bool(env.SECURITY_2FA_ENABLED, true),
    },
    telegram: { botToken: (env.TELEGRAM_BOT_TOKEN ?? '').trim() },
  };
};

export const APP_CONFIG = 'app';
export default (): { app: AppConfig } => ({ app: buildConfig() });
