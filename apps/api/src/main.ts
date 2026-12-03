import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { safeTokenEquals } from './common/utilities/cookie.util';
import { validateStartupEnvironment } from './config/configuration';

export function parseTrustProxySetting(
  raw: string | undefined,
): boolean | number | string {
  const value = raw?.trim();
  if (!value || value.toLowerCase() === 'false' || value === '0') {
    return false;
  }
  if (value.toLowerCase() === 'true') {
    return 1;
  }
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  return value;
}

/**
 * AUD-014: Swagger is disabled by default in production.
 * In production, exposing Swagger requires BOTH ENABLE_SWAGGER=true AND
 * non-empty SWAGGER_USER + SWAGGER_PASSWORD credentials for HTTP Basic Auth.
 */
export function resolveSwaggerExposure(
  env: Record<string, string | undefined>,
): { enabled: boolean; requireAuth: boolean; user?: string; password?: string } {
  const isProd = (env.NODE_ENV ?? 'development').toLowerCase() === 'production';
  if (!isProd) {
    return {
      enabled: env.ENABLE_SWAGGER?.toLowerCase() !== 'false',
      requireAuth: false,
    };
  }

  const explicitlyEnabled = env.ENABLE_SWAGGER?.toLowerCase() === 'true';
  const user = env.SWAGGER_USER?.trim();
  const password = env.SWAGGER_PASSWORD?.trim();

  if (!explicitlyEnabled || !user || !password) {
    return { enabled: false, requireAuth: true };
  }

  return { enabled: true, requireAuth: true, user, password };
}

export function createSwaggerBasicAuthMiddleware(
  expectedUser: string,
  expectedPassword: string,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Basic ')) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Swagger Docs"');
      res.status(401).json({ statusCode: 401, message: 'Authentication required' });
      return;
    }

    const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    if (sep === -1) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Swagger Docs"');
      res.status(401).json({ statusCode: 401, message: 'Invalid credentials' });
      return;
    }

    const providedUser = decoded.slice(0, sep);
    const providedPass = decoded.slice(sep + 1);

    if (
      !safeTokenEquals(providedUser, expectedUser) ||
      !safeTokenEquals(providedPass, expectedPassword)
    ) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Swagger Docs"');
      res.status(401).json({ statusCode: 401, message: 'Invalid credentials' });
      return;
    }

    next();
  };
}

async function bootstrap() {
  validateStartupEnvironment(process.env);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);

  // Explicit, opt-in trusted proxy configuration (never trust arbitrary X-Forwarded-For by default)
  const trustProxy = parseTrustProxySetting(
    configService.get<string>('TRUST_PROXY'),
  );
  app.set('trust proxy', trustProxy);

  app.use(helmet());
  app.enableCors({
    origin: configService.get<string>('CORS_ORIGIN', 'http://localhost:3001'),
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Tenant-Id', 'X-CSRF-Token'],
    exposedHeaders: ['X-CSRF-Token'],
  });

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const swaggerPolicy = resolveSwaggerExposure(process.env);
  if (swaggerPolicy.enabled) {
    if (swaggerPolicy.requireAuth && swaggerPolicy.user && swaggerPolicy.password) {
      app.use(
        '/api/docs',
        createSwaggerBasicAuthMiddleware(
          swaggerPolicy.user,
          swaggerPolicy.password,
        ),
      );
    }

    const swaggerConfig = new DocumentBuilder()
      .setTitle('Cafe Loyalty Platform API')
      .setDescription(
        'Multi-Tenant Cafe Loyalty SaaS REST API (v1) — Auth, Tenants, Cafes, Branches, Memberships, Loyalty & Rewards',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(configService.get('PORT', 3000));
  await app.listen(port);
  console.log(`Cafe Loyalty API listening on http://localhost:${port}/api/v1`);
  if (swaggerPolicy.enabled) {
    console.log(`Swagger docs available at http://localhost:${port}/api/docs`);
  }
}

if (require.main === module) {
  bootstrap();
}
