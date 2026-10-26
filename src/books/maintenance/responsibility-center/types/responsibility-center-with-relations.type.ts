import type { Prisma } from '#gr8neo/prisma/books';
import { ResponsibilityCenterInclude } from '../prisma/responsibility-center.include';

export type ResponsibilityCenterWithRelations = Prisma.ResponsibilityCenterGetPayload<{
  include: typeof ResponsibilityCenterInclude;
}>;
