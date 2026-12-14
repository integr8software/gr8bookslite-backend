import type { ChartAccountLevel } from '#gr8neo/prisma/books';

/** Each level's number in the code; 0 for a level that is empty or has 0 digits. */
export type ParsedChartAccountCode = Record<ChartAccountLevel, number>;
