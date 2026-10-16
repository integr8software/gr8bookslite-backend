import { validateEnvironment } from '../config/environment';
import { activePersistenceOptions } from './persistence-target';

describe('Explicit persistence rollout target', () => {
  it('defaults to the existing database even when POSTGRES_URL is available', () => {
    expect(activePersistenceOptions('books', { DATABASE_URL: 'postgresql://legacy/db', POSTGRES_URL: 'postgresql://future' })).toEqual({
      target: 'legacy',
      options: { datasources: { db: { url: 'postgresql://legacy/db' } } },
    });
  });
  it.each(['core', 'books'] as const)('requires explicit domain selection for %s', (domain) => {
    expect(activePersistenceOptions(domain, { PRISMA_PERSISTENCE_MODE: 'domains', POSTGRES_URL: 'postgresql://future' }).options.datasources.db.url).toBe(
      `postgresql://future/gr8neo_${domain}`,
    );
  });
  it('fails closed on invalid mode or missing legacy credentials without using a domain URL as fallback', () => {
    expect(() => activePersistenceOptions('core', { PRISMA_PERSISTENCE_MODE: 'typo' })).toThrow('must be legacy or domains');
    expect(() => activePersistenceOptions('core', { POSTGRES_URL: 'postgresql://future' })).toThrow('DATABASE_URL');
  });
  it('blocks application startup in domain mode while mixed transaction consumers remain', () => {
    expect(() => validateEnvironment({ PRISMA_PERSISTENCE_MODE: 'domains' })).toThrow('cutover is not enabled');
  });
});
