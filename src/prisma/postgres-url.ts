export const DomainDatabaseNames = {
  core: 'gr8neo_core',
  books: 'gr8neo_books',
  payroll: 'gr8neo_payroll',
  crm: 'gr8neo_crm',
} as const;

export type PrismaDomain = keyof typeof DomainDatabaseNames;

/** Internal derived Prisma variable; POSTGRES_URL is the only user input. */
export function domainDatabaseUrlVariable(domain: PrismaDomain): string {
  return `PRISMA_${domain.toUpperCase()}_DATABASE_URL`;
}

export function isPrismaDomain(value: string): value is PrismaDomain {
  return Object.hasOwn(DomainDatabaseNames, value);
}

/** POSTGRES_URL is a server URL: credentials must be URL-encoded. */
export function resolveDomainDatabaseUrl(baseUrl: string | undefined, domain: string): string {
  if (!isPrismaDomain(domain)) {
    throw new Error('Unknown Prisma domain. Expected core, books, payroll, or crm.');
  }
  if (!baseUrl || baseUrl.trim() !== baseUrl) {
    throw new Error('POSTGRES_URL must be a PostgreSQL server URL.');
  }

  let url: URL;
  try {
    url = new URL(baseUrl);
    // Reject invalid percent escapes instead of passing an unusable credential onward.
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);
    decodeURIComponent(url.search);
  } catch {
    throw new Error('POSTGRES_URL must be a valid PostgreSQL server URL with encoded credentials.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('POSTGRES_URL must use postgres/postgresql, include a host, and omit database path and fragment.');
  }
  // Do not allow libpq-style query arguments to override the selected server/database.
  const targetOverrides = ['host', 'hostaddr', 'port', 'dbname', 'database', 'user', 'password'];
  if ([...url.searchParams.keys()].some((key) => targetOverrides.includes(key.toLowerCase()))) {
    throw new Error('POSTGRES_URL query parameters must not override server, database, or credentials.');
  }

  url.pathname = `/${DomainDatabaseNames[domain]}`;
  return url.toString();
}

/** Future clients can consume this without connecting or changing process.env. */
export function domainPrismaClientOptions(domain: PrismaDomain, environment: NodeJS.ProcessEnv = process.env) {
  return { datasources: { db: { url: resolveDomainDatabaseUrl(environment.POSTGRES_URL, domain) } } };
}
