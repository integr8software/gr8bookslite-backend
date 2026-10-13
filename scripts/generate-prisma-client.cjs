const { spawn } = require('child_process');
const { resolveCommand } = require('./env/command-resolver.cjs');

const projectRoot = process.cwd();
const { command, args } = resolveCommand(
  'prisma',
  ['generate'],
  projectRoot,
);

// Prisma's config requires datasource URLs even for client generation. Client
// generation reads the schema without connecting to the datasource, so use
// placeholders and avoid requiring or inheriting real database credentials.
const generationOnlyDatabaseUrl =
  'postgresql://prisma:generate@127.0.0.1:5432/prisma_generate?schema=public';

const child = spawn(command, args, {
  stdio: 'inherit',
  env: {
    ...process.env,
    DATABASE_URL: generationOnlyDatabaseUrl,
    DIRECT_URL: generationOnlyDatabaseUrl,
  },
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
