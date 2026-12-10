import { seedCompanyCreditDebitTypesDefaults } from '../../../src/books/financial-setup/credit-debit-types/seed/credit-debit-types.seed';
import { corePrisma, booksPrisma } from '../../seeds/prismaClient';

export async function seedCreditDebitTypes() {
  const companies = await corePrisma.company.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
  for (const company of companies) await seedCompanyCreditDebitTypesDefaults(booksPrisma, company.id);
}
