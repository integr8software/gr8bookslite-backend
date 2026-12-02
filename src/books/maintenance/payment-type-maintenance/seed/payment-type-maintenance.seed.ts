import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { PaymentTypeClassification, PaymentTypeStatus, Prisma } from '#gr8neo/prisma/books';

type PaymentTypeWriteClient = BooksSeedTransaction;

export const PaymentTypeMaintenanceSeedRecords = [
  {
    name: 'Cash',
    description: 'Cash payment; paid through a Cash Voucher.',
    classification: PaymentTypeClassification.CASH,
    sortOrder: 5,
  },
  {
    name: 'Internal Bank Transfer',
    description: 'Transfer between bank accounts within the same company.',
    classification: PaymentTypeClassification.BANK_TRANSFER,
    sortOrder: 10,
  },
  {
    name: 'Intercompany Bank Transfer',
    description: 'Transfer from a company bank account to another company.',
    classification: PaymentTypeClassification.BANK_TRANSFER,
    sortOrder: 20,
  },
  {
    name: 'InstaPay',
    description: 'Real-time bank transfer through InstaPay.',
    classification: PaymentTypeClassification.BANK_TRANSFER,
    sortOrder: 30,
  },
  {
    name: 'PESONet',
    description: 'Electronic fund transfer through PESONet.',
    classification: PaymentTypeClassification.BANK_TRANSFER,
    sortOrder: 40,
  },
  {
    name: 'Check',
    description: 'Bank-issued check payment requiring bank and check details.',
    classification: PaymentTypeClassification.CHECK,
    sortOrder: 50,
  },
  {
    name: "Manager's Check",
    description: "Bank-issued manager's check payment.",
    classification: PaymentTypeClassification.CHECK,
    sortOrder: 60,
  },
  {
    name: 'E-Wallet',
    description: 'Digital wallet payment through an e-wallet provider.',
    classification: PaymentTypeClassification.DIGITAL_WALLET,
    sortOrder: 70,
  },
  {
    name: 'Debit Memo',
    description: 'Payment settlement through debit memo.',
    classification: PaymentTypeClassification.DEBIT_MEMO,
    sortOrder: 80,
  },
] as const;

export async function seedCompanyPaymentTypeMaintenanceDefaults(tx: PaymentTypeWriteClient, companyId: number) {
  const paymentTypeFindManyArgs1 = {
    where: {
      companyId,
      name: {
        in: PaymentTypeMaintenanceSeedRecords.map((paymentType) => paymentType.name),
      },
    },
    select: { name: true },
  } satisfies Prisma.PaymentTypeFindManyArgs;
  const findManyPaymentType1 = tx.paymentType.findMany<typeof paymentTypeFindManyArgs1>;
  const existingPaymentTypes = await findManyPaymentType1(paymentTypeFindManyArgs1);
  const existingNames = new Set(existingPaymentTypes.map((paymentType) => paymentType.name));
  const missingPaymentTypes = PaymentTypeMaintenanceSeedRecords.filter((paymentType) => !existingNames.has(paymentType.name));

  if (missingPaymentTypes.length === 0) {
    return 0;
  }

  const paymentTypeCreateManyArgs2 = {
    data: missingPaymentTypes.map((paymentType) => ({
      companyId,
      name: paymentType.name,
      description: paymentType.description,
      classification: paymentType.classification,
      sortOrder: paymentType.sortOrder,
      status: PaymentTypeStatus.ACTIVE,
      createdByUserId: null,
    })),
    skipDuplicates: true,
  } satisfies Prisma.PaymentTypeCreateManyArgs;
  const createManyPaymentType2 = tx.paymentType.createMany<typeof paymentTypeCreateManyArgs2>;
  const result = await createManyPaymentType2(paymentTypeCreateManyArgs2);

  return result.count;
}
