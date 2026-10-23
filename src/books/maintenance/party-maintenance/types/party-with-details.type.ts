import { Prisma } from '#gr8neo/prisma/books';
import { PartyInclude } from '../prisma/party.include';

export type PartyWithDetails = Prisma.PartyGetPayload<{
  include: typeof PartyInclude;
}>;
