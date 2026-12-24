import * as Joi from 'joi';

/** Values copied from .env.example ("change_me_...") are public: anyone who reads the repository knows them. */
const PLACEHOLDER = /change[_-]?me/i;
const isProduction = Joi.ref('NODE_ENV');

/** In production a secret must be set, must not be the .env.example placeholder, and must be at least `min` long. */
const productionSecret = (min: number) =>
  Joi.when(isProduction, {
    is: 'production',
    then: Joi.string()
      .min(min)
      .pattern(PLACEHOLDER, { invert: true, name: 'not the .env.example placeholder' })
      .required(),
    otherwise: Joi.string().allow('').default(''),
  });

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  TIMEZONE: Joi.string().default('Asia/Tashkent'),
  APP_PORT: Joi.number().port().default(4000),
  APP_URL: Joi.string().default('http://localhost:4000'),
  PUBLIC_APP_URL: Joi.string().uri().default('http://localhost:3000'),
  CORS_ORIGINS: Joi.string().default('http://localhost:3000'),
  BODY_LIMIT: Joi.string().default('5mb'),
  THROTTLE_TTL_SECONDS: Joi.number().integer().min(1).default(60),
  THROTTLE_LIMIT: Joi.number().integer().min(1).default(300),
  LOGIN_THROTTLE_LIMIT: Joi.number().integer().min(1).default(10),

  DATABASE_HOST: Joi.string().required(),
  DATABASE_PORT: Joi.number().port().default(5432),
  DATABASE_NAME: Joi.string().required(),
  DATABASE_USER: Joi.string().required(),
  DATABASE_PASSWORD: Joi.string()
    .required()
    .when(isProduction, { is: 'production', then: Joi.string().pattern(PLACEHOLDER, { invert: true, name: 'not the .env.example placeholder' }) }),
  DATABASE_SSL: Joi.boolean().default(false),
  DATABASE_SSL_CA: Joi.string().allow('').default(''),
  DATABASE_SSL_REJECT_UNAUTHORIZED: Joi.boolean().default(true),
  DATABASE_LOGGING: Joi.boolean().default(false),

  JWT_SECRET: Joi.string()
    .min(32)
    .required()
    .when(isProduction, { is: 'production', then: Joi.string().pattern(PLACEHOLDER, { invert: true, name: 'not the .env.example placeholder' }) }),
  JWT_EXPIRES_IN: Joi.string().default('15m'),
  // A refresh secret equal to the access secret would let an access token pass as a refresh token.
  JWT_REFRESH_SECRET: Joi.string()
    .min(32)
    .required()
    .invalid(Joi.ref('JWT_SECRET'))
    .when(isProduction, { is: 'production', then: Joi.string().pattern(PLACEHOLDER, { invert: true, name: 'not the .env.example placeholder' }) }),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),
  BCRYPT_ROUNDS: Joi.number().integer().min(4).max(15).default(12),

  REDIS_HOST: Joi.string().allow('').default(''),
  REDIS_PORT: Joi.number().port().default(6379),
  // Redis carries the realtime events (queue, payments); in production it must not be open to anyone on the network.
  REDIS_PASSWORD: productionSecret(16),
  UPDATE_STATE_DIR: Joi.string().allow('').default(''),
  UPDATE_REQUEST_DIR: Joi.string().allow('').default(''),

  SECURITY_TELEGRAM_BOT_TOKEN: Joi.string().allow('').default(''),
  SECURITY_TELEGRAM_CHAT_ID: Joi.string().allow('').default(''),
  SECURITY_2FA_ENABLED: Joi.boolean().default(true),
  // Optional: without it the key comes from JWT_REFRESH_SECRET.
  TWO_FACTOR_ENCRYPTION_KEY: Joi.string().min(32).pattern(PLACEHOLDER, { invert: true, name: 'not a placeholder' }).allow('').default(''),
  // Format checked by the bot itself: a mistyped token turns the bot off, never the whole API.
  TELEGRAM_BOT_TOKEN: Joi.string().allow('').default(''),
  // Bot for employees (own token, not the patient bot's)
  STAFF_BOT_TOKEN: Joi.string().allow('').default(''),
  // SMS through Eskiz: empty = off. Test mode is the default, so patients get messages only after a deliberate change.
  ESKIZ_URL: Joi.string().uri({ scheme: ['https', 'http'] }).allow('').default(''),
  ESKIZ_EMAIL: Joi.string().allow('').default(''),
  ESKIZ_PASSWORD: Joi.string().allow('').default(''),
  ESKIZ_FROM: Joi.string().allow('').default(''),
  SMS_TEST_MODE: Joi.boolean().allow('').default(true),
  SMS_TEST_PHONE: Joi.string().allow('').default(''),
  SMS_DELAY_SECONDS: Joi.number().integer().min(0).max(3600).allow('').default(120),
  // Online payments: an empty or incomplete provider is off, it never stops the API.
  PAYME_MERCHANT_ID: Joi.string().allow('').default(''),
  PAYME_KEY: Joi.string().allow('').default(''),
  PAYME_TEST_KEY: Joi.string().allow('').default(''),
  PAYME_TEST_MODE: Joi.boolean().allow('').default(false),
  PAYME_FISCAL: Joi.boolean().allow('').default(false),
  CLICK_MERCHANT_ID: Joi.string().allow('').default(''),
  CLICK_SERVICE_ID: Joi.string().allow('').default(''),
  CLICK_SECRET_KEY: Joi.string().allow('').default(''),
}).unknown(true);
