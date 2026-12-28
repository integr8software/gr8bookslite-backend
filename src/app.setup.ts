import { ValidationPipe, VersioningType } from '@nestjs/common';
import type { INestApplication, NestMiddleware } from '@nestjs/common';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import express from 'express';
import path from 'node:path';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

export function configureApp(app: INestApplication) {
  const configService = app.get(ConfigService);

  configureRequestBodyParsers(app);

  configureVpsStorageStaticServing(app, configService);
  app.enableCors(createCorsOptions(configService));
  app.use(applySecurityHeaders as NestMiddleware['use']);
  app.use(applyFaviconResponse as NestMiddleware['use']);
  app.use(applyRootHealthCheck as NestMiddleware['use']);
  app.setGlobalPrefix('api');
  app.enableVersioning({
    type: VersioningType.URI,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
}

export function configureRequestBodyParsers(app: INestApplication) {
  const captureRawBody = (request: Request, _response: Response, buffer: Buffer) => {
    (request as Request & { rawBody?: Buffer }).rawBody = buffer;
  };
  app.use('/api/v1/purchasing/purchase-request', express.json({ limit: '15mb', verify: captureRawBody }));
  app.use('/api/v1/cash-receipts/bank-deposit', express.json({ limit: '8mb', verify: captureRawBody }));
  // These forms send attachments (up to 10 MB of files) as base64 in the save request.
  for (const path of ['inventory/delivery-receipt', 'sales/billing-invoice', 'general-journal/journal-voucher', 'cash-receipts/post-dated-check']) {
    app.use(`/api/v1/${path}`, express.json({ limit: '15mb', verify: captureRawBody }));
  }
  // A whole chart (up to 2000 rows) is sent in one request to preview or save it; the 100kb default fits about 300.
  app.use('/api/v1/accounting-setup', express.json({ limit: '5mb', verify: captureRawBody }));
  app.use(express.json({ verify: captureRawBody }));
  app.use(express.urlencoded({ extended: true, verify: captureRawBody }));
}

export function shouldServeLocalStorage(publicUrl: string | undefined) {
  return shouldServeStoragePublicUrl(publicUrl);
}

export function shouldServeVpsStaticStorage(config: { provider: string | undefined; publicUrl: string | undefined; storageRoot: string | undefined }) {
  return config.provider?.trim().toLowerCase() === 'vps' && Boolean(config.storageRoot?.trim()) && shouldServeStoragePublicUrl(config.publicUrl);
}

function shouldServeStoragePublicUrl(publicUrl: string | undefined) {
  if (!publicUrl?.trim()) {
    return false;
  }

  let parsedUrl: URL;

  try {
    parsedUrl = new URL(publicUrl);
  } catch {
    return false;
  }

  return parsedUrl.pathname.replace(/\/+$/, '') === '/storage';
}

function configureVpsStorageStaticServing(app: INestApplication, configService: ConfigService) {
  const provider = configService.get<string>('STORAGE_PROVIDER');
  const publicUrl = configService.get<string>('VPS_STORAGE_PUBLIC_URL');
  const storageRoot = configService.get<string>('VPS_STORAGE_ROOT', '').trim();

  if (
    !shouldServeVpsStaticStorage({
      provider,
      publicUrl,
      storageRoot,
    })
  ) {
    return;
  }

  app.use(
    '/storage',
    express.static(path.resolve(storageRoot), {
      dotfiles: 'deny',
      fallthrough: true,
      index: false,
    }) as NestMiddleware['use'],
  );
}

export function parseCorsAllowedOrigins(configService: ConfigService): string[] {
  const port = configService.get<string>('PORT', '3000');
  const appEnv = configService.get<string>('APP_ENV', 'local');
  const corsAllowedOrigins = (configService.get<string>('CORS_ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const allowedOrigins = new Set(corsAllowedOrigins);
  if (appEnv === 'local') {
    allowedOrigins.add(`http://localhost:${port}`);
    allowedOrigins.add(`http://127.0.0.1:${port}`);
    allowedOrigins.add('http://localhost:3000');
    allowedOrigins.add('http://127.0.0.1:3000');
    allowedOrigins.add('http://localhost:3001');
    allowedOrigins.add('http://127.0.0.1:3001');
  }

  return [...allowedOrigins];
}

function createCorsOptions(configService: ConfigService): CorsOptions {
  const allowedOrigins = new Set(parseCorsAllowedOrigins(configService));

  return {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error('CORS origin not allowed.'), false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}

function applySecurityHeaders(_request: Request, response: Response, next: NextFunction) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Permissions-Policy', 'camera=(), microphone=()');
  next();
}

function applyFaviconResponse(request: Request, response: Response, next: NextFunction) {
  if (request.path !== '/favicon.ico' || request.method !== 'GET') {
    next();
    return;
  }

  response.status(204).end();
}

function applyRootHealthCheck(request: Request, response: Response, next: NextFunction) {
  if (request.path !== '/' || !['GET', 'HEAD'].includes(request.method)) {
    next();
    return;
  }

  response.status(200);

  if (request.method === 'HEAD') {
    response.end();
    return;
  }

  response.json({
    status: 'ok',
    service: 'gr8booksneo-backend',
  });
}
