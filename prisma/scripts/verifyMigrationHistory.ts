import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { corePrisma, booksPrisma } from '../seeds/prismaClient';

type MigrationRecord = {
  migrationName: string;
  checksum: string;
  finishedAt: Date | null;
  rolledBackAt: Date | null;
};

type RepositoryChecksum = {
  canonical: string;
  platform: string;
};

interface QueryClient {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: any[]): Promise<T>;
}

interface DomainMigrationTarget {
  name: string;
  client: QueryClient;
  directory: string;
}

const domains: DomainMigrationTarget[] = [
  { name: 'core', client: corePrisma, directory: path.resolve(process.cwd(), 'prisma/core/migrations') },
  { name: 'books', client: booksPrisma, directory: path.resolve(process.cwd(), 'prisma/books/migrations') },
];

async function loadRepositoryChecksums(directory: string): Promise<Map<string, RepositoryChecksum>> {
  const entries = await readdir(directory, { withFileTypes: true });
  const migrationNames = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const checksums = new Map<string, RepositoryChecksum>();

  for (const migrationName of migrationNames) {
    const sqlPath = path.join(directory, migrationName, 'migration.sql');
    const sql = await readFile(sqlPath, 'utf8');
    const normalizedSql = sql.replace(/\r\n/g, '\n');
    checksums.set(migrationName, {
      canonical: createHash('sha256').update(normalizedSql).digest('hex'),
      platform: createHash('sha256').update(sql).digest('hex'),
    });
  }

  return checksums;
}

async function loadDatabaseHistory(client: QueryClient): Promise<MigrationRecord[]> {
  return client.$queryRaw<MigrationRecord[]>`
    SELECT
      "migration_name" AS "migrationName",
      "checksum",
      "finished_at" AS "finishedAt",
      "rolled_back_at" AS "rolledBackAt"
    FROM "_prisma_migrations"
    ORDER BY "started_at", "migration_name"
  `;
}

async function verifyDomain(target: DomainMigrationTarget): Promise<string[]> {
  const [repositoryChecksums, databaseHistory] = await Promise.all([
    loadRepositoryChecksums(target.directory),
    loadDatabaseHistory(target.client),
  ]);
  const activeHistory = databaseHistory.filter((migration) => migration.rolledBackAt === null);
  const appliedHistory = activeHistory.filter((migration) => migration.finishedAt !== null);
  const failedHistory = activeHistory.filter((migration) => migration.finishedAt === null);
  const appliedNames = new Set(appliedHistory.map((migration) => migration.migrationName));
  const missingFiles = appliedHistory
    .filter((migration) => !repositoryChecksums.has(migration.migrationName))
    .map((migration) => migration.migrationName);
  const checksumMismatches = appliedHistory
    .filter(
      (migration) =>
        repositoryChecksums.has(migration.migrationName) &&
        !Object.values(repositoryChecksums.get(migration.migrationName)!).includes(migration.checksum),
    )
    .map((migration) => ({
      migrationName: migration.migrationName,
      databaseChecksum: migration.checksum,
      repositoryChecksum: repositoryChecksums.get(migration.migrationName)!.canonical,
    }));
  const pendingMigrations = [...repositoryChecksums.keys()].filter(
    (migrationName) => !appliedNames.has(migrationName),
  );

  console.log(`[${target.name.toUpperCase()}] Migration status:`);
  console.table({
    domain: target.name,
    repositoryMigrations: repositoryChecksums.size,
    appliedMigrations: appliedHistory.length,
    pendingMigrations: pendingMigrations.length,
    failedMigrations: failedHistory.length,
    modifiedMigrations: checksumMismatches.length,
    missingMigrationFiles: missingFiles.length,
  });

  return [
    ...failedHistory.map((m) => `[${target.name}] failed migration: ${m.migrationName}`),
    ...checksumMismatches.map(
      (m) =>
        `[${target.name}] modified applied migration: ${m.migrationName} (database: ${m.databaseChecksum}, repository: ${m.repositoryChecksum})`,
    ),
    ...missingFiles.map((name) => `[${target.name}] missing applied migration: ${name}`),
  ];
}

async function main() {
  const allFailures: string[] = [];
  for (const domain of domains) {
    const failures = await verifyDomain(domain);
    allFailures.push(...failures);
  }

  if (allFailures.length > 0) {
    throw new Error(`Migration history verification failed:\n- ${allFailures.join('\n- ')}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([corePrisma.$disconnect(), booksPrisma.$disconnect()]);
  });
