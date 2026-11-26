import { PaymentTypeClassification, PaymentTypeStatus, Prisma } from '#gr8neo/prisma/books';

type PaymentTypeReader = Pick<Prisma.TransactionClient, 'paymentType'>;

/**
 * The company's default Cash Payment Type: the active Payment Type classified CASH with the lowest sort order.
 * There is no hard-coded "Cash" payment: every company gets a "Cash" CASH Payment Type from the default seed.
 */
export function findDefaultCashPaymentType(client: PaymentTypeReader, companyId: number) {
  return client.paymentType.findFirst({
    where: { companyId, deletedAt: null, status: PaymentTypeStatus.ACTIVE, classification: PaymentTypeClassification.CASH },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
}
