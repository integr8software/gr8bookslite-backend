import type { AuthUser } from '../interfaces/auth-user.interface';
import type { CompanyAccessContext } from './company-access/company-access-resolver.types';

// Object identity is deliberately private to this process/request. A JSON-shaped
// AuthUser supplied by a client cannot populate this store.
const verified = new WeakMap<AuthUser, { companyId: number | null; context: CompanyAccessContext }>();

export function rememberVerifiedCompanyContext(user: AuthUser, context: CompanyAccessContext): AuthUser {
  verified.set(user, { companyId: user.companyId, context });
  return user;
}

export function getVerifiedCompanyContext(user: AuthUser): CompanyAccessContext | undefined {
  const entry = verified.get(user);
  return entry && entry.companyId === user.companyId && entry.context.user.id === user.id ? entry.context : undefined;
}
