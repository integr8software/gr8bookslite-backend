const { APP_ENVIRONMENTS, ENVIRONMENT_RULES } = require('./environment-rules.cjs');

const DATABASE_URL_VARIABLES = ['DATABASE_URL', 'DIRECT_URL'];

const DOMAIN_DATABASE_NAMES = {
  core: 'gr8neo_core',
  books: 'gr8neo_books',
  payroll: 'gr8neo_payroll',
  crm: 'gr8neo_crm',
};

function detectCommandDomain(commandParts) {
  if (commandParts[1]?.endsWith('run-domain-prisma.ts') && ['core', 'books', 'payroll', 'crm'].includes(commandParts[2])) {
    return commandParts[2];
  }
  const fullCommand = commandParts.join(' ');
  if (fullCommand.endsWith('seed-core.ts') || fullCommand.includes('/core/seeds/') || fullCommand.includes(':core')) {
    return 'core';
  }
  if (fullCommand.endsWith('seed-books.ts') || fullCommand.includes('/books/seeds/') || fullCommand.includes(':books')) {
    return 'books';
  }
  if (fullCommand.endsWith('seed-payroll.ts') || fullCommand.includes('/payroll/seeds/') || fullCommand.includes(':payroll')) {
    return 'payroll';
  }
  if (fullCommand.endsWith('seed-crm.ts') || fullCommand.includes('/crm/seeds/') || fullCommand.includes(':crm')) {
    return 'crm';
  }
  return null;
}

function classifyOperation(commandParts) {
  const [command, firstArgument, secondArgument] = commandParts;

  if ((command === 'nest' && firstArgument === 'start') || (command === 'node' && firstArgument?.endsWith('dist/src/main.js'))) {
    return 'app:start';
  }

  if (command === 'ts-node') {
    if (firstArgument?.endsWith('run-domain-prisma.ts')) {
      const action = commandParts[3];
      const actionMap = {
        status: 'prisma:migrate:status',
        'migrate-deploy': 'prisma:migrate:deploy',
        'migrate-dev': 'prisma:migrate:dev',
        reset: 'prisma:migrate:reset',
        validate: 'prisma:validate',
        generate: 'prisma:generate',
      };
      return actionMap[action] ?? null;
    }

    if (
      firstArgument?.endsWith('verifyMigrationHistory.ts') ||
      firstArgument?.endsWith('verifyPermissionArchitecture.ts') ||
      firstArgument?.endsWith('audit-legacy-saas-access.ts')
    ) {
      return 'verify';
    }

    if (firstArgument?.endsWith('seed.ts')) {
      return 'seed:all';
    }

    if (firstArgument?.endsWith('seed-core.ts')) {
      return 'seed:core';
    }

    if (firstArgument?.endsWith('seed-books.ts')) {
      return 'seed:books';
    }

    if (firstArgument?.endsWith('seed-payroll.ts')) {
      return 'seed:payroll';
    }

    if (firstArgument?.endsWith('seed-crm.ts')) {
      return 'seed:crm';
    }

    if (firstArgument?.endsWith('seed-reference.ts')) {
      return 'seed:reference';
    }

    if (firstArgument?.endsWith('provision-platform.ts')) {
      return 'provision:platform';
    }

    if (firstArgument?.endsWith('backfill-legacy-saas-access.ts')) {
      return 'backfill:legacy-saas-access';
    }

    if (firstArgument?.endsWith('repair-legacy-company-subscriptions.ts')) {
      return 'repair:legacy-company-subscriptions';
    }

    if (firstArgument?.endsWith('repair-company-bootstrap.ts')) {
      return 'repair:company-bootstrap';
    }

    if (firstArgument?.endsWith('seed-local-fixtures.ts')) {
      return 'seed:fixtures';
    }

    if (firstArgument?.endsWith('bootstrap-admin.ts')) {
      return 'bootstrap:admin';
    }

    return 'maintenance';
  }

  if (command !== 'prisma') {
    return null;
  }

  if (firstArgument === 'migrate' && secondArgument) {
    return `prisma:migrate:${secondArgument}`;
  }

  if (firstArgument === 'db' && secondArgument) {
    return `prisma:db:${secondArgument}`;
  }

  if (firstArgument) {
    return `prisma:${firstArgument}`;
  }

  return null;
}

