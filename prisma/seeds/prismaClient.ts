import { PrismaClient as CorePrismaClient } from '#gr8neo/prisma/core';
import { PrismaClient as BooksPrismaClient } from '#gr8neo/prisma/books';
import { domainPrismaClientOptions } from '../../src/prisma/postgres-url';

export const corePrisma = new CorePrismaClient(domainPrismaClientOptions('core'));
export const booksPrisma = new BooksPrismaClient(domainPrismaClientOptions('books'));

export const prisma: any = new Proxy({} as any, {
  get(_target, prop) {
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
