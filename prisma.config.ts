import { defineConfig, env } from 'prisma/config';
import { prepareLegacySchema } from './scripts/shared/legacy-prisma-schema.cjs';

export default defineConfig({
  engine: 'classic',
  schema: prepareLegacySchema(),
  migrations: {
    path: 'prisma/migrations',
    seed: 'ts-node prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
    directUrl: env('DIRECT_URL'),
  },
});
