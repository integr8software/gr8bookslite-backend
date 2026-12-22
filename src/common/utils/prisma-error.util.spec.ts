import { ConflictException } from '@nestjs/common';
import { Prisma as BooksPrisma } from '#gr8neo/prisma/books';
import { isPrismaForeignKeyError, throwConflictOnPrismaUniqueError } from './prisma-error.util';

const known = (code: string) => new BooksPrisma.PrismaClientKnownRequestError('failed', { code, clientVersion: 'test' });
const unknown = (message: string) => new BooksPrisma.PrismaClientUnknownRequestError(message, { clientVersion: 'test' });

describe('isPrismaForeignKeyError', () => {
  it('detects a known foreign key error (P2003)', () => {
    expect(isPrismaForeignKeyError(known('P2003'))).toBe(true);
  });

  it.each([
    ['the RESTRICT message', 'update or delete on table "chart_accounts" violates RESTRICT setting of foreign key constraint'],
    ['SQLSTATE 23001', 'Database error: code 23001 restrict_violation'],
  ])('detects an unknown request error carrying %s', (_label, message) => {
    expect(isPrismaForeignKeyError(unknown(message))).toBe(true);
  });

  it.each([
    ['another known code', known('P2002')],
    ['an unrelated unknown error', unknown('connection reset')],
    ['a plain error', new Error('violates RESTRICT setting of foreign key')],
  ])('ignores %s', (_label, error) => {
    expect(isPrismaForeignKeyError(error)).toBe(false);
  });
});

describe('throwConflictOnPrismaUniqueError', () => {
  it('turns a unique constraint error into a conflict', () => {
    expect(() => throwConflictOnPrismaUniqueError(known('P2002'), 'Duplicate.')).toThrow(new ConflictException('Duplicate.'));
  });

  it('leaves other errors alone', () => {
    expect(() => throwConflictOnPrismaUniqueError(known('P2003'), 'Duplicate.')).not.toThrow();
  });
});
