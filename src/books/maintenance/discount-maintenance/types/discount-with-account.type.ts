import type { Prisma } from '#gr8neo/prisma/books';
import { DiscountInclude } from '../prisma/discount.include';

export type DiscountWithAccount = Prisma.DiscountGetPayload<{
  include: typeof DiscountInclude;
}>;
