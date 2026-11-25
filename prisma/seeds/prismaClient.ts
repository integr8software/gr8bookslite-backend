import { PrismaClient as CorePrismaClient } from '#gr8neo/prisma/core';
import { PrismaClient as BooksPrismaClient } from '#gr8neo/prisma/books';
import { domainPrismaClientOptions } from '../../src/prisma/postgres-url';

export const corePrisma = new CorePrismaClient(domainPrismaClientOptions('core'));
export const booksPrisma = new BooksPrismaClient(domainPrismaClientOptions('books'));

/** Routes each model to the client that owns it; Core wins on a name clash. */
function routeModels(core: object, books: object): any {
  return new Proxy({} as any, {
    get(_target, prop) {
      if (prop in core) return (core as any)[prop];
      if (prop in books) return (books as any)[prop];
      return undefined;
    },
  });
}

/**
 * A callback transaction gets a Core and a Books transaction behind one routed client, so code written for the old
 * single database (e.g. company bootstrap handlers) can reach both. An error rolls back both.
 * shortcut: not atomic across the two databases if the outer Core commit fails after Books committed; fine for seeds/repairs.
 */
function transaction(arg: unknown, options?: any) {
  if (typeof arg !== 'function') {
    return (corePrisma as any).$transaction(arg, options);
  }

  return corePrisma.$transaction(
    (coreTx) => booksPrisma.$transaction((booksTx) => (arg as (tx: any) => Promise<unknown>)(routeModels(coreTx, booksTx)), options),
    options,
  );
}

export const prisma: any = new Proxy({} as any, {
  get(_target, prop) {
    if (prop === '$transaction') {
      return transaction;
    }
    if (prop === '$disconnect') {
      return () => Promise.all([corePrisma.$disconnect(), booksPrisma.$disconnect()]);
    }
    if (prop === '$connect') {
      return () => Promise.all([corePrisma.$connect(), booksPrisma.$connect()]);
    }
    if (prop in corePrisma) return (corePrisma as any)[prop];
    if (prop in booksPrisma) return (booksPrisma as any)[prop];
    return undefined;
  },
});
