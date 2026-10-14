import { seedCompanyCreditDebitMaintenanceDefaults } from '../../../src/books/maintenance/credit-debit-maintenance/seed/credit-debit-maintenance.seed';
import { prisma } from '../../seeds/prismaClient';

export async function seedCreditDebitMaintenance() {
  const companies = await prisma.company.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
  for (const company of companies) await seedCompanyCreditDebitMaintenanceDefaults(prisma, company.id);
}
