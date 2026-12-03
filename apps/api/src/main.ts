import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';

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

async function bootstrap() {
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

  const port = Number(configService.get('PORT', 3000));
  await app.listen(port);
  console.log(`Cafe Loyalty API listening on http://localhost:${port}/api/v1`);
  console.log(`Swagger docs available at http://localhost:${port}/api/docs`);
}

if (require.main === module) {
  bootstrap();
}
