import type { CompanyUnit, Module } from '#gr8neo/prisma/core';
import type { Prisma as BooksPrisma } from '#gr8neo/prisma/books';
import { FormSignatorySetupInclude } from '../prisma/form-signatory.include';

export type FormSignatorySetupRecord = BooksPrisma.FormSignatorySetupGetPayload<{
  include: typeof FormSignatorySetupInclude;
}>;

export type FormSignatorySetupPayload = FormSignatorySetupRecord & {
  unit: Pick<CompanyUnit, 'id' | 'companyId' | 'code' | 'name' | 'type'>;
  module: Pick<Module, 'id' | 'code' | 'name'>;
};
