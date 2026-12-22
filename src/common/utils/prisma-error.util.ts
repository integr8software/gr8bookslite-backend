import { Prisma as CorePrisma } from '#gr8neo/prisma/core';
import { Prisma as BooksPrisma } from '#gr8neo/prisma/books';
import { ConflictException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/core';

export function throwConflictOnPrismaUniqueError(error: unknown, message: string) {
  if (
    (error instanceof Prisma.PrismaClientKnownRequestError ||
      error instanceof CorePrisma.PrismaClientKnownRequestError ||
      error instanceof BooksPrisma.PrismaClientKnownRequestError) &&
    error.code === 'P2002'
  ) {
    throw new ConflictException(message);
  }
}

export function isPrismaForeignKeyError(error: unknown) {
  if ((error instanceof CorePrisma.PrismaClientKnownRequestError || error instanceof BooksPrisma.PrismaClientKnownRequestError) && error.code === 'P2003') {
    return true;
  }
  return (
    (error instanceof CorePrisma.PrismaClientUnknownRequestError || error instanceof BooksPrisma.PrismaClientUnknownRequestError) &&
    /\b23001\b|violates RESTRICT setting of foreign key/.test(error.message)
  );
}
