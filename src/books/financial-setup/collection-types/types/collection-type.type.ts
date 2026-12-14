import type { Prisma } from '#gr8neo/prisma/books';
import { CollectionTypeInclude } from '../prisma/collection-type-template.include';

export type CollectionTypePayload = Prisma.DefaultAccountGetPayload<{
  include: typeof CollectionTypeInclude;
}>;

export type CollectionTypePrismaClient = Prisma.TransactionClient;

export type GeneratedDefaultAccount = NonNullable<CollectionTypePayload['revenueCoa']>;