function parseList(value) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function getExpectedValues(environment, rule, propertyName, variableName) {
  if (!rule[`${propertyName}FromEnvironment`]) {
    return rule[propertyName];
  }

  const configuredValue = environment[variableName];
  if (!configuredValue) {
    throw new Error(`${variableName} is required when APP_ENV=${environment.APP_ENV}.`);
  }

  return parseList(configuredValue);
}

function parseDatabaseUrl(variableName, value) {
  if (!value) {
    throw new Error(`${variableName} is required.`);
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} is not a valid PostgreSQL connection URL.`);
  }

  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error(`${variableName} must use the PostgreSQL protocol.`);
  }

  const databaseName = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  if (!databaseName) {
    throw new Error(`${variableName} must include a database name.`);
  }

  return {
    databaseName,
    hostname: url.hostname,
  };
}

function resolveDomainDatabaseUrl(baseUrl, domain) {
  if (!Object.prototype.hasOwnProperty.call(DOMAIN_DATABASE_NAMES, domain)) {
    throw new Error('Unknown Prisma domain. Expected core, books, payroll, or crm.');
  }
  if (!baseUrl || typeof baseUrl !== 'string' || baseUrl.trim() !== baseUrl) {
    throw new Error('POSTGRES_URL must be a PostgreSQL server URL.');
  }

  let url;
  try {
    url = new URL(baseUrl);
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
    decodeURIComponent(url.search);
  } catch {
    throw new Error('POSTGRES_URL must be a valid PostgreSQL server URL with encoded credentials.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('POSTGRES_URL must use postgres/postgresql, include a host, and omit database path and fragment.');
  }

  const targetOverrides = ['host', 'hostaddr', 'port', 'dbname', 'database', 'user', 'password'];
  const searchParamKeys = Array.from(url.searchParams.keys());
  if (searchParamKeys.some((key) => targetOverrides.includes(key.toLowerCase()))) {
    throw new Error('POSTGRES_URL query parameters must not override server, database, or credentials.');
  }

  url.pathname = `/${DOMAIN_DATABASE_NAMES[domain]}`;
  return url.toString();
}

function assertDatabaseEnvironmentWithRule(environment, commandParts, domainRule) {
  const appEnvironment = environment.APP_ENV;

  if (!APP_ENVIRONMENTS.includes(appEnvironment)) {
    throw new Error(`APP_ENV must be one of: ${APP_ENVIRONMENTS.join(', ')}.`);
  }

  const operation = classifyOperation(commandParts);
  if (!operation) {
    throw new Error(`Cannot classify guarded command: ${commandParts.join(' ')}.`);
  }

  const rule = domainRule || ENVIRONMENT_RULES[appEnvironment];
  if (!rule.allowedOperations.includes(operation)) {
    throw new Error(`Operation "${operation}" is forbidden when APP_ENV=${appEnvironment}.`);
  }

  const allowedHosts = getExpectedValues(environment, rule, 'allowedHosts', 'DATABASE_GUARD_HOSTS');
  const allowedDatabaseNames = getExpectedValues(environment, rule, 'allowedDatabaseNames', 'DATABASE_GUARD_NAME');

  const hasPostgresUrl = Boolean(environment.POSTGRES_URL);
  const hasDatabaseUrl = Boolean(environment.DATABASE_URL);

  if (!hasPostgresUrl && !hasDatabaseUrl) {
    throw new Error('POSTGRES_URL or DATABASE_URL is required.');
  }

  const targetDomain = detectCommandDomain(commandParts);

  if (hasPostgresUrl) {
    let serverUrl;
    try {
      serverUrl = new URL(environment.POSTGRES_URL);
      decodeURIComponent(serverUrl.username);
      decodeURIComponent(serverUrl.password);
      decodeURIComponent(serverUrl.search);
    } catch {
      throw new Error('POSTGRES_URL is not a valid PostgreSQL connection URL.');
    }

    if (!['postgresql:', 'postgres:'].includes(serverUrl.protocol)) {
      throw new Error('POSTGRES_URL must use the PostgreSQL protocol.');
    }

    if (!serverUrl.hostname) {
      throw new Error('POSTGRES_URL must include a host.');
    }

    if (serverUrl.hash || !['', '/'].includes(serverUrl.pathname)) {
      throw new Error('POSTGRES_URL must omit database path and fragment.');
    }

    if (!allowedHosts.includes(serverUrl.hostname)) {
      throw new Error(`Refusing ${operation}: POSTGRES_URL host "${serverUrl.hostname}" is not allowed for APP_ENV=${appEnvironment}.`);
    }

    for (const domain of Object.keys(DOMAIN_DATABASE_NAMES)) {
      const varName = `PRISMA_${domain.toUpperCase()}_DATABASE_URL`;
      if (!environment[varName]) {
        environment[varName] = resolveDomainDatabaseUrl(environment.POSTGRES_URL, domain);
      }
    }

    if (targetDomain) {
      const expectedDbName = DOMAIN_DATABASE_NAMES[targetDomain];
      if (!allowedDatabaseNames.includes(expectedDbName)) {
        throw new Error(`Refusing ${operation}: target database "${expectedDbName}" is not allowed for APP_ENV=${appEnvironment}.`);
      }

      if (environment.DATABASE_URL) {
        const parsedDb = parseDatabaseUrl('DATABASE_URL', environment.DATABASE_URL);
        if (parsedDb.databaseName !== expectedDbName) {
          throw new Error(
            `Refusing ${operation}: DATABASE_URL database "${parsedDb.databaseName}" does not match target domain "${targetDomain}" (expected "${expectedDbName}").`,
          );
        }
      }
    } else {
      const allDomainDbs = Object.values(DOMAIN_DATABASE_NAMES);
      const hasAnyAllowed = allDomainDbs.some((db) => allowedDatabaseNames.includes(db));
      if (!hasAnyAllowed && !allowedDatabaseNames.includes('gr8booksneo_dev') && !allowedDatabaseNames.includes('gr8neo')) {
        throw new Error(`Refusing ${operation}: domain databases are not allowed for APP_ENV=${appEnvironment}.`);
      }
    }
  } else {
    for (const variableName of DATABASE_URL_VARIABLES) {
      const database = parseDatabaseUrl(variableName, environment[variableName]);

      if (!allowedHosts.includes(database.hostname)) {
        throw new Error(`Refusing ${operation}: ${variableName} host "${database.hostname}" is not allowed for APP_ENV=${appEnvironment}.`);
      }

      if (!allowedDatabaseNames.includes(database.databaseName)) {
        throw new Error(`Refusing ${operation}: ${variableName} database "${database.databaseName}" is not allowed for APP_ENV=${appEnvironment}.`);
      }

      if (targetDomain) {
        const expectedDbName = DOMAIN_DATABASE_NAMES[targetDomain];
        if (database.databaseName !== expectedDbName) {
          throw new Error(
            `Refusing ${operation}: ${variableName} database "${database.databaseName}" does not match target domain "${targetDomain}" (expected "${expectedDbName}").`,
          );
        }
      }
    }
  }

  const confirmation = rule.confirmationByOperation?.[operation];
  if (confirmation && environment[confirmation.variable] !== confirmation.value) {
    throw new Error(`${confirmation.variable}=${confirmation.value} is required for ${operation} when APP_ENV=${appEnvironment}.`);
  }

  return {
    appEnvironment,
    operation,
  };
}

function assertDatabaseEnvironment(environment, commandParts) {
  return assertDatabaseEnvironmentWithRule(environment, commandParts);
}

function assertDomainDatabaseEnvironment(environment, domain, databaseUrl, commandParts) {
  if (!['core', 'books', 'payroll', 'crm'].includes(domain)) {
    throw new Error('Unknown Prisma domain.');
  }
  const expectedDatabaseName = `gr8neo_${domain}`;
  if (parseDatabaseUrl('POSTGRES_URL', databaseUrl).databaseName !== expectedDatabaseName) {
    throw new Error('Derived database name does not match the requested domain.');
  }
  const originalRule = ENVIRONMENT_RULES[environment.APP_ENV];
  if (!originalRule) throw new Error('Invalid APP_ENV for domain Prisma command.');
  const rule = originalRule.allowedDatabaseNamesFromEnvironment ? originalRule : { ...originalRule, allowedDatabaseNames: [expectedDatabaseName] };

  const envCopy = { ...environment };
  delete envCopy.POSTGRES_URL;

  return assertDatabaseEnvironmentWithRule({ ...envCopy, DATABASE_URL: databaseUrl, DIRECT_URL: databaseUrl }, commandParts, rule);
}

module.exports = {
  DOMAIN_DATABASE_NAMES,
  assertDatabaseEnvironment,
  assertDomainDatabaseEnvironment,
  classifyOperation,
  detectCommandDomain,
  parseDatabaseUrl,
  resolveDomainDatabaseUrl,
};
