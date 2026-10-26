const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { assertDatabaseEnvironment } = require('./env/database-guard.cjs');
const { resolveCommand } = require('./env/command-resolver.cjs');
const { parseEnvFile } = require('./env/env-loader.cjs');

const [, , expectedEnvironment, ...commandParts] = process.argv;

if (!expectedEnvironment || commandParts.length === 0) {
  console.error('Usage: node scripts/shared/run-with-process-env.cjs <expected-app-env> <command> [args...]');
  process.exit(1);
}

// Safely load environment from .env if present without overriding explicit process environment
const envPath = path.resolve(process.cwd(), '.env');
let fileEnv = {};
if (fs.existsSync(envPath)) {
  try {
    fileEnv = parseEnvFile(fs.readFileSync(envPath, 'utf8'));
  } catch (err) {
    console.error(`Failed to parse .env file: ${err.message}`);
    process.exit(1);
  }
}

const hasProcessAppEnv =
  Object.prototype.hasOwnProperty.call(process.env, 'APP_ENV') &&
  process.env.APP_ENV !== undefined &&
  process.env.APP_ENV.trim() !== '';

const hasFileAppEnv =
  Object.prototype.hasOwnProperty.call(fileEnv, 'APP_ENV') &&
  fileEnv.APP_ENV !== undefined &&
  fileEnv.APP_ENV.trim() !== '';

// Conflict detection: if process environment explicitly specifies an APP_ENV that conflicts with .env
if (hasProcessAppEnv && hasFileAppEnv && process.env.APP_ENV !== fileEnv.APP_ENV) {
  // If the process environment does not match expected, report expected vs received
  if (process.env.APP_ENV !== expectedEnvironment) {
    console.error(`Refusing command: expected APP_ENV=${expectedEnvironment}, received APP_ENV=${process.env.APP_ENV}.`);
    process.exit(1);
  }
  // If process environment matched expected but .env specifies a conflicting environment, fail safely
  console.error(`Refusing command: conflicting APP_ENV: process environment is "${process.env.APP_ENV}" but .env specifies "${fileEnv.APP_ENV}".`);
  process.exit(1);
}

// Populate process.env from fileEnv where undefined or empty in process
for (const [key, value] of Object.entries(fileEnv)) {
  if (process.env[key] === undefined || process.env[key] === '') {
    process.env[key] = value;
  }
}

if (process.env.APP_ENV !== expectedEnvironment) {
  console.error(`Refusing command: expected APP_ENV=${expectedEnvironment}, received APP_ENV=${process.env.APP_ENV ?? '(missing)'}.`);
  process.exit(1);
}

try {
  const result = assertDatabaseEnvironment(process.env, commandParts);
  console.log(`Database guard approved ${result.operation} for APP_ENV=${result.appEnvironment}.`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const [command, ...args] = commandParts;
const resolved = resolveCommand(command, args);

const child = spawn(resolved.command, resolved.args, {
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
