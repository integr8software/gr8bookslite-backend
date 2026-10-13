const projectRoot = process.cwd();

async function generatePrismaClient() {
  const { spawn } = await import('node:child_process');
  const nodePath = await import('node:path');
  const prismaCliPath = nodePath.resolve(projectRoot, 'node_modules', 'prisma', 'build', 'index.js');
  const generationOnlyDatabaseUrl = 'postgresql://prisma:generate@127.0.0.1:5432/prisma_generate?schema=public';
  const child = spawn(process.execPath, [prismaCliPath, 'generate'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: generationOnlyDatabaseUrl,
      DIRECT_URL: generationOnlyDatabaseUrl,
    },
  });

  await new Promise((resolveChild, rejectChild) => {
    child.once('error', rejectChild);
    child.once('exit', (code, signal) => {
      if (signal) {
        rejectChild(new Error(`Prisma generation terminated by ${signal}.`));
        return;
      }

      if (code !== 0) {
        rejectChild(new Error(`Prisma generation exited with code ${code}.`));
        return;
      }

      resolveChild();
    });
  });
}

generatePrismaClient().catch((error) => {
  const message = error instanceof Error ? error.message : 'Unknown error';
  console.error(`Unable to generate Prisma Client: ${message}`);
  process.exitCode = 1;
});
