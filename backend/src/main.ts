import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import { NextFunction, Request, Response, json, urlencoded } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { requestScope } from './common/branch-scope/branch-scope';
import { API_PREFIX, SWAGGER_PATH } from './common/constants/app.constants';
import { AppConfig } from './config/configuration';
import { RedisIoAdapter } from './modules/realtime/redis-io.adapter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, bodyParser: false });
  const config = app.get(ConfigService).getOrThrow<AppConfig>('app');
  const logger = new Logger('Bootstrap');

  // Behind nginx / a load balancer: take the client IP from X-Forwarded-For (login history, audit).
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Payme sends its JSON-RPC calls as text/json
  app.use(json({ limit: config.bodyLimit, type: ['application/json', 'text/json'] }));
  app.use(urlencoded({ extended: true, limit: config.bodyLimit }));
  // After the body parsers: their stream callbacks would lose the async context
  app.use(requestScope);
  // Strict CSP for everything the API serves; only the Swagger UI page (never on in production by default) gets the
  // inline scripts/styles it needs, so an injected script cannot run on any other response of this origin.
  const strictHeaders = helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  const swaggerHeaders = helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  const swaggerPrefix = `/${SWAGGER_PATH}`;
  app.use((req: Request, res: Response, next: NextFunction) =>
    (req.path === swaggerPrefix || req.path.startsWith(`${swaggerPrefix}/`) || req.path.startsWith(`${swaggerPrefix}-`) ? swaggerHeaders : strictHeaders)(req, res, next),
  );
  app.use(compression());
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept-Language', 'X-Branch-Id'],
    exposedHeaders: ['Content-Disposition'],
    maxAge: 600,
  });
  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.enableShutdownHooks();

  const redisAdapter = new RedisIoAdapter(app, config.corsOrigins);
  await redisAdapter.connectToRedis(config.redis.host, config.redis.port, config.redis.password);
  app.useWebSocketAdapter(redisAdapter);

  // The API map stays off in production unless asked for (SWAGGER_ENABLED=true): it tells an attacker every route.
  const swaggerEnabled = config.env !== 'production' || process.env.SWAGGER_ENABLED === 'true';
  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Shifoxona Management System API')
      .setDescription(
        'Hospital / medical center REST API. All responses use the envelope `{ success, data, meta? }`; errors use `{ success:false, error }`. ' +
          'Real-time events: Socket.IO namespace `/realtime`.',
      )
      .setVersion('1.0.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' })
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(SWAGGER_PATH, app, document, { swaggerOptions: { persistAuthorization: true } });
  }

  await app.listen(config.port, '0.0.0.0');
  logger.log(`API ready on ${config.url}/${API_PREFIX} (env: ${config.env}, tz: ${config.timezone})`);
  if (swaggerEnabled) logger.log(`Swagger UI: ${config.url}/${SWAGGER_PATH}`);
}

void bootstrap();
