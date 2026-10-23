import { domainPrismaClientOptions, resolveDomainDatabaseUrl } from './postgres-url';

describe('domain PostgreSQL configuration', () => {
  it.each(['core', 'books', 'payroll', 'crm'])('selects the %s database without modifying the server connection', (domain) => {
    const base = 'postgresql://user:p%40ss%3Aword%2F%23%3F%25@remote.example:6432?sslmode=require&connection_limit=4&schema=public';
    const result = new URL(resolveDomainDatabaseUrl(base, domain));
    const original = new URL(base);
    expect(result.pathname).toBe(`/gr8neo_${domain}`);
    for (const key of ['username', 'password', 'hostname', 'port', 'search', 'protocol'] as const) expect(result[key]).toBe(original[key]);
  });

  it.each(['postgres://localhost/', 'postgresql://127.0.0.1:5432', 'postgresql://user:pass@[::1]:5432/'])('supports PostgreSQL URL form %s', (base) => {
    expect(new URL(resolveDomainDatabaseUrl(base, 'core')).pathname).toBe('/gr8neo_core');
  });

  it('preserves repeated query values and TLS settings', () => {
    expect(resolveDomainDatabaseUrl('postgresql://localhost?sslmode=verify-full&sslcert=%2Ftmp%2Fcert&x=1&x=2', 'books')).toBe(
      'postgresql://localhost/gr8neo_books?sslmode=verify-full&sslcert=%2Ftmp%2Fcert&x=1&x=2',
    );
  });

  it.each([
    undefined,
    '',
    'not-a-url',
    'https://user:secret@localhost',
    'postgresql://localhost/existing',
    'postgresql://user:secret@localhost#fragment',
    'postgresql://user:%ZZ@localhost',
    ' postgresql://localhost',
  ])('rejects a malformed/server-incompatible URL without leaking it', (base) => {
    expect(() => resolveDomainDatabaseUrl(base, 'core')).toThrow(/POSTGRES_URL/);
    try {
      resolveDomainDatabaseUrl(base, 'core');
    } catch (error) {
      expect((error as Error).message).not.toContain('secret');
    }
  });

  it.each(['host=elsewhere', 'dbname=another', 'database=another', 'user=admin', 'password=secret', 'port=9999', 'HOST=elsewhere'])(
    'rejects connection-target query override %s',
    (query) => {
      expect(() => resolveDomainDatabaseUrl(`postgresql://localhost?${query}`, 'core')).toThrow(/must not override/);
    },
  );

  it.each(['', 'legacy', '__proto__', 'toString', 'CORE'])('rejects unsupported domain %s', (domain) => {
    expect(() => resolveDomainDatabaseUrl('postgresql://localhost', domain)).toThrow(/Unknown Prisma domain/);
  });

  it('offers datasource options for future client initialization without mutating the environment', () => {
    const environment = { POSTGRES_URL: 'postgresql://localhost?sslmode=require' };
    expect(domainPrismaClientOptions('crm', environment)).toEqual({ datasources: { db: { url: 'postgresql://localhost/gr8neo_crm?sslmode=require' } } });
    expect(environment).toEqual({ POSTGRES_URL: 'postgresql://localhost?sslmode=require' });
  });
});
