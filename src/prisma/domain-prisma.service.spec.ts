import { Test } from '@nestjs/testing';
import { CorePrismaService } from './core-prisma.service';
import { BooksPrismaService } from './books-prisma.service';
import { PrismaModule } from './prisma.module';
import { validateEnvironment } from '../config/environment';

jest.mock('#gr8neo/prisma/core', () => ({ PrismaClient: jest.fn() }));
jest.mock('#gr8neo/prisma/books', () => ({ PrismaClient: jest.fn() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const coreConstructor = require('#gr8neo/prisma/core').PrismaClient as jest.Mock;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const booksConstructor = require('#gr8neo/prisma/books').PrismaClient as jest.Mock;

describe('Dormant domain Prisma providers', () => {
  const original = process.env.POSTGRES_URL;
  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env.POSTGRES_URL;
  });
  afterAll(() => {
    if (original === undefined) delete process.env.POSTGRES_URL;
    else process.env.POSTGRES_URL = original;
  });

  it('compiles and initializes PrismaModule with domain providers', async () => {
    const module = await Test.createTestingModule({ imports: [PrismaModule] })
      .compile();
    await module.init();
    expect(module.get(CorePrismaService)).toBeInstanceOf(CorePrismaService);
    expect(module.get(BooksPrismaService)).toBeInstanceOf(BooksPrismaService);
    expect(coreConstructor).not.toHaveBeenCalled();
    expect(booksConstructor).not.toHaveBeenCalled();
    await module.close();
    expect(coreConstructor).not.toHaveBeenCalled();
    expect(booksConstructor).not.toHaveBeenCalled();
  });

  it('retains legacy environment validation without POSTGRES_URL', () => {
    expect(() =>
      validateEnvironment({
        APP_ENV: 'local',
        DATABASE_URL: 'postgresql://test@localhost/legacy',
        DIRECT_URL: 'postgresql://test@localhost/legacy',
        SUPABASE_URL: 'https://example.test',
        SUPABASE_SERVICE_ROLE_KEY: 'test',
        SUPABASE_STORAGE_BUCKET: 'test',
      }),
    ).not.toThrow();
  });

  describe.each([
    ['core', CorePrismaService, coreConstructor, booksConstructor],
    ['books', BooksPrismaService, booksConstructor, coreConstructor],
  ] as const)('%s client', (domain, Provider, constructor, otherConstructor) => {
    it('uses the generated domain client against the current database until cutover and prevents target switching', async () => {
      const originalDatabase = process.env.DATABASE_URL;
      const originalMode = process.env.PRISMA_PERSISTENCE_MODE;
      try {
        process.env.DATABASE_URL = 'postgresql://verify:verify@localhost/legacy';
        delete process.env.PRISMA_PERSISTENCE_MODE;
        const client = { $disconnect: jest.fn().mockResolvedValue(undefined) };
        constructor.mockImplementation(() => client);
        const service = new Provider();
        expect(service.persistence).toBe(client);
        expect(constructor).toHaveBeenCalledWith({ datasources: { db: { url: process.env.DATABASE_URL } } });
        process.env.POSTGRES_URL = 'postgresql://localhost';
        expect(() => service.client).toThrow('cannot switch database targets');
        expect(constructor).toHaveBeenCalledTimes(1);
        expect(otherConstructor).not.toHaveBeenCalled();
        await service.onModuleDestroy();
      } finally {
        if (originalDatabase === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = originalDatabase;
        if (originalMode === undefined) delete process.env.PRISMA_PERSISTENCE_MODE;
        else process.env.PRISMA_PERSISTENCE_MODE = originalMode;
      }
    });

    it('requires POSTGRES_URL only on explicit use and permits correcting configuration', () => {
      const service = new Provider();
      expect(() => service.client).toThrow('POSTGRES_URL');
      expect(constructor).not.toHaveBeenCalled();
      process.env.POSTGRES_URL = 'postgresql://test:encoded%40password@localhost:5432?sslmode=require';
      constructor.mockImplementation(() => ({ $disconnect: jest.fn() }));
      expect(service.client).toBeDefined();
      expect(constructor).toHaveBeenCalledTimes(1);
      expect(otherConstructor).not.toHaveBeenCalled();
    });

    it('uses the correct generated client and database, caches it, and supports native transactions', async () => {
      process.env.POSTGRES_URL = 'postgresql://test:encoded%40password@localhost:5432?sslmode=require';
      const client = { $disconnect: jest.fn().mockResolvedValue(undefined), $connect: jest.fn(), $transaction: jest.fn().mockResolvedValue('committed') };
      constructor.mockImplementation(() => client);
      const service = new Provider();
      expect(service.client).toBe(client);
      expect(service.client).toBe(client);
      expect(constructor).toHaveBeenCalledTimes(1);
      expect(constructor).toHaveBeenCalledWith({
        datasources: { db: { url: `postgresql://test:encoded%40password@localhost:5432/gr8neo_${domain}?sslmode=require` } },
      });
      expect(otherConstructor).not.toHaveBeenCalled();
      expect(client.$connect).not.toHaveBeenCalled();
      await expect((service.client as CorePrismaService['client']).$transaction([])).resolves.toBe('committed');
      await Promise.all([service.onModuleDestroy(), service.onModuleDestroy()]);
      expect(client.$disconnect).toHaveBeenCalledTimes(1);
      expect(() => service.client).toThrow('shut down');
    });

    it('does not construct on shutdown and does not leak malformed URL input', async () => {
      const service = new Provider();
      process.env.POSTGRES_URL = 'credential-secret';
      expect(() => service.client).toThrow('valid PostgreSQL');
      try {
        void service.client;
      } catch (error) {
        expect(String(error)).not.toContain('credential-secret');
      }
      await service.onModuleDestroy();
      expect(constructor).not.toHaveBeenCalled();
    });

    it('propagates cleanup failures without opening another client', async () => {
      process.env.POSTGRES_URL = 'postgresql://localhost';
      const error = new Error('disconnect failed');
      constructor.mockImplementation(() => ({ $disconnect: jest.fn().mockRejectedValue(error) }));
      const service = new Provider();
      void service.client;
      await expect(service.onModuleDestroy()).rejects.toBe(error);
      expect(() => service.client).toThrow('shut down');
      expect(constructor).toHaveBeenCalledTimes(1);
    });
  });
});
