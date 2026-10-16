const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { assertDatabaseEnvironment, assertDomainDatabaseEnvironment } = require('./shared/env/database-guard.cjs');
const { loadEnvFile } = require('./shared/env/env-loader.cjs');

const [, , envFile] = process.argv;
const projectRoot = process.cwd();
const commandParts = ['prisma', 'generate'];
const DOMAINS = ['core', 'books', 'payroll', 'crm'];

if (!envFile) {
  console.error('Usage: node scripts/generate-prisma-if-needed.cjs <env-file>');
  process.exit(1);
}

function walkSchemaFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walkSchemaFiles(file) : entry.name.endsWith('.prisma') ? [file] : [];
  });
}

function isDomainClientCurrent(domain) {
  const generatedEntryPath = path.resolve(projectRoot, 'generated', 'prisma', domain, 'index.js');
  const generatedPackagePath = path.resolve(projectRoot, 'generated', 'prisma', domain, 'package.json');

  if (!fs.existsSync(generatedEntryPath) || !fs.existsSync(generatedPackagePath)) {
    return false;
  }

  const generatedEntryModifiedAt = fs.statSync(generatedEntryPath).mtimeMs;
  const schemaFiles = walkSchemaFiles(path.resolve(projectRoot, 'prisma', domain));
  return schemaFiles.length > 0 && schemaFiles.every((file) => fs.statSync(file).mtimeMs <= generatedEntryModifiedAt);
}

function areAllPrismaClientsCurrent() {
  return DOMAINS.every(isDomainClientCurrent);
}

function addWindowsPrismaEnginePaths(environment) {
  if (process.platform !== 'win32') {
    return;
  }

  const enginesPath = path.resolve(projectRoot, 'node_modules', '@prisma', 'engines');
  const schemaEnginePath = path.join(enginesPath, 'schema-engine-windows.exe');
  const queryEnginePath = path.join(enginesPath, 'query_engine-windows.dll.node');

  if (fs.existsSync(schemaEnginePath)) {
    environment.PRISMA_SCHEMA_ENGINE_BINARY ??= schemaEnginePath;
  }

  if (fs.existsSync(queryEnginePath)) {
    environment.PRISMA_QUERY_ENGINE_LIBRARY ??= queryEnginePath;
  }

  environment.PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING ??= '1';
}

try {
  loadEnvFile(envFile);
  if (process.env.POSTGRES_URL) {
    const coreUrl = `${process.env.POSTGRES_URL.replace(/\/+$/, '')}/gr8neo_core`;
    const result = assertDomainDatabaseEnvironment(process.env, 'core', coreUrl, commandParts);
    console.log(
      `Database guard approved ${result.operation} for APP_ENV=${result.appEnvironment}.`,
    );
  } else {
    const result = assertDatabaseEnvironment(process.env, commandParts);
    console.log(
      `Database guard approved ${result.operation} for APP_ENV=${result.appEnvironment}.`,
    );
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

if (areAllPrismaClientsCurrent()) {
  console.log('Domain Prisma Clients are up to date; skipping generate.');
  process.exit(0);
}

addWindowsPrismaEnginePaths(process.env);

const generatorScript = path.resolve(__dirname, 'generate-prisma-client.cjs');
const child = spawn(process.execPath, [generatorScript], {
  stdio: 'inherit',
  env: process.env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});

child.on('error', (error) => {
  console.error(error.message);
  process.exit(1);
});

